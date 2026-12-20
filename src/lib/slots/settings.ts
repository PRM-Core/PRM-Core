/**
 * Settings of the earlier-slot queue — one installation is one clinic, so one
 * set. Pure: the defaults, and reading a stored value without trusting it.
 *
 * The numbers are a starting proposal to be calibrated on a clinic's own data
 * (the three-hour threshold, the wave of five, the answer times), which is why
 * every one of them is a setting and none is a constant in the engine.
 */

export type MatchBy = "provider" | "service" | "both";

/** A wall-clock range in Poland, "HH:MM"–"HH:MM". */
export interface HoursRange {
  from: string;
  to: string;
}

export interface SlotQueueSettings {
  /** Off until the clinic turns it on: the queue writes to patients. */
  enabled: boolean;
  /** Since when — visits registered earlier are not asked for consent by SMS. */
  enabledAt: number | null;
  /** Below this many minutes before the visit the slot is counted as lost. */
  lostThresholdMinutes: number;
  /** Another threshold for some services (e.g. a teleconsultation): first match on the service name wins. */
  lostThresholdByService: { match: string; minutes: number }[];
  /** How many patients get the SMS offer at once. */
  waveSize: number;
  /** Minutes to answer: 48 h or more ahead / 24–48 h / a slot tomorrow under 24 h. */
  offerExpiryMinutes: { far: number; near: number; tomorrow: number };
  maxOffersPerDayPerAppointment: number;
  /** After this many offers without any reaction the consent ends. */
  maxOffersWithoutResponse: number;
  smsSendHours: HoursRange;
  /** The reception's working hours — calls only then. */
  callHours: HoursRange;
  matchBy: MatchBy;
  /** Who gets a call from the reception instead of the machine. */
  routeToStaff: {
    age65: boolean;
    firstVisit: boolean;
    priorityServices: boolean;
    hungUpBefore: boolean;
  };
  /** Service names (fragments) counted as priority or expensive. */
  priorityServices: string[];
  /** A visit at or above this price is "expensive"; null = price does not decide. */
  expensiveFromGrosze: number | null;
  /** Use the voice machine for same-day calls — only when the installation has one. */
  voicebotEnabled: boolean;
  /** The reception confirms every move before it is written to the schedule. */
  requireStaffApproval: boolean;
  /** Ask patients from foreign booking channels for the consent by SMS. */
  askConsentBySms: boolean;
  /** Tell the others the slot is gone: only those who answer afterwards, or everyone at once. */
  notifyOthersWhenTaken: "on_reply" | "all";
  /** Weights of the candidate order; they need not add up to one. */
  weights: { acceleration: number; responsiveness: number; priority: number; waiting: number };
}

export const DEFAULT_SLOT_QUEUE_SETTINGS: SlotQueueSettings = {
  enabled: false,
  enabledAt: null,
  lostThresholdMinutes: 180,
  lostThresholdByService: [],
  waveSize: 5,
  offerExpiryMinutes: { far: 120, near: 45, tomorrow: 30 },
  maxOffersPerDayPerAppointment: 1,
  maxOffersWithoutResponse: 10,
  smsSendHours: { from: "08:00", to: "20:00" },
  callHours: { from: "08:00", to: "18:00" },
  matchBy: "provider",
  routeToStaff: { age65: true, firstVisit: true, priorityServices: true, hungUpBefore: true },
  priorityServices: [],
  expensiveFromGrosze: null,
  voicebotEnabled: true,
  requireStaffApproval: false,
  askConsentBySms: false,
  notifyOthersWhenTaken: "on_reply",
  weights: { acceleration: 0.5, responsiveness: 0.25, priority: 0.1, waiting: 0.15 },
};

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

const int = (v: unknown, fallback: number, min: number, max: number): number => {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
};
const weight = (v: unknown, fallback: number): number => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) && n >= 0 && n <= 10 ? n : fallback;
};
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === "boolean" ? v : fallback);
const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

function hours(v: unknown, fallback: HoursRange): HoursRange {
  const o = obj(v);
  const from = typeof o.from === "string" && HHMM.test(o.from) ? o.from : fallback.from;
  const to = typeof o.to === "string" && HHMM.test(o.to) ? o.to : fallback.to;
  // A range that ends before it starts would silence the queue for good.
  return from < to ? { from, to } : fallback;
}

/** A stored or submitted value made safe: unknown keys dropped, numbers clamped. */
export function normalizeSlotQueueSettings(raw: unknown): SlotQueueSettings {
  const d = DEFAULT_SLOT_QUEUE_SETTINGS;
  const o = obj(raw);
  const expiry = obj(o.offerExpiryMinutes);
  const route = obj(o.routeToStaff);
  const w = obj(o.weights);
  const matchBy =
    o.matchBy === "service" || o.matchBy === "both" || o.matchBy === "provider"
      ? o.matchBy
      : d.matchBy;
  const byService = Array.isArray(o.lostThresholdByService)
    ? o.lostThresholdByService
        .map((x) => obj(x))
        .filter((x) => typeof x.match === "string" && x.match.trim() !== "")
        .map((x) => ({
          match: String(x.match).trim().slice(0, 80),
          minutes: int(x.minutes, d.lostThresholdMinutes, 0, 24 * 60),
        }))
        .slice(0, 20)
    : [];
  const priority = Array.isArray(o.priorityServices)
    ? o.priorityServices
        .filter((x): x is string => typeof x === "string" && x.trim() !== "")
        .map((x) => x.trim().slice(0, 80))
        .slice(0, 40)
    : [];
  const expensive =
    o.expensiveFromGrosze === null || o.expensiveFromGrosze === undefined
      ? null
      : int(o.expensiveFromGrosze, 0, 0, 100_000_000);
  return {
    enabled: bool(o.enabled, d.enabled),
    enabledAt: typeof o.enabledAt === "number" && Number.isFinite(o.enabledAt) ? o.enabledAt : null,
    lostThresholdMinutes: int(o.lostThresholdMinutes, d.lostThresholdMinutes, 0, 24 * 60),
    lostThresholdByService: byService,
    waveSize: int(o.waveSize, d.waveSize, 1, 20),
    offerExpiryMinutes: {
      far: int(expiry.far, d.offerExpiryMinutes.far, 5, 24 * 60),
      near: int(expiry.near, d.offerExpiryMinutes.near, 5, 24 * 60),
      tomorrow: int(expiry.tomorrow, d.offerExpiryMinutes.tomorrow, 5, 24 * 60),
    },
    maxOffersPerDayPerAppointment: int(
      o.maxOffersPerDayPerAppointment,
      d.maxOffersPerDayPerAppointment,
      1,
      5,
    ),
    maxOffersWithoutResponse: int(o.maxOffersWithoutResponse, d.maxOffersWithoutResponse, 1, 100),
    smsSendHours: hours(o.smsSendHours, d.smsSendHours),
    callHours: hours(o.callHours, d.callHours),
    matchBy,
    routeToStaff: {
      age65: bool(route.age65, d.routeToStaff.age65),
      firstVisit: bool(route.firstVisit, d.routeToStaff.firstVisit),
      priorityServices: bool(route.priorityServices, d.routeToStaff.priorityServices),
      hungUpBefore: bool(route.hungUpBefore, d.routeToStaff.hungUpBefore),
    },
    priorityServices: priority,
    expensiveFromGrosze: expensive,
    voicebotEnabled: bool(o.voicebotEnabled, d.voicebotEnabled),
    requireStaffApproval: bool(o.requireStaffApproval, d.requireStaffApproval),
    askConsentBySms: bool(o.askConsentBySms, d.askConsentBySms),
    notifyOthersWhenTaken: o.notifyOthersWhenTaken === "all" ? "all" : "on_reply",
    weights: {
      acceleration: weight(w.acceleration, d.weights.acceleration),
      responsiveness: weight(w.responsiveness, d.weights.responsiveness),
      priority: weight(w.priority, d.weights.priority),
      waiting: weight(w.waiting, d.weights.waiting),
    },
  };
}
