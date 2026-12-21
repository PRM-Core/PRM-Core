/**
 * Settings of the cases — how the agent handles a patient's message and how
 * a doctor is asked. Stored in `app_settings` under `cases.settings`; every
 * value is normalised on the way in, so a hand-edited row cannot break the
 * engine.
 */

/** Organizational topics the agent may answer on its own, from the knowledge base. */
export const AUTO_TOPICS = [
  "hours",
  "address",
  "directions",
  "preparation",
  "payment",
  "confirm",
  "reschedule",
] as const;
export type AutoTopic = (typeof AUTO_TOPICS)[number];

export interface CaseSettings {
  enabled: boolean;
  /** Topics the agent answers itself when the knowledge base has the answer. */
  autoAnswerTopics: AutoTopic[];
  /** A message longer than this, or with several questions, goes to a person as a draft. */
  simpleMaxChars: number;
  /** How long the front desk has before the next person is told (demo: 15 min). */
  staffMinutes: number;
  /** How long the doctor has before a reminder, and again before the desk takes over (demo: 4 h). */
  doctorMinutes: number;
  /** A message within this many minutes of the case's last one may continue it. */
  followUpMinutes: number;
  /** Below this the agent does not pick a doctor; the desk does. */
  minRoutingConfidence: number;
  /** At or above this the doctor gets the header and the question in one message. Null: never. */
  skipHandshakeAboveConfidence: number | null;
  /**
   * The doctor's answer is medical content. On: it is not sent by SMS — the
   * front desk delivers it by an encrypted channel. Off (demo, test data
   * only): it goes by SMS.
   */
  medicalViaEncryptedEmail: boolean;
  /** Whether the doctor's header names the visit date. */
  showVisitDateToDoctor: boolean;
  /** The answer promised to a patient after an escalation, in hours from then. */
  promiseHours: number;
  /** Agent-answered cases close themselves after this many hours of quiet. */
  autoCloseHours: number;
  /** The longest answer the agent writes on its own, in characters. */
  maxAgentChars: number;
  /**
   * The emergency number an alarm answer names. Empty: by the installation's
   * market — 112 in Poland (`PRM_LOCALE=pl`), 911 in the United States (`en`).
   * A clinic elsewhere sets its own (999 in the UK, 000 in Australia…).
   */
  emergencyNumber: string;
}

export const DEFAULT_CASE_SETTINGS: CaseSettings = {
  enabled: false,
  autoAnswerTopics: ["hours", "address", "directions", "preparation", "payment", "confirm"],
  simpleMaxChars: 240,
  staffMinutes: 15,
  doctorMinutes: 240,
  followUpMinutes: 30,
  minRoutingConfidence: 0.6,
  skipHandshakeAboveConfidence: null,
  medicalViaEncryptedEmail: true,
  showVisitDateToDoctor: true,
  promiseHours: 2,
  autoCloseHours: 24,
  maxAgentChars: 320,
  emergencyNumber: "",
};

/** The number the patient is told to call in an emergency. */
export function emergencyNumberOf(
  settings: Pick<CaseSettings, "emergencyNumber">,
  locale: "pl" | "en",
): string {
  return settings.emergencyNumber || (locale === "pl" ? "112" : "911");
}

const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

const int = (v: unknown, fallback: number, min: number, max: number): number => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
};

const frac = (v: unknown, fallback: number): number => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : fallback;
};

export function normalizeCaseSettings(raw: unknown): CaseSettings {
  const o = obj(raw);
  const d = DEFAULT_CASE_SETTINGS;
  const topics = Array.isArray(o.autoAnswerTopics)
    ? o.autoAnswerTopics.filter((x): x is AutoTopic => AUTO_TOPICS.includes(x as AutoTopic))
    : d.autoAnswerTopics;
  const skip = o.skipHandshakeAboveConfidence;
  return {
    enabled: o.enabled === true,
    autoAnswerTopics: [...new Set(topics)],
    simpleMaxChars: int(o.simpleMaxChars, d.simpleMaxChars, 40, 2000),
    staffMinutes: int(o.staffMinutes, d.staffMinutes, 1, 24 * 60),
    doctorMinutes: int(o.doctorMinutes, d.doctorMinutes, 5, 7 * 24 * 60),
    followUpMinutes: int(o.followUpMinutes, d.followUpMinutes, 1, 24 * 60),
    minRoutingConfidence: frac(o.minRoutingConfidence, d.minRoutingConfidence),
    skipHandshakeAboveConfidence:
      skip === null || skip === undefined || skip === "" ? null : frac(skip, 0.9),
    medicalViaEncryptedEmail:
      typeof o.medicalViaEncryptedEmail === "boolean"
        ? o.medicalViaEncryptedEmail
        : d.medicalViaEncryptedEmail,
    showVisitDateToDoctor:
      typeof o.showVisitDateToDoctor === "boolean"
        ? o.showVisitDateToDoctor
        : d.showVisitDateToDoctor,
    promiseHours: int(o.promiseHours, d.promiseHours, 1, 72),
    autoCloseHours: int(o.autoCloseHours, d.autoCloseHours, 1, 24 * 30),
    maxAgentChars: int(o.maxAgentChars, d.maxAgentChars, 70, 1000),
    emergencyNumber:
      typeof o.emergencyNumber === "string" && /^\d{2,6}$/.test(o.emergencyNumber.trim())
        ? o.emergencyNumber.trim()
        : "",
  };
}
