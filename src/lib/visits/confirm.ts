import { fold } from "../agent/triage";
import type { HoursRange } from "../slots/settings";
import { slotWhen } from "../slots/texts";
import { t } from "@/lib/i18n";

/**
 * Visit confirmation: what the patient is asked, and what an answer means.
 * Pure — the engine is `confirm.server.ts`.
 *
 * **Silence is not a cancellation.** A visit nobody confirmed stays booked;
 * only the schedule cancels a visit. A request to change or cancel is a task
 * for the front desk, and the visit stays booked until the desk acts.
 */

export interface ConfirmSettings {
  enabled: boolean;
  /** First request this many hours before the visit. */
  firstHours: number;
  /** One repeat this many hours before the visit — only to patients who did not answer. */
  repeatHours: number;
  /** A visit booked this close to its start is not asked at all: the booking was the confirmation. */
  skipIfBookedWithinHours: number;
  sendHours: HoursRange;
}

export const DEFAULT_CONFIRM_SETTINGS: ConfirmSettings = {
  enabled: false,
  firstHours: 72,
  repeatHours: 24,
  skipIfBookedWithinHours: 24,
  sendHours: { from: "08:00", to: "20:00" },
};

const clamp = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === "number" && Number.isFinite(v)
    ? Math.min(max, Math.max(min, Math.round(v)))
    : fallback;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export function normalizeConfirmSettings(raw: unknown): ConfirmSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<ConfirmSettings>;
  const d = DEFAULT_CONFIRM_SETTINGS;
  const firstHours = clamp(r.firstHours, 2, 336, d.firstHours);
  const hours =
    r.sendHours && HHMM.test(r.sendHours.from) && HHMM.test(r.sendHours.to)
      ? r.sendHours
      : d.sendHours;
  return {
    enabled: r.enabled === true,
    firstHours,
    repeatHours: Math.min(clamp(r.repeatHours, 0, 168, d.repeatHours), firstHours),
    skipIfBookedWithinHours: clamp(r.skipIfBookedWithinHours, 0, 168, d.skipIfBookedWithinHours),
    sendHours: { from: hours.from, to: hours.to },
  };
}

export type ConfirmIntent = "confirm" | "change" | "cancel" | "late";

const LATE = [
  "spozni",
  "spoznie",
  "opozni",
  "running late",
  "be late",
  "i'm late",
  "im late",
  "delayed",
];
/** Saying "cancel" outright. */
const CANCEL = ["odwol", "rezygn", "cancel"];
/** Not coming, without saying whether another time would do — a cancellation unless they ask to change. */
const NOT_COMING = [
  "nie przyjde",
  "nie bede",
  "nie dam rady",
  "can't come",
  "cant come",
  "cannot come",
  "won't be",
  "wont be",
  "can't make it",
  "cant make it",
];
const CHANGE = [
  "zmien",
  "zmiana",
  "przeloz",
  "przesun",
  "inny termin",
  "innym terminie",
  "pozniej",
  "wczesniej",
  "reschedul",
  "change",
  "another time",
  "another day",
  "different time",
  "later",
  "earlier",
];
const CONFIRM = [
  "tak",
  "potwierdzam",
  "potwierdzenie",
  "bede",
  "przyjde",
  "jestem umowion",
  "ok",
  "okej",
  "yes",
  "confirm",
  "i will be there",
  "i'll be there",
  "see you",
  "will come",
];

const has = (f: string, list: readonly string[]) =>
  list.some((w) =>
    w.includes(" ") ? f.includes(w) : new RegExp(`(^|[^\\p{L}])${w}`, "u").test(f),
  );

/**
 * What an answer to the confirmation request means — or `null` when it is
 * something else (a question), which then goes on as a normal message.
 * A late notice wins, then an outright cancellation, then a request for
 * another time, then "I won't come"; a "yes" only on its own.
 */
export function parseConfirmReply(text: string): ConfirmIntent | null {
  const f = fold(text).trim();
  if (!f) return null;
  const digit = f.match(/^([123])(\W|$)/);
  if (digit && f.split(/\s+/).length <= 4) {
    return digit[1] === "1" ? "confirm" : digit[1] === "2" ? "change" : "cancel";
  }
  if (has(f, LATE)) return "late";
  if (has(f, CANCEL)) return "cancel";
  // "Nie dam rady w piątek, przełóżmy" asks for another time.
  if (has(f, CHANGE)) return "change";
  if (has(f, NOT_COMING)) return "cancel";
  // "Yes" only as a short answer: "tak, ale mam pytanie o skierowanie?" is a question.
  if (has(f, CONFIRM) && f.split(/\s+/).length <= 8 && !f.includes("?")) return "confirm";
  return null;
}

export interface VisitFacts {
  startsAt: number;
  doctor: string;
  title: string;
}

const visitLine = (v: VisitFacts) => [slotWhen(v.startsAt), v.doctor].filter(Boolean).join(", ");

export const askText = (v: VisitFacts) =>
  t(
    "Przypominamy o wizycie: {visit}. Odpisz 1, aby potwierdzić, 2, aby zmienić termin, lub 3, aby odwołać. Możesz też napisać własnymi słowami.",
    { visit: visitLine(v) },
  );
export const repeatText = (v: VisitFacts) =>
  t(
    "Jutro wizyta: {visit}. Prosimy o odpowiedź: 1 — potwierdzam, 2 — zmiana terminu, 3 — odwołuję.",
    { visit: visitLine(v) },
  );
export const confirmedText = (v: VisitFacts) =>
  t("Dziękujemy, wizyta potwierdzona: {visit}.", { visit: visitLine(v) });
export const changeText = (v: VisitFacts) =>
  t(
    "Dziękujemy. Rejestracja zaproponuje nowy termin. Do tego czasu wizyta {visit} pozostaje aktualna.",
    { visit: visitLine(v) },
  );
export const cancelText = (v: VisitFacts) =>
  t("Przyjęliśmy prośbę o odwołanie wizyty {visit}. Rejestracja potwierdzi odwołanie SMS-em.", {
    visit: visitLine(v),
  });
export const lateText = () =>
  t(
    "Dziękujemy za informację — przekazaliśmy ją rejestracji, która zdecyduje, czy zdążymy przyjąć.",
  );
export const cancelDoneText = (v: VisitFacts) =>
  t(
    "Potwierdzamy odwołanie wizyty {visit}. Jeśli chcesz umówić nowy termin, odpisz na tę wiadomość.",
    {
      visit: visitLine(v),
    },
  );

export const INTENT_TITLES = (): Record<Exclude<ConfirmIntent, "confirm">, string> => ({
  change: t("Prośba o zmianę terminu"),
  cancel: t("Prośba o odwołanie wizyty"),
  late: t("Pacjent się spóźni"),
});
