/**
 * Which window a freed slot is in — the one thing that decides the channel.
 * Pure; the clock comes in as an argument, wall-clock time is Poland's.
 *
 *   A — in advance (24 h or more, or tomorrow): SMS in waves
 *   B — today, above the threshold: one phone call at a time
 *   C — below the threshold: nothing is offered, the slot is lost
 */
import { warsawDay, warsawMinuteOfDay, warsawOffset } from "../visits/warsaw-time";
import type { HoursRange, SlotQueueSettings } from "./settings";

export type SlotWindow = "A" | "B" | "C";

const MIN = 60 * 1000;
const HOUR = 60 * MIN;

const fold = (s: string) => s.trim().toLowerCase();

/** The lost threshold for this service, in minutes — a service of its own first. */
export function lostThresholdFor(settings: SlotQueueSettings, service: string): number {
  const name = fold(service);
  for (const rule of settings.lostThresholdByService) {
    if (name !== "" && name.includes(fold(rule.match))) return rule.minutes;
  }
  return settings.lostThresholdMinutes;
}

export function windowFor(
  startsAt: number,
  now: number,
  settings: SlotQueueSettings,
  service = "",
): SlotWindow {
  const lead = startsAt - now;
  if (lead < lostThresholdFor(settings, service) * MIN) return "C";
  // Same-day calls are for today's slots only: a slot tomorrow morning is
  // under 24 h away too, but it is still an SMS, with a short time to answer.
  if (lead < 24 * HOUR && warsawDay(startsAt) === warsawDay(now)) return "B";
  return "A";
}

/** Minutes a patient has to answer an SMS offer sent now. */
export function offerExpiryMinutes(
  startsAt: number,
  now: number,
  settings: SlotQueueSettings,
): number {
  const lead = startsAt - now;
  if (lead >= 48 * HOUR) return settings.offerExpiryMinutes.far;
  if (lead >= 24 * HOUR) return settings.offerExpiryMinutes.near;
  return settings.offerExpiryMinutes.tomorrow;
}

/**
 * When an offer sent now stops being valid: the time to answer, but never past
 * the moment the slot itself is lost.
 */
export function offerExpiresAt(
  startsAt: number,
  now: number,
  settings: SlotQueueSettings,
  service = "",
): number {
  const byAnswer = now + offerExpiryMinutes(startsAt, now, settings) * MIN;
  const bySlot = startsAt - lostThresholdFor(settings, service) * MIN;
  return Math.min(byAnswer, bySlot);
}

const minutes = (hhmm: string): number => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

/** Is it inside the range now, by the clock in Poland. The end is exclusive. */
export function withinHours(now: number, range: HoursRange): boolean {
  const minute = warsawMinuteOfDay(now);
  return minute >= minutes(range.from) && minute < minutes(range.to);
}

/** Start of the Warsaw day `now` falls in, epoch ms — right on the days the clocks change too. */
export function startOfWarsawDay(now: number): number {
  const day = warsawDay(now);
  // Midnight may still have had the other offset; ask for the offset there.
  const guess = Date.parse(`${day}T00:00:00${warsawOffset(now)}`);
  return Date.parse(`${day}T00:00:00${warsawOffset(guess)}`);
}
