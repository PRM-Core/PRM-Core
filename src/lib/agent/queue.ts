/**
 * The patient queue — when a visit is cancelled, who could take the slot.
 *
 * A cancelled upcoming visit is a freed slot: a doctor, a time, a price that
 * is lost unless somebody else comes. For every freed slot the agent names
 * the people worth offering it to, in this order:
 *
 * 1. **the waiting list** — patients tagged as wanting an earlier date
 *    (`WAITLIST_TAGS`) whose later visit is with this doctor or in this
 *    specialty — or who have nothing booked at all and were seen here before;
 * 2. **a later visit with the same doctor** — they can simply come sooner;
 * 3. **a later visit in the same specialty**, with another doctor;
 * 4. **no next visit** — their last visit in this specialty was long ago,
 *    or it was their only one, and nothing is booked there.
 *
 * It is a suggestion for the front desk, not a booking: the agent reads the
 * booking system, it does not write to it. Nobody is messaged from here.
 *
 * Pure: no database, no clock of its own. Everything is computed on read, so
 * a slot appears the moment the cancellation is stored and disappears when
 * its time passes or the doctor has another visit at that time.
 */

/** Tags that put a patient on the waiting list for an earlier date. */
export const WAITLIST_TAGS = ["lista-rezerwowa", "waitlist"] as const;

/** How far ahead freed slots are listed. */
export const QUEUE_HORIZON_DAYS = 14;
/** Candidates shown per slot. */
export const QUEUE_CANDIDATES = 5;
/** A later visit must be at least this much later to be worth moving. */
export const MIN_GAIN_MS = 24 * 60 * 60 * 1000;
/** A candidate with another visit this close to the slot cannot take it. */
export const CONFLICT_MS = 3 * 60 * 60 * 1000;
/** Last visit in the specialty at least this long ago counts as overdue. */
export const OVERDUE_DAYS = 330;

const DAY = 24 * 60 * 60 * 1000;

export interface QueueVisit {
  id: string;
  contactId: string;
  title: string;
  doctor: string;
  specialization: string;
  location: string;
  startsAt: number | null;
  priceGrosze: number | null;
  systemStatus: string;
}

export interface QueueContact {
  id: string;
  hasPhone: boolean;
  tags: string[];
}

export type CandidateKind =
  | "waitlist"
  | "same_doctor"
  | "same_specialty"
  /** Last visit in the specialty long ago, nothing booked. */
  | "overdue"
  /** One visit in the specialty so far, no next one booked. */
  | "no_follow_up";

export interface QueueCandidate {
  contactId: string;
  kind: CandidateKind;
  /** The candidate's own later visit that would be moved, if any. */
  laterVisitAt: number | null;
  /** Whole days sooner than that visit. */
  daysEarlier: number | null;
  /** The candidate's last completed visit in this specialty, if any. */
  lastVisitAt: number | null;
  /** The candidate usually comes to the slot's location. */
  sameLocation: boolean;
  score: number;
}

export interface FreedSlot {
  visitId: string;
  startsAt: number;
  title: string;
  doctor: string;
  specialization: string;
  location: string;
  priceGrosze: number | null;
  /** Less than a day away: only quick answers will do. */
  shortNotice: boolean;
  candidates: QueueCandidate[];
  /** Everybody who qualified, before the cut to QUEUE_CANDIDATES. */
  candidateCount: number;
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const live = (v: QueueVisit) => v.systemStatus !== "cancelled";
const attended = (v: QueueVisit, now: number) =>
  v.startsAt !== null && v.startsAt <= now && v.systemStatus === "completed";

/** Cancelled upcoming visits whose time the doctor has not given to somebody else. */
export function freedSlotsOf(visits: QueueVisit[], now: number): QueueVisit[] {
  const horizon = now + QUEUE_HORIZON_DAYS * DAY;
  const taken = new Set(
    visits
      .filter((v) => live(v) && v.startsAt !== null && v.doctor.trim() !== "")
      .map((v) => `${v.doctor.trim().toLowerCase()}|${v.startsAt}`),
  );
  const seen = new Set<string>();
  return visits
    .filter(
      (v) =>
        v.systemStatus === "cancelled" &&
        v.startsAt !== null &&
        v.startsAt > now &&
        v.startsAt <= horizon &&
        v.doctor.trim() !== "",
    )
    .filter((v) => {
      const key = `${v.doctor.trim().toLowerCase()}|${v.startsAt}`;
      // One slot, however many cancellations landed on it; none if it is taken again.
      if (taken.has(key) || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => (a.startsAt as number) - (b.startsAt as number));
}

/** Where a patient usually comes: the location of most of their visits. */
function usualLocation(own: QueueVisit[]): string {
  const counts = new Map<string, number>();
  for (const v of own)
    if (v.location.trim()) counts.set(v.location, (counts.get(v.location) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
}

/** Everybody worth offering one slot to, best first. */
export function candidatesFor(
  slot: QueueVisit,
  visits: QueueVisit[],
  contacts: Map<string, QueueContact>,
  now: number,
): QueueCandidate[] {
  const at = slot.startsAt as number;
  const byContact = new Map<string, QueueVisit[]>();
  for (const v of visits) byContact.set(v.contactId, [...(byContact.get(v.contactId) ?? []), v]);

  const out: QueueCandidate[] = [];
  for (const [contactId, own] of byContact) {
    if (contactId === slot.contactId) continue;
    const contact = contacts.get(contactId);
    // The front desk calls: no number, no offer.
    if (!contact?.hasPhone) continue;
    const upcoming = own.filter((v) => live(v) && v.startsAt !== null && v.startsAt > now);
    if (upcoming.some((v) => Math.abs((v.startsAt as number) - at) < CONFLICT_MS)) continue;

    const inSpecialty = (v: QueueVisit) =>
      slot.specialization.trim() !== "" && same(v.specialization, slot.specialization);
    const withDoctor = (v: QueueVisit) => same(v.doctor, slot.doctor);
    const movable = upcoming
      .filter(
        (v) => (v.startsAt as number) - at >= MIN_GAIN_MS && (withDoctor(v) || inSpecialty(v)),
      )
      .sort((a, b) => (a.startsAt as number) - (b.startsAt as number));
    const later = movable.find(withDoctor) ?? movable[0];
    const past = own
      .filter((v) => attended(v, now) && (withDoctor(v) || inSpecialty(v)))
      .map((v) => v.startsAt as number);
    const lastVisitAt = past.length ? Math.max(...past) : null;
    const bookedHere = upcoming.some((v) => withDoctor(v) || inSpecialty(v));
    const waitlisted = contact.tags.some((t) =>
      (WAITLIST_TAGS as readonly string[]).includes(t.trim().toLowerCase()),
    );

    let kind: CandidateKind | null = null;
    // The waiting list is about the visit a patient wants sooner: the one
    // booked here — or, with nothing booked anywhere, a return to this specialty.
    if (waitlisted && (later || (upcoming.length === 0 && lastVisitAt !== null))) kind = "waitlist";
    else if (later && withDoctor(later)) kind = "same_doctor";
    else if (later) kind = "same_specialty";
    else if (!bookedHere && lastVisitAt !== null && now - lastVisitAt >= OVERDUE_DAYS * DAY)
      kind = "overdue";
    else if (!bookedHere && past.length === 1) kind = "no_follow_up";
    if (!kind) continue;

    const daysEarlier = later ? Math.floor(((later.startsAt as number) - at) / DAY) : null;
    const sameLocation = slot.location.trim() !== "" && same(usualLocation(own), slot.location);
    const base = {
      waitlist: 300,
      same_doctor: 200,
      same_specialty: 100,
      overdue: 50,
      no_follow_up: 40,
    }[kind];
    out.push({
      contactId,
      kind,
      laterVisitAt: later ? (later.startsAt as number) : null,
      daysEarlier,
      lastVisitAt,
      sameLocation,
      // Within a tier: the more days gained the better; then the usual location.
      score: base + Math.min(daysEarlier ?? 0, 60) + (sameLocation ? 10 : 0),
    });
  }
  return out.sort((a, b) => b.score - a.score || a.contactId.localeCompare(b.contactId));
}

/** The whole queue: freed slots, soonest first, each with its best candidates. */
export function patientQueue(
  visits: QueueVisit[],
  contacts: Map<string, QueueContact>,
  now: number,
): FreedSlot[] {
  return freedSlotsOf(visits, now).map((slot) => {
    const all = candidatesFor(slot, visits, contacts, now);
    return {
      visitId: slot.id,
      startsAt: slot.startsAt as number,
      title: slot.title,
      doctor: slot.doctor,
      specialization: slot.specialization,
      location: slot.location,
      priceGrosze: slot.priceGrosze,
      shortNotice: (slot.startsAt as number) - now < DAY,
      candidates: all.slice(0, QUEUE_CANDIDATES),
      candidateCount: all.length,
    };
  });
}
