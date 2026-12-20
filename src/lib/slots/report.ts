/**
 * The queue's numbers: how many freed slots were filled again, how fast, by
 * which channel, and what the filled and the lost ones were worth. Pure — the
 * rows come in, the report comes out.
 */
import { warsawDay } from "../visits/warsaw-time";

export interface ReportRelease {
  doctor: string;
  service: string;
  releasedAt: number;
  releaseWindow: string;
  status: string;
  filledVia: string;
  filledAt: number | null;
  daysEarlier: number | null;
  lostReason: string;
  valueGrosze: number | null;
}

export interface ReportOffer {
  channel: string;
  status: string;
}

export interface ChannelStats {
  offers: number;
  accepted: number;
  /** Accepted / offers that have ended; null when none has. */
  conversion: number | null;
}

export interface QueueTotals {
  released: number;
  /** Filled again, any way. */
  filled: number;
  /** Filled by an offer of the queue (SMS, voice machine, the reception's call). */
  filledByQueue: number;
  /** Booked past the queue, by hand or in the booking system. */
  filledOutside: number;
  lost: number;
  lostByReason: { late_cancel: number; no_candidates: number; no_acceptance: number };
  /** Still being offered, or waiting for the reception to move the visit. */
  inProgress: number;
  /** Filled by the queue / freed slots that have ended. */
  fillRate: number | null;
  fillRateA: number | null;
  fillRateB: number | null;
  medianMinutesToFill: number | null;
  medianDaysEarlier: number | null;
  valueRecoveredGrosze: number;
  valueLostGrosze: number;
}

export interface QueueReport {
  totals: QueueTotals;
  channels: { sms: ChannelStats; voicebot: ChannelStats; staff_call: ChannelStats };
  /** Calls the reception made: tasks that got an outcome. */
  staffCallsMade: number;
  byDoctor: { name: string; totals: QueueTotals }[];
  byService: { name: string; totals: QueueTotals }[];
  byDay: { day: string; released: number; filled: number; lost: number }[];
}

/** Published results of Epic's Fast Pass — a yardstick, not a promise. */
export const FAST_PASS_BENCHMARK = {
  mayoMovedShare: 0.246,
  ucsfOfferAcceptance: 0.11,
  medianDaysEarlier: [14, 15] as const,
};

const QUEUE_CHANNELS = new Set(["sms", "voicebot", "staff_call"]);

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

const ratio = (part: number, whole: number): number | null => (whole > 0 ? part / whole : null);

export function totalsOf(releases: ReportRelease[]): QueueTotals {
  const filled = releases.filter((r) => r.status === "filled");
  const byQueue = filled.filter((r) => QUEUE_CHANNELS.has(r.filledVia));
  const lost = releases.filter((r) => r.status === "lost");
  const ended = releases.filter((r) => r.status === "filled" || r.status === "lost");
  const inWindow = (w: string) => {
    const of = ended.filter((r) => r.releaseWindow === w);
    return ratio(
      of.filter((r) => r.status === "filled" && QUEUE_CHANNELS.has(r.filledVia)).length,
      of.length,
    );
  };
  const sum = (rows: ReportRelease[]) => rows.reduce((acc, r) => acc + (r.valueGrosze ?? 0), 0);
  return {
    released: releases.length,
    filled: filled.length,
    filledByQueue: byQueue.length,
    filledOutside: filled.length - byQueue.length,
    lost: lost.length,
    lostByReason: {
      late_cancel: lost.filter((r) => r.lostReason === "late_cancel").length,
      no_candidates: lost.filter((r) => r.lostReason === "no_candidates").length,
      no_acceptance: lost.filter((r) => r.lostReason === "no_acceptance").length,
    },
    inProgress: releases.filter((r) => r.status === "open" || r.status === "pending_move").length,
    fillRate: ratio(byQueue.length, ended.length),
    fillRateA: inWindow("A"),
    fillRateB: inWindow("B"),
    medianMinutesToFill: median(
      byQueue
        .filter((r) => r.filledAt !== null)
        .map((r) => Math.max(0, Math.round((r.filledAt! - r.releasedAt) / 60000))),
    ),
    medianDaysEarlier: median(
      byQueue.filter((r) => r.daysEarlier !== null).map((r) => r.daysEarlier!),
    ),
    valueRecoveredGrosze: sum(byQueue),
    valueLostGrosze: sum(lost),
  };
}

function channelStats(offers: ReportOffer[], channel: string): ChannelStats {
  const of = offers.filter((o) => o.channel === channel);
  const ended = of.filter((o) => o.status !== "sent");
  const accepted = of.filter((o) => o.status === "accepted").length;
  return { offers: of.length, accepted, conversion: ratio(accepted, ended.length) };
}

function grouped(
  releases: ReportRelease[],
  key: (r: ReportRelease) => string,
): { name: string; totals: QueueTotals }[] {
  const groups = new Map<string, ReportRelease[]>();
  for (const r of releases) {
    const name = key(r).trim();
    if (!name) continue;
    groups.set(name, [...(groups.get(name) ?? []), r]);
  }
  return [...groups.entries()]
    .map(([name, rows]) => ({ name, totals: totalsOf(rows) }))
    .sort((a, b) => b.totals.released - a.totals.released || a.name.localeCompare(b.name));
}

export function queueReport(releases: ReportRelease[], offers: ReportOffer[]): QueueReport {
  const days = new Map<string, { released: number; filled: number; lost: number }>();
  for (const r of releases) {
    const day = warsawDay(r.releasedAt);
    const row = days.get(day) ?? { released: 0, filled: 0, lost: 0 };
    row.released++;
    if (r.status === "filled") row.filled++;
    if (r.status === "lost") row.lost++;
    days.set(day, row);
  }
  return {
    totals: totalsOf(releases),
    channels: {
      sms: channelStats(offers, "sms"),
      voicebot: channelStats(offers, "voicebot"),
      staff_call: channelStats(offers, "staff_call"),
    },
    staffCallsMade: offers.filter((o) => o.channel === "staff_call" && o.status !== "sent").length,
    byDoctor: grouped(releases, (r) => r.doctor),
    byService: grouped(releases, (r) => r.service),
    byDay: [...days.entries()]
      .map(([day, row]) => ({ day, ...row }))
      .sort((a, b) => a.day.localeCompare(b.day)),
  };
}
