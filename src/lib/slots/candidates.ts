/**
 * Who a freed slot is offered to, and in what order. Pure — the visits and
 * what is known about the patients come in, the list comes out, so every rule
 * can be tested without a database.
 *
 * A candidate is a **visit**, not a patient: the consent belongs to the visit,
 * and it is that visit which would be moved.
 */
import type { SlotQueueSettings } from "./settings";
import { startOfWarsawDay } from "./windows";

const DAY = 24 * 60 * 60 * 1000;
const MIN = 60 * 1000;
/** Length assumed when a visit carries none — only for the collision check. */
export const ASSUMED_VISIT_MIN = 30;

export interface FreedSlot {
  /** Who gave the slot up — never offered their own slot back. */
  contactId: string;
  doctor: string;
  service: string;
  location: string;
  startsAt: number;
  durationMin: number | null;
}

export interface CandidateVisit {
  visitId: string;
  contactId: string;
  doctor: string;
  /** Speciality, or the title when the source sends no speciality. */
  service: string;
  title: string;
  location: string;
  startsAt: number;
  durationMin: number | null;
  priceGrosze: number | null;
  earlierSlotOptIn: boolean;
  sameDayCallOptIn: boolean;
  optInAt: number | null;
  lastOfferAt: number | null;
}

export interface PatientFacts {
  /** Can be reached: has a phone number and is not marked "do not contact". */
  reachable: boolean;
  age: number | null;
  /** Visits that took place — zero means the awaited one is the first. */
  attendedVisits: number;
  /** Earlier offers: how many were made and how many the patient reacted to. */
  offersTotal: number;
  offersAnswered: number;
  /** Hung up on the voice machine before. */
  hungUpOnBot: boolean;
  /** The patient's other live visits — for the collision check. */
  otherVisits: { visitId: string; startsAt: number; durationMin: number | null }[];
}

export type StaffReason = "age65" | "first_visit" | "priority_service" | "hung_up_before";

export interface Candidate {
  visit: CandidateVisit;
  score: number;
  daysEarlier: number;
  /** Non-empty: the reception calls this patient, not the machine. */
  staffReasons: StaffReason[];
}

/** Why a visit is not a candidate — the first reason that applies. */
export type Exclusion =
  | "no_consent"
  | "no_same_day_consent"
  | "own_slot"
  | "not_later"
  | "other_doctor"
  | "other_service"
  | "other_location"
  | "too_long"
  | "offered_today"
  | "already_offered"
  | "collision"
  | "unreachable";

export interface CandidateOptions {
  /** Window B: only patients who agreed to a call on the day of the visit. */
  sameDayOnly?: boolean;
  /** Visits already offered this slot. */
  alreadyOffered?: ReadonlySet<string>;
}

const NAME_NOISE = /\b(dr|lek|med|n|hab|prof|mgr|inz|stom|dent|doc)\b\.?/g;

function fold(text: string): string {
  return text
    .toLowerCase()
    .replace(/ą/g, "a")
    .replace(/ć/g, "c")
    .replace(/ę/g, "e")
    .replace(/ł/g, "l")
    .replace(/ń/g, "n")
    .replace(/ó/g, "o")
    .replace(/ś/g, "s")
    .replace(/[żź]/g, "z")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Two spellings of one doctor: titles and punctuation do not count. */
export function sameDoctor(a: string, b: string): boolean {
  const x = fold(a).replace(NAME_NOISE, " ").replace(/\s+/g, " ").trim();
  const y = fold(b).replace(NAME_NOISE, " ").replace(/\s+/g, " ").trim();
  return x !== "" && x === y;
}

export function sameService(a: string, b: string): boolean {
  const x = fold(a);
  return x !== "" && x === fold(b);
}

export function isPriorityService(visit: CandidateVisit, settings: SlotQueueSettings): boolean {
  const name = fold(`${visit.service} ${visit.title}`);
  if (settings.priorityServices.some((p) => name.includes(fold(p)))) return true;
  return (
    settings.expensiveFromGrosze !== null &&
    visit.priceGrosze !== null &&
    visit.priceGrosze >= settings.expensiveFromGrosze
  );
}

/** Why this visit cannot be offered the slot, or null when it can. */
export function exclusionOf(
  slot: FreedSlot,
  visit: CandidateVisit,
  facts: PatientFacts | undefined,
  settings: SlotQueueSettings,
  now: number,
  options: CandidateOptions = {},
): Exclusion | null {
  if (!visit.earlierSlotOptIn) return "no_consent";
  if (options.sameDayOnly && !visit.sameDayCallOptIn) return "no_same_day_consent";
  if (visit.contactId === slot.contactId) return "own_slot";
  if (visit.startsAt <= slot.startsAt) return "not_later";

  const doctor = sameDoctor(visit.doctor, slot.doctor);
  const service = sameService(visit.service, slot.service);
  if (settings.matchBy === "provider" && !doctor) return "other_doctor";
  if (settings.matchBy === "service" && !service) return "other_service";
  if (settings.matchBy === "both") {
    if (!doctor) return "other_doctor";
    if (!service) return "other_service";
  }
  // A site is compared only when both sides name one: a clinic with one site
  // sends none, and an empty field must not hide every candidate.
  if (slot.location && visit.location && fold(slot.location) !== fold(visit.location)) {
    return "other_location";
  }
  if (
    slot.durationMin !== null &&
    visit.durationMin !== null &&
    visit.durationMin > slot.durationMin
  ) {
    return "too_long";
  }
  if (options.alreadyOffered?.has(visit.visitId)) return "already_offered";
  if (
    visit.lastOfferAt !== null &&
    settings.maxOffersPerDayPerAppointment <= 1 &&
    visit.lastOfferAt >= startOfWarsawDay(now)
  ) {
    return "offered_today";
  }
  if (!facts || !facts.reachable) return "unreachable";

  const slotEnd = slot.startsAt + (slot.durationMin ?? ASSUMED_VISIT_MIN) * MIN;
  const clash = facts.otherVisits.some((other) => {
    if (other.visitId === visit.visitId) return false;
    const end = other.startsAt + (other.durationMin ?? ASSUMED_VISIT_MIN) * MIN;
    return other.startsAt < slotEnd && end > slot.startsAt;
  });
  if (clash) return "collision";
  return null;
}

export function staffReasonsOf(
  visit: CandidateVisit,
  facts: PatientFacts,
  settings: SlotQueueSettings,
): StaffReason[] {
  const out: StaffReason[] = [];
  const rules = settings.routeToStaff;
  if (rules.age65 && facts.age !== null && facts.age >= 65) out.push("age65");
  if (rules.firstVisit && facts.attendedVisits === 0) out.push("first_visit");
  if (rules.priorityServices && isPriorityService(visit, settings)) out.push("priority_service");
  if (rules.hungUpBefore && facts.hungUpOnBot) out.push("hung_up_before");
  return out;
}

/**
 * The candidates for a freed slot, best first.
 *
 * Order: how much sooner the visit would be (more days first), whether the
 * patient reacted to earlier offers, a priority service, and who agreed first.
 * Ties go to the earlier consent, then to the visit id — the order must not
 * change between two runs over the same data.
 */
export function rankCandidates(
  slot: FreedSlot,
  visits: CandidateVisit[],
  facts: ReadonlyMap<string, PatientFacts>,
  settings: SlotQueueSettings,
  now: number,
  options: CandidateOptions = {},
): Candidate[] {
  const eligible = visits.filter(
    (v) => exclusionOf(slot, v, facts.get(v.contactId), settings, now, options) === null,
  );
  if (eligible.length === 0) return [];

  // One patient is asked about one visit: the latest one gains the most.
  const perPatient = new Map<string, CandidateVisit>();
  for (const v of eligible) {
    const held = perPatient.get(v.contactId);
    if (!held || v.startsAt > held.startsAt) perPatient.set(v.contactId, v);
  }
  const list = [...perPatient.values()];

  const optIns = list.map((v) => v.optInAt ?? now).sort((a, b) => a - b);
  const oldest = optIns[0];
  const span = Math.max(1, optIns[optIns.length - 1] - oldest);
  const w = settings.weights;

  const ranked = list.map((visit): Candidate => {
    const f = facts.get(visit.contactId)!;
    const daysEarlier = Math.max(0, Math.round((visit.startsAt - slot.startsAt) / DAY));
    const acceleration = Math.min(daysEarlier, 60) / 60;
    // No history is neither good nor bad.
    const responsiveness = f.offersTotal > 0 ? f.offersAnswered / f.offersTotal : 0.5;
    const priority = isPriorityService(visit, settings) ? 1 : 0;
    const waiting = 1 - ((visit.optInAt ?? now) - oldest) / span;
    const score =
      w.acceleration * acceleration +
      w.responsiveness * responsiveness +
      w.priority * priority +
      w.waiting * waiting;
    return { visit, score, daysEarlier, staffReasons: staffReasonsOf(visit, f, settings) };
  });

  return ranked.sort(
    (a, b) =>
      b.score - a.score ||
      (a.visit.optInAt ?? now) - (b.visit.optInAt ?? now) ||
      a.visit.visitId.localeCompare(b.visit.visitId),
  );
}
