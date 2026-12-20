/**
 * The earlier-slot queue: a visit is cancelled, its slot is offered to patients
 * who have a later visit of the same kind and agreed to be told.
 *
 * Runs on the engine clock (`maybeRunSlotQueue`), so a cancellation is acted
 * on within seconds, not once a day. One pass:
 *
 *   1. consents that ended (the visit took place, was cancelled) are cleared,
 *   2. cancelled upcoming visits become `slot_releases` — one per visit,
 *   3. every open release is advanced by its window:
 *        A  (24 h or more, or tomorrow)  SMS in waves, each with a time to answer
 *        B  (today, above the threshold) one phone call at a time: the voice
 *           machine where there is one, the reception otherwise and always for
 *           patients the rules send to a person
 *        C  (below the threshold)        nothing is offered — the slot is lost
 *   4. patients from foreign booking channels are asked for the consent by SMS.
 *
 * "First one wins" is one conditional UPDATE on the release: whoever turns it
 * from `open` gets the slot, everybody else finds it taken. Nothing here is
 * offered to a visit without the consent, and nothing is sent outside the
 * hours the clinic set.
 */
import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, gt, inArray, isNull, lte, ne, sql } from "drizzle-orm";
import { getDb } from "../db/client.server";
import {
  appSettings,
  contacts,
  contactVisits,
  slotOffers,
  slotReleases,
  type ContactRow,
  type ContactVisitRow,
  type SlotOfferChannel,
  type SlotOfferRow,
  type SlotReleaseRow,
} from "../db/schema";
import { checkConsent } from "../consent/consent.server";
import { logStep } from "../engine/log.server";
import { recordOutboundMessage } from "../inbox/inbox.server";
import { peselInfo } from "../pesel";
import { resolveReplySmsSender } from "../sms/senders.server";
import { sendSms } from "../sms/twilio.server";
import { activeBookingSystem } from "../booking-system/provider";
import { t } from "../i18n";
import {
  rankCandidates,
  type Candidate,
  type CandidateVisit,
  type FreedSlot,
  type PatientFacts,
} from "./candidates";
import { localScheduleProvider, manualScheduleProvider } from "./local-provider.server";
import { parseConsentReply, parseOfferReply } from "./replies";
import type { ScheduleProvider } from "./schedule-provider";
import {
  DEFAULT_SLOT_QUEUE_SETTINGS,
  normalizeSlotQueueSettings,
  type SlotQueueSettings,
} from "./settings";
import {
  clarifyText,
  confirmedText,
  consentQuestionText,
  consentRefusedText,
  consentSavedText,
  declinedText,
  expiredText,
  moveFailedText,
  offerText,
  pendingMoveText,
  sameDayQuestionText,
  takenText,
  withdrawnText,
  type OfferFacts,
} from "./texts";
import { activeVoiceCaller, type VoiceOutcome } from "./voice";
import { lostThresholdFor, offerExpiresAt, windowFor, withinHours } from "./windows";

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

const SETTINGS_KEY = "slot_queue.settings";
const BASELINE_KEY = "slot_queue.baseline";
/** How long the voice machine may take over one call before the next patient is tried. */
export const VOICE_CALL_TIMEOUT_MS = 5 * MIN;
/** A consent question nobody answered stops waiting for its "yes". */
export const CONSENT_DIALOG_DAYS = 7;
/** No point asking about earlier slots for a visit this close. */
const CONSENT_ASK_MIN_LEAD_MS = 2 * DAY;
const CONSENT_ASK_BATCH = 20;

// ── settings ────────────────────────────────────────────────────────────────

export async function getSlotQueueSettings(): Promise<SlotQueueSettings> {
  const row = await getDb()
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, SETTINGS_KEY))
    .get();
  if (!row) return { ...DEFAULT_SLOT_QUEUE_SETTINGS };
  try {
    return normalizeSlotQueueSettings(JSON.parse(row.value));
  } catch {
    return { ...DEFAULT_SLOT_QUEUE_SETTINGS };
  }
}

/** Saves a (partial) change. Turning the queue on stamps the moment it started. */
export async function saveSlotQueueSettings(
  patch: Record<string, unknown>,
  now = Date.now(),
): Promise<SlotQueueSettings> {
  const current = await getSlotQueueSettings();
  const next = normalizeSlotQueueSettings({ ...current, ...patch, enabledAt: current.enabledAt });
  if (next.enabled && !current.enabled) next.enabledAt = now;
  if (!next.enabled) next.enabledAt = null;
  const value = JSON.stringify(next);
  await getDb()
    .insert(appSettings)
    .values({ key: SETTINGS_KEY, value })
    .onConflictDoUpdate({ target: appSettings.key, set: { value } });
  return next;
}

/** Which schedule the queue writes to: this installation's own, or nobody's (the reception moves the visit). */
export async function activeScheduleProvider(): Promise<ScheduleProvider> {
  return (await activeBookingSystem()) ? manualScheduleProvider : localScheduleProvider;
}

// ── small helpers ───────────────────────────────────────────────────────────

const isLive = (v: { systemStatus: string }) =>
  v.systemStatus !== "cancelled" && v.systemStatus !== "completed";

/** Service type of a visit: its speciality, or the title when there is none. */
const serviceOf = (v: { specialization: string; title: string }) =>
  v.specialization.trim() || v.title.replace(/ — [^—]*$/, "").trim();

async function contactOf(id: string): Promise<ContactRow | null> {
  return (await getDb().select().from(contacts).where(eq(contacts.id, id)).get()) ?? null;
}

/**
 * One SMS to one patient, recorded in the inbox so the thread shows the whole
 * exchange. Service messages about the patient's own visit: the marketing
 * consent is not asked for, "do not contact" still stops it.
 */
async function smsTo(contact: ContactRow, body: string): Promise<boolean> {
  if (!contact.phone) return false;
  if (!checkConsent(contact, "sms", "administrative").allowed) return false;
  const sender = await resolveReplySmsSender();
  if (!sender) return false;
  try {
    await sendSms({ to: contact.phone, fromNumber: sender.value, body });
    await recordOutboundMessage({
      contactId: contact.id,
      channel: "sms",
      subject: "SMS",
      body,
      source: "agent",
    });
    return true;
  } catch (err) {
    await logStep({
      kind: "error",
      contactId: contact.id,
      message: t("Kolejka terminów: nie udało się wysłać SMS-a: {err}", {
        err: err instanceof Error ? err.message : String(err),
      }),
      detail: { source: "slot-queue" },
    });
    return false;
  }
}

function factsOf(
  release: SlotReleaseRow,
  offer: Pick<SlotOfferRow, "expiresAt">,
  ownVisitAt: number,
): OfferFacts {
  return {
    doctor: release.doctor,
    slotStartsAt: release.startsAt,
    ownVisitAt,
    expiresAt: offer.expiresAt,
    location: release.location,
  };
}

const slotOf = (r: SlotReleaseRow): FreedSlot => ({
  contactId: r.contactId,
  doctor: r.doctor,
  service: r.service,
  location: r.location,
  startsAt: r.startsAt,
  durationMin: r.durationMin,
});

const scheduleSlotOf = (r: SlotReleaseRow) => ({
  visitId: r.visitId,
  doctor: r.doctor,
  service: r.service,
  location: r.location,
  startsAt: r.startsAt,
  durationMin: r.durationMin,
});

// ── consent ─────────────────────────────────────────────────────────────────

/** The reception (or the booking form) records the two answers for one visit. */
export async function setVisitConsent(input: {
  visitId: string;
  earlier: boolean;
  sameDay: boolean;
  source: "online" | "phone" | "sms_followup" | "staff";
  now?: number;
}): Promise<boolean> {
  const now = input.now ?? Date.now();
  const updated = await getDb()
    .update(contactVisits)
    .set({
      earlierSlotOptIn: input.earlier ? 1 : 0,
      // The second answer means nothing without the first.
      sameDayCallOptIn: input.earlier && input.sameDay ? 1 : 0,
      optInSource: input.source,
      optInAt: input.earlier ? now : null,
      consentDialog: "done",
      offersWithoutResponse: 0,
    })
    .where(eq(contactVisits.id, input.visitId))
    .returning({ id: contactVisits.id });
  return updated.length > 0;
}

/** "STOP OFERTY": every visit of the patient loses the consent. */
async function withdrawConsents(contactId: string): Promise<void> {
  await getDb()
    .update(contactVisits)
    .set({ earlierSlotOptIn: 0, sameDayCallOptIn: 0, consentDialog: "done" })
    .where(eq(contactVisits.contactId, contactId));
}

/** A consent ends with its visit: taken place, cancelled, or already in the past. */
async function expireConsents(now: number): Promise<void> {
  const db = getDb();
  await db
    .update(contactVisits)
    .set({ earlierSlotOptIn: 0, sameDayCallOptIn: 0 })
    .where(
      and(
        eq(contactVisits.earlierSlotOptIn, 1),
        sql`(${contactVisits.systemStatus} IN ('cancelled', 'completed') OR ${contactVisits.startsAt} <= ${now})`,
      ),
    );
  // A question nobody answered in a week no longer waits for its "yes".
  await db
    .update(contactVisits)
    .set({ consentDialog: "done" })
    .where(
      and(
        inArray(contactVisits.consentDialog, ["earlier", "same_day"]),
        lte(contactVisits.consentAskedAt, now - CONSENT_DIALOG_DAYS * DAY),
      ),
    );
}

/** An offer nobody reacted to: counted, and the tenth one ends the consent. */
async function countNoResponse(visitId: string, settings: SlotQueueSettings): Promise<void> {
  const db = getDb();
  const rows = await db
    .update(contactVisits)
    .set({ offersWithoutResponse: sql`${contactVisits.offersWithoutResponse} + 1` })
    .where(eq(contactVisits.id, visitId))
    .returning({ n: contactVisits.offersWithoutResponse });
  if ((rows[0]?.n ?? 0) >= settings.maxOffersWithoutResponse) {
    await db
      .update(contactVisits)
      .set({ earlierSlotOptIn: 0, sameDayCallOptIn: 0 })
      .where(eq(contactVisits.id, visitId));
  }
}

/** Any answer at all resets the count. */
async function resetNoResponse(visitId: string): Promise<void> {
  await getDb()
    .update(contactVisits)
    .set({ offersWithoutResponse: 0 })
    .where(eq(contactVisits.id, visitId));
}

// ── releases ────────────────────────────────────────────────────────────────

async function insertRelease(
  visit: ContactVisitRow,
  reason: SlotReleaseRow["releaseReason"],
  now: number,
  settings: SlotQueueSettings,
  preexisting = false,
): Promise<SlotReleaseRow | null> {
  if (visit.startsAt === null) return null;
  const service = serviceOf(visit);
  const window = windowFor(visit.startsAt, now, settings, service);
  const lost = window === "C";
  const row: SlotReleaseRow = {
    id: randomUUID(),
    visitId: visit.id,
    contactId: visit.contactId,
    doctor: visit.doctor,
    service,
    title: visit.title.replace(/ — [^—]*$/, ""),
    location: visit.location,
    startsAt: visit.startsAt,
    durationMin: visit.durationMin,
    releasedAt: now,
    releaseReason: reason,
    releaseWindow: window,
    // A slot found already too late when the queue was switched on is nobody's
    // late cancellation — it just ran out.
    status: lost ? (preexisting ? "expired" : "lost") : "open",
    filledByVisitId: null,
    filledByContactId: null,
    filledAt: null,
    filledVia: "",
    daysEarlier: null,
    lostReason: lost && !preexisting ? "late_cancel" : "",
    closedAt: lost ? now : null,
    valueGrosze: visit.priceGrosze,
    paused: 0,
    waveNo: 0,
  };
  const inserted = await getDb()
    .insert(slotReleases)
    .values(row)
    .onConflictDoNothing({ target: slotReleases.visitId })
    .returning({ id: slotReleases.id });
  return inserted.length > 0 ? row : null;
}

/** Cancelled upcoming visits that have no release yet become one each. */
async function recordReleases(now: number, settings: SlotQueueSettings): Promise<number> {
  const db = getDb();
  const cancelled = await db
    .select({ visit: contactVisits })
    .from(contactVisits)
    .leftJoin(slotReleases, eq(slotReleases.visitId, contactVisits.id))
    .where(
      and(
        eq(contactVisits.systemStatus, "cancelled"),
        gt(contactVisits.startsAt, now),
        isNull(slotReleases.id),
      ),
    );
  if (cancelled.length === 0) return 0;

  // The first pass after the queue is switched on meets cancellations it never
  // saw happen.
  const baseline = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, BASELINE_KEY))
    .get();
  const stamp = String(settings.enabledAt ?? 0);
  const preexisting = baseline?.value !== stamp;

  let created = 0;
  for (const { visit } of cancelled) {
    // A visit given up for an earlier slot was not cancelled by the patient.
    const moved = await db
      .select({ id: slotOffers.id })
      .from(slotOffers)
      .where(and(eq(slotOffers.visitId, visit.id), eq(slotOffers.status, "accepted")))
      .get();
    const row = await insertRelease(
      visit,
      moved ? "rescheduled_earlier" : "cancelled",
      now,
      settings,
      preexisting,
    );
    if (row) created++;
  }
  return created;
}

async function markBaseline(settings: SlotQueueSettings): Promise<void> {
  const value = String(settings.enabledAt ?? 0);
  await getDb()
    .insert(appSettings)
    .values({ key: BASELINE_KEY, value })
    .onConflictDoUpdate({ target: appSettings.key, set: { value } });
}

/** The reception frees a slot that no cancelled visit stands for (e.g. added hours). */
export async function addStaffRelease(input: {
  doctor: string;
  service: string;
  location?: string;
  startsAt: number;
  durationMin?: number | null;
  valueGrosze?: number | null;
  now?: number;
}): Promise<SlotReleaseRow> {
  const now = input.now ?? Date.now();
  const settings = await getSlotQueueSettings();
  const window = windowFor(input.startsAt, now, settings, input.service);
  const lost = window === "C";
  const row: SlotReleaseRow = {
    id: randomUUID(),
    visitId: `staff:${randomUUID()}`,
    contactId: "",
    doctor: input.doctor.trim(),
    service: input.service.trim(),
    title: input.service.trim(),
    location: (input.location ?? "").trim(),
    startsAt: input.startsAt,
    durationMin: input.durationMin ?? null,
    releasedAt: now,
    releaseReason: "staff",
    releaseWindow: window,
    status: lost ? "lost" : "open",
    filledByVisitId: null,
    filledByContactId: null,
    filledAt: null,
    filledVia: "",
    daysEarlier: null,
    lostReason: lost ? "late_cancel" : "",
    closedAt: lost ? now : null,
    valueGrosze: input.valueGrosze ?? null,
    paused: 0,
    waveNo: 0,
  };
  await getDb().insert(slotReleases).values(row);
  return row;
}

// ── candidates ──────────────────────────────────────────────────────────────

/** Everything the candidate rules need, read once for one release. */
async function candidatesFor(
  release: SlotReleaseRow,
  settings: SlotQueueSettings,
  now: number,
  sameDayOnly: boolean,
): Promise<Candidate[]> {
  const db = getDb();
  const later = await db
    .select()
    .from(contactVisits)
    .where(
      and(eq(contactVisits.earlierSlotOptIn, 1), gt(contactVisits.startsAt, release.startsAt)),
    );
  const live = later.filter(isLive);
  if (live.length === 0) return [];

  const contactIds = [...new Set(live.map((v) => v.contactId))];
  const people = await db.select().from(contacts).where(inArray(contacts.id, contactIds));
  const allVisits = await db
    .select()
    .from(contactVisits)
    .where(inArray(contactVisits.contactId, contactIds));
  const pastOffers = await db
    .select()
    .from(slotOffers)
    .where(inArray(slotOffers.contactId, contactIds));
  const offered = new Set(
    pastOffers.filter((o) => o.releaseId === release.id).map((o) => o.visitId),
  );

  const facts = new Map<string, PatientFacts>();
  for (const person of people) {
    const own = allVisits.filter((v) => v.contactId === person.id);
    const offers = pastOffers.filter((o) => o.contactId === person.id && o.status !== "sent");
    facts.set(person.id, {
      reachable: Boolean(person.phone) && checkConsent(person, "sms", "administrative").allowed,
      age: peselInfo(person.pesel, new Date(now))?.age ?? null,
      attendedVisits: own.filter(
        (v) => v.systemStatus === "completed" && v.startsAt !== null && v.startsAt <= now,
      ).length,
      // Taken by somebody else is not the patient's silence.
      offersTotal: offers.filter((o) => o.status !== "taken_by_other").length,
      offersAnswered: offers.filter((o) => o.status === "accepted" || o.status === "declined")
        .length,
      hungUpOnBot: offers.some((o) => o.channel === "voicebot" && o.rawResponse === "hung_up"),
      otherVisits: own
        .filter((v) => isLive(v) && v.startsAt !== null && v.startsAt > now)
        .map((v) => ({ visitId: v.id, startsAt: v.startsAt!, durationMin: v.durationMin })),
    });
  }

  const visits: CandidateVisit[] = live.map((v) => ({
    visitId: v.id,
    contactId: v.contactId,
    doctor: v.doctor,
    service: serviceOf(v),
    title: v.title,
    location: v.location,
    startsAt: v.startsAt!,
    durationMin: v.durationMin,
    priceGrosze: v.priceGrosze,
    earlierSlotOptIn: v.earlierSlotOptIn === 1,
    sameDayCallOptIn: v.sameDayCallOptIn === 1,
    optInAt: v.optInAt,
    lastOfferAt: v.lastOfferAt,
  }));
  return rankCandidates(slotOf(release), visits, facts, settings, now, {
    sameDayOnly,
    alreadyOffered: offered,
  });
}

/** Who would be asked next about this slot — for the reception's view and for an offer by hand. */
export async function nextCandidates(
  release: SlotReleaseRow,
  settings: SlotQueueSettings,
  now: number,
  limit = 5,
): Promise<Candidate[]> {
  if (release.status !== "open") return [];
  const window = windowFor(release.startsAt, now, settings, release.service);
  if (window === "C") return [];
  return (await candidatesFor(release, settings, now, window === "B")).slice(0, limit);
}

// ── offers ──────────────────────────────────────────────────────────────────

async function createOffer(
  release: SlotReleaseRow,
  candidate: Candidate,
  channel: SlotOfferChannel,
  waveNo: number,
  expiresAt: number,
  now: number,
  staffReason = "",
): Promise<SlotOfferRow> {
  const row: SlotOfferRow = {
    id: randomUUID(),
    releaseId: release.id,
    visitId: candidate.visit.visitId,
    contactId: candidate.visit.contactId,
    channel,
    waveNo,
    sentAt: now,
    expiresAt,
    status: "sent",
    respondedAt: null,
    rawResponse: "",
    staffReason,
    daysEarlier: candidate.daysEarlier,
    clarifiedAt: null,
  };
  const db = getDb();
  await db.insert(slotOffers).values(row);
  await db
    .update(contactVisits)
    .set({ lastOfferAt: now })
    .where(eq(contactVisits.id, candidate.visit.visitId));
  return row;
}

async function sendSmsOffer(
  release: SlotReleaseRow,
  candidate: Candidate,
  waveNo: number,
  now: number,
  settings: SlotQueueSettings,
): Promise<SlotOfferRow | null> {
  const contact = await contactOf(candidate.visit.contactId);
  if (!contact) return null;
  const expiresAt = offerExpiresAt(release.startsAt, now, settings, release.service);
  const body = offerText({
    doctor: release.doctor,
    slotStartsAt: release.startsAt,
    ownVisitAt: candidate.visit.startsAt,
    expiresAt,
  });
  // The message first: an offer nobody received must not hold the slot.
  if (!(await smsTo(contact, body))) return null;
  return createOffer(release, candidate, "sms", waveNo, expiresAt, now);
}

async function setOffer(
  id: string,
  status: SlotOfferRow["status"],
  now: number,
  rawResponse?: string,
): Promise<void> {
  await getDb()
    .update(slotOffers)
    .set({
      status,
      respondedAt: now,
      ...(rawResponse !== undefined ? { rawResponse: rawResponse.slice(0, 500) } : {}),
    })
    .where(eq(slotOffers.id, id));
}

/**
 * The slot is gone for everybody still holding an offer. Told at once when
 * the clinic chose so; otherwise each learns it when they answer.
 */
async function closeOtherOffers(
  release: SlotReleaseRow,
  exceptOfferId: string | null,
  now: number,
  settings: SlotQueueSettings,
): Promise<void> {
  const db = getDb();
  const open = await db
    .select()
    .from(slotOffers)
    .where(and(eq(slotOffers.releaseId, release.id), eq(slotOffers.status, "sent")));
  for (const offer of open) {
    if (offer.id === exceptOfferId) continue;
    await db
      .update(slotOffers)
      .set({ status: "taken_by_other" })
      .where(and(eq(slotOffers.id, offer.id), eq(slotOffers.status, "sent")));
    if (settings.notifyOthersWhenTaken === "all" && offer.channel === "sms") {
      const contact = await contactOf(offer.contactId);
      const own = await db
        .select({ startsAt: contactVisits.startsAt })
        .from(contactVisits)
        .where(eq(contactVisits.id, offer.visitId))
        .get();
      if (contact && own?.startsAt) await smsTo(contact, takenText(own.startsAt));
    }
  }
}

async function loseRelease(
  release: SlotReleaseRow,
  now: number,
  settings: SlotQueueSettings,
): Promise<void> {
  const db = getDb();
  const offers = await db.select().from(slotOffers).where(eq(slotOffers.releaseId, release.id));
  const closed = await db
    .update(slotReleases)
    .set({
      status: "lost",
      lostReason: offers.length > 0 ? "no_acceptance" : "no_candidates",
      closedAt: now,
    })
    .where(and(eq(slotReleases.id, release.id), eq(slotReleases.status, "open")))
    .returning({ id: slotReleases.id });
  if (closed.length === 0) return;
  // The machine stops: whoever was being asked is no longer asked.
  for (const offer of offers) {
    if (offer.status !== "sent") continue;
    await db
      .update(slotOffers)
      .set({ status: "expired" })
      .where(and(eq(slotOffers.id, offer.id), eq(slotOffers.status, "sent")));
    // A call that was cut short or a message that had no time is not silence.
    if (offer.channel === "sms" && offer.expiresAt <= now) {
      await countNoResponse(offer.visitId, settings);
    }
  }
  await logStep({
    kind: "agent",
    message: t("Kolejka terminów: termin {doctor}, {when} przepadł — {reason}.", {
      doctor: release.doctor,
      when: new Date(release.startsAt).toISOString().slice(0, 16).replace("T", " "),
      reason: offers.length > 0 ? t("nikt nie przyjął oferty") : t("brak kandydatów"),
    }),
    detail: { source: "slot-queue", releaseId: release.id },
  });
}

/** Offers past their time: an SMS expires, a call the machine never reported counts as unanswered. */
async function expireOffers(
  release: SlotReleaseRow,
  now: number,
  settings: SlotQueueSettings,
): Promise<void> {
  const db = getDb();
  const overdue = await db
    .select()
    .from(slotOffers)
    .where(
      and(
        eq(slotOffers.releaseId, release.id),
        eq(slotOffers.status, "sent"),
        lte(slotOffers.expiresAt, now),
      ),
    );
  for (const offer of overdue) {
    // The reception's call list stays until the slot itself is lost.
    if (offer.channel === "staff_call") continue;
    const changed = await db
      .update(slotOffers)
      .set({ status: offer.channel === "sms" ? "expired" : "no_answer" })
      .where(and(eq(slotOffers.id, offer.id), eq(slotOffers.status, "sent")))
      .returning({ id: slotOffers.id });
    if (changed.length > 0) await countNoResponse(offer.visitId, settings);
  }
}

async function advanceRelease(
  release: SlotReleaseRow,
  now: number,
  settings: SlotQueueSettings,
  provider: ScheduleProvider,
): Promise<void> {
  const db = getDb();
  if (!(await provider.slotFree(scheduleSlotOf(release)))) {
    // Booked past the queue — in the booking system or at the desk.
    const closed = await db
      .update(slotReleases)
      .set({ status: "filled", filledVia: "outside", filledAt: now, closedAt: now })
      .where(and(eq(slotReleases.id, release.id), eq(slotReleases.status, "open")))
      .returning({ id: slotReleases.id });
    if (closed.length > 0) await closeOtherOffers(release, null, now, settings);
    return;
  }

  const window = windowFor(release.startsAt, now, settings, release.service);
  if (window === "C") {
    await loseRelease(release, now, settings);
    return;
  }
  await expireOffers(release, now, settings);
  if (release.paused === 1) return;

  const active = await db
    .select()
    .from(slotOffers)
    .where(and(eq(slotOffers.releaseId, release.id), eq(slotOffers.status, "sent")));

  if (window === "A") {
    // One wave at a time: the next goes out when the last one's time is up.
    if (active.some((o) => o.channel === "sms")) return;
    if (!withinHours(now, settings.smsSendHours)) return;
    const candidates = await candidatesFor(release, settings, now, false);
    const wave = candidates.slice(0, settings.waveSize);
    if (wave.length === 0) return;
    const waveNo = release.waveNo + 1;
    let sent = 0;
    for (const candidate of wave) {
      if (await sendSmsOffer(release, candidate, waveNo, now, settings)) sent++;
    }
    if (sent > 0) {
      await db.update(slotReleases).set({ waveNo }).where(eq(slotReleases.id, release.id));
    }
    return;
  }

  // Window B: phone calls, in the reception's hours only.
  if (!withinHours(now, settings.callHours)) return;
  const candidates = await candidatesFor(release, settings, now, true);
  if (candidates.length === 0) return;
  const caller = settings.voicebotEnabled ? await activeVoiceCaller() : null;
  const lostAt = release.startsAt - lostThresholdFor(settings, release.service) * MIN;
  const waveNo = release.waveNo + 1;

  // The reception's list: everybody when there is no machine, otherwise the
  // patients the rules send to a person. A handful at a time.
  const forStaff = caller ? candidates.filter((c) => c.staffReasons.length > 0) : candidates;
  const openTasks = active.filter((o) => o.channel === "staff_call").length;
  const room = Math.max(0, settings.waveSize - openTasks);
  let created = 0;
  for (const candidate of forStaff.slice(0, room)) {
    const reason = candidate.staffReasons.join(",") || "no_voicebot";
    await createOffer(release, candidate, "staff_call", waveNo, lostAt, now, reason);
    created++;
  }

  // The machine: one call at a time, one attempt per patient. Two calls at
  // once could bring two "yes" for one slot.
  if (caller && !active.some((o) => o.channel === "voicebot")) {
    const next = candidates.find((c) => c.staffReasons.length === 0);
    const contact = next ? await contactOf(next.visit.contactId) : null;
    if (next && contact?.phone) {
      const expiresAt = Math.min(now + VOICE_CALL_TIMEOUT_MS, lostAt);
      const offer = await createOffer(release, next, "voicebot", waveNo, expiresAt, now);
      created++;
      try {
        await caller.call({
          offerId: offer.id,
          phone: contact.phone,
          firstName: contact.firstName,
          doctor: release.doctor,
          slotStartsAt: release.startsAt,
          ownVisitAt: next.visit.startsAt,
          location: release.location,
          mustDiscloseAutomation: true,
          mustOfferReception: true,
        });
      } catch (err) {
        await setOffer(offer.id, "no_answer", now, "call_failed");
        await logStep({
          kind: "error",
          contactId: contact.id,
          message: t("Kolejka terminów: połączenie automatu nie doszło do skutku: {err}", {
            err: err instanceof Error ? err.message : String(err),
          }),
          detail: { source: "slot-queue", releaseId: release.id },
        });
      }
    }
  }
  if (created > 0) {
    await db.update(slotReleases).set({ waveNo }).where(eq(slotReleases.id, release.id));
  }
}

// ── acceptance ──────────────────────────────────────────────────────────────

export type AcceptResult =
  /** The visit is moved. */
  | { result: "filled"; release: SlotReleaseRow; ownVisitAt: number }
  /** Accepted; the reception moves the visit in the booking system and confirms. */
  | { result: "pending_move"; release: SlotReleaseRow; ownVisitAt: number }
  /** Somebody was first. */
  | { result: "taken"; ownVisitAt: number | null }
  /** The offer's time is up or the slot is lost. */
  | { result: "expired"; ownVisitAt: number | null }
  | { result: "not_found" };

/**
 * A patient says yes. Whoever turns the release from `open` gets the slot —
 * one conditional UPDATE, so two answers in the same second cannot both win.
 */
export async function acceptOffer(
  offerId: string,
  now = Date.now(),
  rawResponse = "",
): Promise<AcceptResult> {
  const db = getDb();
  const offer = await db.select().from(slotOffers).where(eq(slotOffers.id, offerId)).get();
  if (!offer) return { result: "not_found" };
  const release = await db
    .select()
    .from(slotReleases)
    .where(eq(slotReleases.id, offer.releaseId))
    .get();
  if (!release) return { result: "not_found" };
  const settings = await getSlotQueueSettings();
  const own = await db
    .select()
    .from(contactVisits)
    .where(eq(contactVisits.id, offer.visitId))
    .get();
  const ownVisitAt = own?.startsAt ?? null;
  await resetNoResponse(offer.visitId);

  if (offer.status !== "sent") {
    return { result: offer.status === "taken_by_other" ? "taken" : "expired", ownVisitAt };
  }
  if (release.status !== "open") {
    await setOffer(offer.id, "taken_by_other", now, rawResponse);
    return { result: "taken", ownVisitAt };
  }
  const tooLate =
    (offer.channel === "sms" && offer.expiresAt <= now) ||
    windowFor(release.startsAt, now, settings, release.service) === "C";
  if (tooLate || !own || !isLive(own) || ownVisitAt === null || ownVisitAt <= release.startsAt) {
    await setOffer(offer.id, "expired", now, rawResponse);
    return { result: "expired", ownVisitAt };
  }

  const provider = await activeScheduleProvider();
  const automatic = provider.writes && !settings.requireStaffApproval;
  const claimed = await db
    .update(slotReleases)
    .set({
      status: automatic ? "filled" : "pending_move",
      filledByContactId: offer.contactId,
      filledAt: now,
      filledVia: offer.channel,
      daysEarlier: offer.daysEarlier,
    })
    .where(and(eq(slotReleases.id, release.id), eq(slotReleases.status, "open")))
    .returning({ id: slotReleases.id });
  if (claimed.length === 0) {
    await setOffer(offer.id, "taken_by_other", now, rawResponse);
    return { result: "taken", ownVisitAt };
  }
  await setOffer(offer.id, "accepted", now, rawResponse);
  await closeOtherOffers(release, offer.id, now, settings);

  if (automatic) {
    const moved = await writeMove(release, offer, now, settings, provider);
    if (moved) return { result: "filled", release, ownVisitAt };
    // The schedule refused: nothing is marked as moved, the reception gets
    // the move as a task and the patient is told to wait for a confirmation.
    await db
      .update(slotReleases)
      .set({ status: "pending_move" })
      .where(eq(slotReleases.id, release.id));
  }
  // The consent is used up either way: this visit is not offered another slot.
  await db
    .update(contactVisits)
    .set({ earlierSlotOptIn: 0, sameDayCallOptIn: 0 })
    .where(eq(contactVisits.id, offer.visitId));
  return { result: "pending_move", release, ownVisitAt };
}

/** Writes the move to the schedule and starts the queue for the slot it freed. */
async function writeMove(
  release: SlotReleaseRow,
  offer: SlotOfferRow,
  now: number,
  settings: SlotQueueSettings,
  provider: ScheduleProvider,
): Promise<boolean> {
  const db = getDb();
  const result = await provider.move({
    idempotencyKey: release.id,
    slot: scheduleSlotOf(release),
    visitId: offer.visitId,
    contactId: offer.contactId,
    now,
  });
  if (!result.ok) {
    await logStep({
      kind: "error",
      contactId: offer.contactId,
      message: t(
        "Kolejka terminów: nie udało się zapisać przeniesienia wizyty w grafiku ({err}) — zadanie dla rejestracji.",
        { err: result.error },
      ),
      detail: { source: "slot-queue", releaseId: release.id },
    });
    return false;
  }
  await db
    .update(slotReleases)
    .set({ status: "filled", filledByVisitId: result.newVisitId, closedAt: now })
    .where(eq(slotReleases.id, release.id));
  // The slot the patient left is free now — the same process starts for it.
  const freed = await db
    .select()
    .from(contactVisits)
    .where(eq(contactVisits.id, result.freedVisitId))
    .get();
  if (freed) await insertRelease(freed, "rescheduled_earlier", now, settings);
  return true;
}

/** Tells the patient how their "yes" ended. */
async function replyToAccept(
  contact: ContactRow,
  outcome: AcceptResult,
  offer: SlotOfferRow,
): Promise<void> {
  if (outcome.result === "filled") {
    await smsTo(contact, confirmedText(factsOf(outcome.release, offer, outcome.ownVisitAt)));
  } else if (outcome.result === "pending_move") {
    await smsTo(contact, pendingMoveText(factsOf(outcome.release, offer, outcome.ownVisitAt)));
  } else if (outcome.result === "taken" && outcome.ownVisitAt) {
    await smsTo(contact, takenText(outcome.ownVisitAt));
  } else if (outcome.result === "expired" && outcome.ownVisitAt) {
    await smsTo(contact, expiredText(outcome.ownVisitAt));
  }
}

// ── the reception's side ────────────────────────────────────────────────────

/** The reception moved the visit in the booking system (or approves the move). */
export async function confirmMove(releaseId: string, now = Date.now()): Promise<boolean> {
  const db = getDb();
  const release = await db.select().from(slotReleases).where(eq(slotReleases.id, releaseId)).get();
  if (!release || release.status !== "pending_move") return false;
  const offer = await db
    .select()
    .from(slotOffers)
    .where(and(eq(slotOffers.releaseId, releaseId), eq(slotOffers.status, "accepted")))
    .get();
  if (!offer) return false;
  const settings = await getSlotQueueSettings();
  const provider = await activeScheduleProvider();
  const own = await db
    .select()
    .from(contactVisits)
    .where(eq(contactVisits.id, offer.visitId))
    .get();
  const ownVisitAt = own?.startsAt ?? release.startsAt;

  if (provider.writes) {
    if (!(await writeMove(release, offer, now, settings, provider))) return false;
  } else {
    // The booking system holds the truth and the next synchronisation brings
    // it. The old visit is marked as already announced, so its disappearance
    // there does not start the "your visit was cancelled" automation.
    await db
      .update(contactVisits)
      .set({ stateEventSent: "cancelled", earlierSlotOptIn: 0, sameDayCallOptIn: 0 })
      .where(eq(contactVisits.id, offer.visitId));
    await db
      .update(slotReleases)
      .set({ status: "filled", closedAt: now })
      .where(eq(slotReleases.id, releaseId));
  }
  const contact = await contactOf(offer.contactId);
  if (contact) await smsTo(contact, confirmedText(factsOf(release, offer, ownVisitAt)));
  return true;
}

/** The move could not be made: the patient keeps the old visit, the slot is offered on. */
export async function failMove(releaseId: string, now = Date.now()): Promise<boolean> {
  const db = getDb();
  const reopened = await db
    .update(slotReleases)
    .set({
      status: "open",
      filledByContactId: null,
      filledByVisitId: null,
      filledAt: null,
      filledVia: "",
      daysEarlier: null,
    })
    .where(and(eq(slotReleases.id, releaseId), eq(slotReleases.status, "pending_move")))
    .returning({ id: slotReleases.id });
  if (reopened.length === 0) return false;
  const offer = await db
    .select()
    .from(slotOffers)
    .where(and(eq(slotOffers.releaseId, releaseId), eq(slotOffers.status, "accepted")))
    .get();
  if (offer) {
    await setOffer(offer.id, "expired", now, "move_failed");
    const contact = await contactOf(offer.contactId);
    const own = await db
      .select({ startsAt: contactVisits.startsAt })
      .from(contactVisits)
      .where(eq(contactVisits.id, offer.visitId))
      .get();
    if (contact && own?.startsAt) await smsTo(contact, moveFailedText(own.startsAt));
  }
  return true;
}

/** How a call from the reception's list ended. No SMS follows an unanswered call. */
export async function recordCallOutcome(
  offerId: string,
  outcome: "accepted" | "declined" | "no_answer",
  now = Date.now(),
): Promise<AcceptResult | { result: "recorded" }> {
  const db = getDb();
  const offer = await db.select().from(slotOffers).where(eq(slotOffers.id, offerId)).get();
  if (!offer || offer.channel !== "staff_call") return { result: "not_found" };
  if (outcome === "accepted") {
    const result = await acceptOffer(offerId, now, "call");
    const contact = await contactOf(offer.contactId);
    // The patient heard the answer on the phone; the SMS is the confirmation
    // in writing (hour, place) — only when the slot is really theirs.
    if (contact && (result.result === "filled" || result.result === "pending_move")) {
      await replyToAccept(contact, result, offer);
    }
    return result;
  }
  if (offer.status !== "sent") return { result: "recorded" };
  await setOffer(offer.id, outcome, now, "call");
  if (outcome === "declined") await resetNoResponse(offer.visitId);
  else await countNoResponse(offer.visitId, await getSlotQueueSettings());
  return { result: "recorded" };
}

/** What the voice machine reports about one call. */
export async function reportVoiceOutcome(
  offerId: string,
  outcome: VoiceOutcome,
  now = Date.now(),
): Promise<AcceptResult | { result: "recorded" }> {
  const db = getDb();
  const offer = await db.select().from(slotOffers).where(eq(slotOffers.id, offerId)).get();
  if (!offer || offer.channel !== "voicebot") return { result: "not_found" };
  if (outcome === "accepted") {
    const result = await acceptOffer(offerId, now, "voice");
    const contact = await contactOf(offer.contactId);
    if (contact && (result.result === "filled" || result.result === "pending_move")) {
      await replyToAccept(contact, result, offer);
    }
    return result;
  }
  if (offer.status !== "sent") return { result: "recorded" };
  const settings = await getSlotQueueSettings();
  if (outcome === "declined") {
    await setOffer(offer.id, "declined", now, "voice");
    await resetNoResponse(offer.visitId);
  } else if (outcome === "transfer") {
    // The patient asked for a person: the same offer, now the reception's call.
    const release = await db
      .select()
      .from(slotReleases)
      .where(eq(slotReleases.id, offer.releaseId))
      .get();
    await db
      .update(slotOffers)
      .set({
        channel: "staff_call",
        staffReason: "asked_for_reception",
        expiresAt: release
          ? release.startsAt - lostThresholdFor(settings, release.service) * MIN
          : offer.expiresAt,
        rawResponse: "transfer",
      })
      .where(eq(slotOffers.id, offer.id));
    await resetNoResponse(offer.visitId);
  } else {
    // Not answered, or hung up — remembered, so next time a person calls.
    await setOffer(offer.id, "no_answer", now, outcome === "hung_up" ? "hung_up" : "no_answer");
    if (outcome === "no_answer") await countNoResponse(offer.visitId, settings);
  }
  return { result: "recorded" };
}

/** Stops or restarts the automation for one slot; offers already out stay valid. */
export async function pauseRelease(releaseId: string, paused: boolean): Promise<boolean> {
  const rows = await getDb()
    .update(slotReleases)
    .set({ paused: paused ? 1 : 0 })
    .where(eq(slotReleases.id, releaseId))
    .returning({ id: slotReleases.id });
  return rows.length > 0;
}

/** The reception took the slot by hand — booked somebody past the queue. */
export async function takeReleaseManually(releaseId: string, now = Date.now()): Promise<boolean> {
  const db = getDb();
  const release = await db.select().from(slotReleases).where(eq(slotReleases.id, releaseId)).get();
  if (!release) return false;
  const closed = await db
    .update(slotReleases)
    .set({ status: "filled", filledVia: "manual", filledAt: now, closedAt: now })
    .where(and(eq(slotReleases.id, releaseId), eq(slotReleases.status, "open")))
    .returning({ id: slotReleases.id });
  if (closed.length === 0) return false;
  await closeOtherOffers(release, null, now, await getSlotQueueSettings());
  return true;
}

export type ManualOfferResult = "sent" | "no_consent" | "not_open" | "not_sent";

/**
 * An offer the reception sends by hand, out of turn. The order may be skipped,
 * the consent may not: a visit without it is never written to.
 */
export async function sendManualOffer(
  releaseId: string,
  visitId: string,
  now = Date.now(),
): Promise<ManualOfferResult> {
  const db = getDb();
  const release = await db.select().from(slotReleases).where(eq(slotReleases.id, releaseId)).get();
  if (!release || release.status !== "open") return "not_open";
  const visit = await db.select().from(contactVisits).where(eq(contactVisits.id, visitId)).get();
  if (!visit || visit.earlierSlotOptIn !== 1 || !isLive(visit) || visit.startsAt === null) {
    return "no_consent";
  }
  if (visit.startsAt <= release.startsAt) return "not_open";
  const settings = await getSlotQueueSettings();
  if (windowFor(release.startsAt, now, settings, release.service) === "C") return "not_open";
  const candidate: Candidate = {
    visit: {
      visitId: visit.id,
      contactId: visit.contactId,
      doctor: visit.doctor,
      service: serviceOf(visit),
      title: visit.title,
      location: visit.location,
      startsAt: visit.startsAt,
      durationMin: visit.durationMin,
      priceGrosze: visit.priceGrosze,
      earlierSlotOptIn: true,
      sameDayCallOptIn: visit.sameDayCallOptIn === 1,
      optInAt: visit.optInAt,
      lastOfferAt: visit.lastOfferAt,
    },
    score: 0,
    daysEarlier: Math.max(0, Math.round((visit.startsAt - release.startsAt) / DAY)),
    staffReasons: [],
  };
  const offer = await sendSmsOffer(release, candidate, release.waveNo, now, settings);
  return offer ? "sent" : "not_sent";
}

// ── the patient's SMS ───────────────────────────────────────────────────────

/**
 * A patient's SMS, looked at before anybody else sees it: an answer to an
 * offer, to the consent question, or "STOP OFERTY". Returns true when the
 * queue dealt with it — then no automation and no agent answers it again.
 */
export async function handleQueueSms(
  contactId: string,
  body: string,
  now = Date.now(),
): Promise<boolean> {
  const settings = await getSlotQueueSettings();
  if (!settings.enabled) return false;
  const db = getDb();
  const contact = await contactOf(contactId);
  if (!contact) return false;
  const reply = parseOfferReply(body);

  const offers = await db
    .select()
    .from(slotOffers)
    .where(and(eq(slotOffers.contactId, contactId), eq(slotOffers.channel, "sms")))
    .orderBy(desc(slotOffers.sentAt));
  const active = offers.filter((o) => o.status === "sent" && o.expiresAt > now);

  if (reply === "withdraw") {
    await withdrawConsents(contactId);
    for (const offer of active) await setOffer(offer.id, "declined", now, body);
    await smsTo(contact, withdrawnText());
    return true;
  }

  if (active.length > 0) {
    // With two offers open, the answer goes to the newer one.
    const offer = active[0];
    const own = await db
      .select({ startsAt: contactVisits.startsAt })
      .from(contactVisits)
      .where(eq(contactVisits.id, offer.visitId))
      .get();
    const ownVisitAt = own?.startsAt ?? now;
    if (reply === "accept") {
      await replyToAccept(contact, await acceptOffer(offer.id, now, body), offer);
      return true;
    }
    await resetNoResponse(offer.visitId);
    if (reply === "decline") {
      await setOffer(offer.id, "declined", now, body);
      await smsTo(contact, declinedText(ownVisitAt));
      return true;
    }
    // A question is the agent's or the reception's to answer; the offer stays.
    if (reply === "question") return false;
    if (offer.clarifiedAt === null) {
      const release = await db
        .select()
        .from(slotReleases)
        .where(eq(slotReleases.id, offer.releaseId))
        .get();
      if (release) {
        await db.update(slotOffers).set({ clarifiedAt: now }).where(eq(slotOffers.id, offer.id));
        await smsTo(contact, clarifyText(factsOf(release, offer, ownVisitAt)));
        return true;
      }
    }
    return false;
  }

  const dialog = await db
    .select()
    .from(contactVisits)
    .where(
      and(
        eq(contactVisits.contactId, contactId),
        inArray(contactVisits.consentDialog, ["earlier", "same_day"]),
        gt(contactVisits.startsAt, now),
      ),
    )
    .orderBy(desc(contactVisits.consentAskedAt))
    .get();

  // A "yes" to an offer that is no longer there deserves an answer — unless
  // the consent question was asked after it, then the "yes" is about that.
  const stale = offers.find(
    (o) =>
      o.respondedAt === null &&
      (o.status === "taken_by_other" || o.status === "expired") &&
      now - o.sentAt <= DAY &&
      o.sentAt > (dialog?.consentAskedAt ?? 0),
  );
  if (stale && reply === "accept") {
    await replyToAccept(contact, await acceptOffer(stale.id, now, body), stale);
    await db
      .update(slotOffers)
      .set({ respondedAt: now, rawResponse: body.slice(0, 500) })
      .where(eq(slotOffers.id, stale.id));
    return true;
  }

  if (dialog && isLive(dialog)) {
    const answer = parseConsentReply(body);
    if (answer === "other") return false;
    if (dialog.consentDialog === "earlier") {
      if (answer === "yes") {
        await db
          .update(contactVisits)
          .set({
            earlierSlotOptIn: 1,
            optInSource: "sms_followup",
            optInAt: now,
            consentDialog: "same_day",
            consentAskedAt: now,
          })
          .where(eq(contactVisits.id, dialog.id));
        await smsTo(contact, sameDayQuestionText());
      } else {
        await db
          .update(contactVisits)
          .set({ optInSource: "sms_followup", consentDialog: "done" })
          .where(eq(contactVisits.id, dialog.id));
        await smsTo(contact, consentRefusedText());
      }
      return true;
    }
    await db
      .update(contactVisits)
      .set({ sameDayCallOptIn: answer === "yes" ? 1 : 0, consentDialog: "done" })
      .where(eq(contactVisits.id, dialog.id));
    await smsTo(contact, consentSavedText());
    return true;
  }
  return false;
}

/**
 * Patients whose visit came from a foreign channel (a booking portal, an
 * import) were never shown the checkbox — they are asked by SMS, once per
 * visit, with the confirmation of the visit.
 */
async function askForConsent(now: number, settings: SlotQueueSettings): Promise<number> {
  if (!settings.askConsentBySms || !withinHours(now, settings.smsSendHours)) return 0;
  const db = getDb();
  const visits = await db
    .select()
    .from(contactVisits)
    .where(
      and(
        eq(contactVisits.earlierSlotOptIn, 0),
        eq(contactVisits.optInSource, ""),
        eq(contactVisits.consentDialog, ""),
        gt(contactVisits.startsAt, now + CONSENT_ASK_MIN_LEAD_MS),
        gt(contactVisits.createdAt, (settings.enabledAt ?? now) - 1),
        ne(contactVisits.systemStatus, "cancelled"),
        ne(contactVisits.systemStatus, "completed"),
      ),
    )
    .orderBy(asc(contactVisits.createdAt))
    .limit(CONSENT_ASK_BATCH);

  let asked = 0;
  const seen = new Set<string>();
  for (const visit of visits) {
    if (seen.has(visit.contactId) || visit.startsAt === null) continue;
    seen.add(visit.contactId);
    // One conversation at a time: no second question, and none on top of an
    // offer the patient has yet to answer or has just taken.
    const waiting = await db
      .select({ id: contactVisits.id })
      .from(contactVisits)
      .where(
        and(
          eq(contactVisits.contactId, visit.contactId),
          inArray(contactVisits.consentDialog, ["earlier", "same_day"]),
        ),
      )
      .get();
    if (waiting) continue;
    const recent = await db
      .select({ id: slotOffers.id })
      .from(slotOffers)
      .where(
        and(
          eq(slotOffers.contactId, visit.contactId),
          inArray(slotOffers.status, ["sent", "accepted"]),
          gt(slotOffers.sentAt, now - 2 * DAY),
        ),
      )
      .get();
    if (recent) {
      // Just moved to an earlier slot: the question would read as a mistake.
      await db
        .update(contactVisits)
        .set({ consentDialog: "done" })
        .where(eq(contactVisits.id, visit.id));
      continue;
    }
    const contact = await contactOf(visit.contactId);
    if (!contact) continue;
    const title = visit.title.replace(/ — [^—]*$/, "");
    if (!(await smsTo(contact, consentQuestionText(title, visit.startsAt)))) continue;
    await db
      .update(contactVisits)
      .set({ consentDialog: "earlier", consentAskedAt: now })
      .where(eq(contactVisits.id, visit.id));
    asked++;
  }
  return asked;
}

// ── the clock ───────────────────────────────────────────────────────────────

export interface SlotQueueRun {
  enabled: boolean;
  released: number;
  open: number;
  consentQuestions: number;
}

/** One pass of the queue. Safe to call as often as the engine ticks. */
export async function runSlotQueue(now = Date.now()): Promise<SlotQueueRun> {
  const settings = await getSlotQueueSettings();
  if (!settings.enabled) return { enabled: false, released: 0, open: 0, consentQuestions: 0 };
  const db = getDb();
  await expireConsents(now);
  const released = await recordReleases(now, settings);
  await markBaseline(settings);

  const provider = await activeScheduleProvider();
  const open = await db
    .select()
    .from(slotReleases)
    .where(eq(slotReleases.status, "open"))
    .orderBy(asc(slotReleases.startsAt));
  for (const release of open) {
    try {
      await advanceRelease(release, now, settings, provider);
    } catch (err) {
      await logStep({
        kind: "error",
        message: t("Kolejka terminów: błąd przy terminie {id}: {err}", {
          id: release.id,
          err: err instanceof Error ? err.message : String(err),
        }),
        detail: { source: "slot-queue", releaseId: release.id },
      });
    }
  }
  const consentQuestions = await askForConsent(now, settings);
  return { enabled: true, released, open: open.length, consentQuestions };
}

const RUN_EVERY_MS = 15 * 1000;
const STATE_KEY = Symbol.for("prm.slot-queue.state");

/** The engine's hook: a pass every 15 seconds, never throwing into the tick. */
export async function maybeRunSlotQueue(now = Date.now()): Promise<void> {
  const g = globalThis as unknown as Record<symbol, { lastRunAt: number } | undefined>;
  const state = (g[STATE_KEY] ??= { lastRunAt: 0 });
  if (now - state.lastRunAt < RUN_EVERY_MS) return;
  state.lastRunAt = now;
  try {
    await runSlotQueue(now);
  } catch (err) {
    console.error(t("[PRM Engine] kolejka terminów nie powiodła się"), err);
  }
}

/** How many of the patient's slots were lost to a late cancellation — an input for the no-show risk. */
export async function lateCancellations(contactId: string): Promise<number> {
  const rows = await getDb()
    .select({ id: slotReleases.id })
    .from(slotReleases)
    .where(and(eq(slotReleases.contactId, contactId), eq(slotReleases.lostReason, "late_cancel")));
  return rows.length;
}
