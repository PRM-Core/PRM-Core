/**
 * The reception's view of the queue — "Zwolnione terminy": every freed slot
 * that is still being offered, who was asked and what they answered, the
 * calls waiting for a person, and the report. Read side only; the actions are
 * in `engine.server.ts`.
 */
import { and, desc, eq, gte, inArray, or } from "drizzle-orm";
import { getDb } from "../db/client.server";
import { contacts, contactVisits, slotOffers, slotReleases } from "../db/schema";
import { activeScheduleProvider, getSlotQueueSettings, nextCandidates } from "./engine.server";
import { queueReport, type QueueReport } from "./report";
import type { SlotQueueSettings } from "./settings";
import { activeVoiceCaller } from "./voice";
import { windowFor, type SlotWindow } from "./windows";

const DAY = 24 * 60 * 60 * 1000;
/** Closed slots stay on the list this long, so yesterday's outcome is still visible. */
const CLOSED_VISIBLE_DAYS = 7;

export interface OfferView {
  id: string;
  contactId: string;
  name: string;
  /** Shown for a call the reception has to make — nowhere else. */
  phone: string;
  channel: string;
  status: string;
  waveNo: number;
  sentAt: number;
  expiresAt: number;
  staffReason: string;
  ownVisitAt: number | null;
  daysEarlier: number;
}

export interface ReleaseView {
  id: string;
  doctor: string;
  service: string;
  title: string;
  location: string;
  startsAt: number;
  releasedAt: number;
  reason: string;
  status: string;
  /** The window the slot is in now; null once it is closed. */
  window: SlotWindow | null;
  leadMinutes: number;
  paused: boolean;
  waveNo: number;
  lostReason: string;
  filledVia: string;
  daysEarlier: number | null;
  valueGrosze: number | null;
  releasedBy: string;
  filledBy: string;
  offers: OfferView[];
  /** Who would be asked next — only for a slot still on offer. */
  next: NextCandidateView[];
}

export interface NextCandidateView {
  visitId: string;
  contactId: string;
  name: string;
  ownVisitAt: number;
  daysEarlier: number;
  /** Why the reception calls this patient instead of the machine, when it does. */
  staffReasons: string[];
}

export interface SlotPanel {
  enabled: boolean;
  /** A voice machine is installed and switched on; otherwise same-day calls are the reception's. */
  voicebot: boolean;
  /** `local`: the queue moves visits itself; `manual`: the reception moves them in the booking system. */
  schedule: string;
  requireStaffApproval: boolean;
  releases: ReleaseView[];
}

const fullName = (c: { firstName: string; lastName: string } | undefined) =>
  c ? `${c.firstName} ${c.lastName}`.trim() : "";

export async function loadSlotPanel(now = Date.now()): Promise<SlotPanel> {
  const db = getDb();
  const settings = await getSlotQueueSettings();
  const provider = await activeScheduleProvider();
  const voicebot = settings.voicebotEnabled && (await activeVoiceCaller()) !== null;

  const rows = await db
    .select()
    .from(slotReleases)
    .where(
      or(
        inArray(slotReleases.status, ["open", "pending_move"]),
        gte(slotReleases.releasedAt, now - CLOSED_VISIBLE_DAYS * DAY),
      ),
    )
    .orderBy(desc(slotReleases.releasedAt))
    .limit(80);
  if (rows.length === 0) {
    return {
      enabled: settings.enabled,
      voicebot,
      schedule: provider.id,
      requireStaffApproval: settings.requireStaffApproval,
      releases: [],
    };
  }

  const offers = await db
    .select()
    .from(slotOffers)
    .where(
      inArray(
        slotOffers.releaseId,
        rows.map((r) => r.id),
      ),
    );
  const nextBy = new Map<string, Awaited<ReturnType<typeof nextCandidates>>>();
  for (const r of rows) {
    if (r.status === "open") nextBy.set(r.id, await nextCandidates(r, settings, now));
  }
  const contactIds = [
    ...new Set([
      ...[...nextBy.values()].flat().map((c) => c.visit.contactId),
      ...offers.map((o) => o.contactId),
      ...rows.map((r) => r.contactId),
      ...rows.map((r) => r.filledByContactId ?? ""),
    ]),
  ].filter(Boolean);
  const people = contactIds.length
    ? await db
        .select({
          id: contacts.id,
          firstName: contacts.firstName,
          lastName: contacts.lastName,
          phone: contacts.phone,
        })
        .from(contacts)
        .where(inArray(contacts.id, contactIds))
    : [];
  const person = new Map(people.map((p) => [p.id, p]));
  const visitIds = [...new Set(offers.map((o) => o.visitId))];
  const visits = visitIds.length
    ? await db
        .select({ id: contactVisits.id, startsAt: contactVisits.startsAt })
        .from(contactVisits)
        .where(inArray(contactVisits.id, visitIds))
    : [];
  const visitAt = new Map(visits.map((v) => [v.id, v.startsAt]));

  const order = (status: string) => (status === "pending_move" ? 0 : status === "open" ? 1 : 2);
  const releases = rows
    .map((r): ReleaseView => {
      const own = offers
        .filter((o) => o.releaseId === r.id)
        .sort((a, b) => a.waveNo - b.waveNo || a.sentAt - b.sentAt);
      const live = r.status === "open";
      return {
        id: r.id,
        doctor: r.doctor,
        service: r.service,
        title: r.title,
        location: r.location,
        startsAt: r.startsAt,
        releasedAt: r.releasedAt,
        reason: r.releaseReason,
        status: r.status,
        window: live ? windowFor(r.startsAt, now, settings, r.service) : null,
        leadMinutes: Math.round((r.startsAt - now) / 60000),
        paused: r.paused === 1,
        waveNo: r.waveNo,
        lostReason: r.lostReason,
        filledVia: r.filledVia,
        daysEarlier: r.daysEarlier,
        valueGrosze: r.valueGrosze,
        releasedBy: fullName(person.get(r.contactId)),
        filledBy: fullName(person.get(r.filledByContactId ?? "")),
        offers: own.map((o) => ({
          id: o.id,
          contactId: o.contactId,
          name: fullName(person.get(o.contactId)),
          phone:
            o.channel === "staff_call" && o.status === "sent"
              ? (person.get(o.contactId)?.phone ?? "")
              : "",
          channel: o.channel,
          status: o.status,
          waveNo: o.waveNo,
          sentAt: o.sentAt,
          expiresAt: o.expiresAt,
          staffReason: o.staffReason,
          ownVisitAt: visitAt.get(o.visitId) ?? null,
          daysEarlier: o.daysEarlier,
        })),
        next: (nextBy.get(r.id) ?? []).map((c) => ({
          visitId: c.visit.visitId,
          contactId: c.visit.contactId,
          name: fullName(person.get(c.visit.contactId)),
          ownVisitAt: c.visit.startsAt,
          daysEarlier: c.daysEarlier,
          staffReasons: c.staffReasons,
        })),
      };
    })
    .sort((a, b) => order(a.status) - order(b.status) || a.startsAt - b.startsAt);

  return {
    enabled: settings.enabled,
    voicebot,
    schedule: provider.id,
    requireStaffApproval: settings.requireStaffApproval,
    releases,
  };
}

/** The report for slots freed in the last `days` days. */
export async function loadQueueReport(days: number, now = Date.now()): Promise<QueueReport> {
  const db = getDb();
  const from = now - Math.max(1, Math.min(days, 366)) * DAY;
  const releases = await db
    .select()
    .from(slotReleases)
    .where(and(gte(slotReleases.releasedAt, from)));
  const offers = releases.length
    ? await db
        .select({ channel: slotOffers.channel, status: slotOffers.status })
        .from(slotOffers)
        .where(
          inArray(
            slotOffers.releaseId,
            releases.map((r) => r.id),
          ),
        )
    : [];
  // A slot that merely ran out before the queue was switched on is not a result.
  return queueReport(
    releases.filter((r) => r.status !== "expired"),
    offers,
  );
}

/** A patient's upcoming visits with the two consents — for the contact card. */
export async function visitConsents(contactId: string, now = Date.now()) {
  const rows = await getDb()
    .select()
    .from(contactVisits)
    .where(and(eq(contactVisits.contactId, contactId), gte(contactVisits.startsAt, now)));
  return rows
    .filter((v) => v.systemStatus !== "cancelled" && v.systemStatus !== "completed")
    .sort((a, b) => (a.startsAt ?? 0) - (b.startsAt ?? 0))
    .map((v) => ({
      visitId: v.id,
      title: v.title,
      doctor: v.doctor,
      startsAt: v.startsAt,
      earlier: v.earlierSlotOptIn === 1,
      sameDay: v.sameDayCallOptIn === 1,
      source: v.optInSource,
      optInAt: v.optInAt,
      offersWithoutResponse: v.offersWithoutResponse,
      /** Waiting for the patient's SMS answer to the consent question. */
      asked: v.consentDialog === "earlier" || v.consentDialog === "same_day",
    }));
}

export type { QueueReport, SlotQueueSettings };
