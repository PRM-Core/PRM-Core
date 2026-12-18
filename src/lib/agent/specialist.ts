/**
 * Which specialist a patient's medical question belongs to.
 *
 * The triage says a message is for "a doctor". A clinic has many: this
 * names the one, from what the installation already knows about the patient —
 * never from guessing at the medicine in the message:
 *
 * 1. a doctor the patient **names** in the message, among the doctors of
 *    their own visits;
 * 2. the doctor of their **most recent visit**, when it was in the last 90
 *    days — a question after a visit is nearly always about that visit;
 * 3. the doctor of their **next visit**;
 * 4. the doctor of their **last visit**, however long ago.
 *
 * No visits with a doctor: nobody is named and the conversation stays with
 * the role, for a coordinator to pass on.
 *
 * Pure: no database, no clock of its own.
 */

export const RECENT_VISIT_DAYS = 90;
const DAY = 24 * 60 * 60 * 1000;

export interface SpecialistVisit {
  doctor: string;
  title: string;
  startsAt: number | null;
  systemStatus: string;
}

export type SpecialistBasis = "named" | "recent_visit" | "next_visit" | "last_visit";

export interface SpecialistPick {
  doctor: string;
  basis: SpecialistBasis;
  /** The visit the choice rests on. */
  visitAt: number;
  title: string;
}

const TITLES = new Set(["dr", "lek", "prof", "med", "n", "hab", "mgr", "doc", "md", "phd"]);

/** Lower case, Polish letters folded, punctuation to spaces. */
export function fold(text: string): string {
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

/** A doctor's name without titles: "lek. Anna Przykładowska" → ["anna", "przykladowska"]. */
export function nameParts(doctor: string): string[] {
  return fold(doctor)
    .split(" ")
    .filter((w) => w && !TITLES.has(w));
}

/**
 * Is this doctor named in the text? By surname, as a stem — Polish declines
 * names ("do doktora Demowskiego", "u pani Przykładowskiej") — and only for
 * surnames long enough not to match by accident.
 */
export function namesDoctor(text: string, doctor: string): boolean {
  const parts = nameParts(doctor);
  const surname = parts[parts.length - 1] ?? "";
  if (surname.length < 5) return false;
  const stem = surname.slice(0, Math.max(4, surname.length - 2));
  return fold(text)
    .split(" ")
    .some((w) => w.startsWith(stem));
}

const attended = (v: SpecialistVisit, now: number) =>
  v.startsAt !== null && v.startsAt <= now && v.systemStatus === "completed";
const upcoming = (v: SpecialistVisit, now: number) =>
  v.startsAt !== null && v.startsAt > now && v.systemStatus !== "cancelled";

export function pickSpecialist(
  text: string,
  visits: SpecialistVisit[],
  now: number,
): SpecialistPick | null {
  const own = visits.filter((v) => v.doctor.trim() !== "" && v.startsAt !== null);
  const pick = (v: SpecialistVisit, basis: SpecialistBasis): SpecialistPick => ({
    doctor: v.doctor,
    basis,
    visitAt: v.startsAt as number,
    title: v.title,
  });
  const past = own
    .filter((v) => attended(v, now))
    .sort((a, b) => (b.startsAt as number) - (a.startsAt as number));
  const next = own
    .filter((v) => upcoming(v, now))
    .sort((a, b) => (a.startsAt as number) - (b.startsAt as number));

  // Named: the most relevant visit with that doctor — the latest past one, else the next.
  const named = [...past, ...next].find((v) => namesDoctor(text, v.doctor));
  if (named) return pick(named, "named");
  if (past[0] && now - (past[0].startsAt as number) <= RECENT_VISIT_DAYS * DAY)
    return pick(past[0], "recent_visit");
  if (next[0]) return pick(next[0], "next_visit");
  if (past[0]) return pick(past[0], "last_visit");
  return null;
}

/** Does a user account belong to this doctor? Same first and last name, titles aside. */
export function isSameDoctor(doctor: string, firstName: string, lastName: string): boolean {
  const d = nameParts(doctor).join(" ");
  const u = nameParts(`${firstName} ${lastName}`).join(" ");
  return d !== "" && d === u;
}
