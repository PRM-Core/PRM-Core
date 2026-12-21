import { randomUUID } from "node:crypto";
import { and, desc, eq, gt, inArray, isNotNull, like, lt } from "drizzle-orm";
import { getDb } from "../db/client.server";
import {
  contactNotes,
  contactVisits,
  contacts,
  emailEvents,
  emailSends,
  engineLog,
} from "../db/schema";
import { processLead } from "../leads/lead-intake.server";
import { processBooking } from "../visits/booking-intake.server";
import { announceVisitState, applyVisits } from "../booking-system/visits-import.server";
import { NO_SHOW_GRACE_MS } from "../booking-system/status";
import { recordEmailClick, recordEmailOpen } from "../email/tracking-events.server";
import { recordInboundMessage } from "../inbox/inbox.server";
import { addNote } from "../notes/notes.server";
import { emitEvent } from "../engine/events.server";
import { demoOutbox, ensureDemoOutbox } from "./outbox.server";
import { answerQueueMessages } from "./slot-queue.server";
import { answerDoctorCases, askDoctorSometimes } from "./cases.server";
import { answerConfirmations } from "./confirm.server";
import { nextPersonNumber, noShowChance, templateId, warsawAt } from "./seed.server";
import {
  BOOKED_BY_PHONE,
  BOOKED_ONLINE,
  DEMO_BOOKING_SYSTEM_NAME,
  DEMO_DOCTORS,
  DEMO_DOCTOR_SYSTEM_IDS,
  DEMO_SITES,
  LEAD_SOURCES,
  NPS_COMMENTS,
  PATIENT_REPLIES,
  SERVICE,
  STARTED_ONLINE,
  hashUnit,
  pickOne,
  pickService,
  serviceByTitle,
  syntheticPerson,
} from "./synthetic";
import {
  ABANDONED_TAG,
  BOOK_URL,
  NEW_PATIENT_TAG,
  NPS_FIELD,
  TPL,
  VACCINATION_TAG,
  VACCINATION_VARIANTS,
} from "./scenarios";
import { warsawDay } from "../visits/warsaw-time";
import { t } from "@/lib/i18n";
import { demoText } from "./language";

/**
 * The demo simulator — one step of a clinic's day, run on the engine clock.
 *
 * **Everything goes through the product's own entrances**, never around them:
 * a lead through the lead webhook's intake (`processLead`), a booking through
 * the booking webhook's (`processBooking`), a visit's outcome the way a booking
 * system reports it (`announceVisitState`), opens and clicks through the
 * tracking routes' recorder, a reply through the inbox. The engine, the
 * automations and PRM_Agent then react exactly as they would in a clinic —
 * the simulator never writes an automation's result itself.
 *
 * Outcomes are decided by a hash of the visit's or the send's id, not a coin
 * flipped each step: a visit is a no-show or not once and for all, so a step
 * missed or repeated changes nothing.
 */

const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;

export interface SimulatorStep {
  leads: number;
  bookings: number;
  phoneBookings: number;
  synced: number;
  abandoned: number;
  completed: number;
  noShows: number;
  cancelled: number;
  opens: number;
  clicks: number;
  replies: number;
  surveys: number;
  vaccinationInvites: number;
  vaccinationBookings: number;
  /** Answers to the earlier-slot queue: to an offer, to the consent question. */
  offerReplies: number;
  consentReplies: number;
  /** Doctors' answers in cases (1/2/3, OK, their own words). */
  doctorReplies: number;
  /** Patients' answers to the visit confirmation (1/2/3, their own words). */
  confirmReplies: number;
}

const empty = (): SimulatorStep => ({
  leads: 0,
  bookings: 0,
  phoneBookings: 0,
  synced: 0,
  abandoned: 0,
  completed: 0,
  noShows: 0,
  cancelled: 0,
  opens: 0,
  clicks: 0,
  replies: 0,
  surveys: 0,
  vaccinationInvites: 0,
  vaccinationBookings: 0,
  offerReplies: 0,
  consentReplies: 0,
  doctorReplies: 0,
  confirmReplies: 0,
});

/**
 * Per-step chances. At the default 30 s step something a visitor can see —
 * a lead, a booking, a reply, a campaign invite — happens about every
 * minute, and the engine's answers (messages in the demo outbox) follow.
 */
export const RATES = {
  lead: 0.18,
  booking: 0.14,
  phone: 0.07,
  sync: 0.07,
  abandoned: 0.04,
  cancel: 0.04,
  reply: 0.1,
  vaccinationInvite: 0.08,
};

/** Of those who got the NPS e-mail, how many answer — and of the A/B e-mails, how many book. */
export const SURVEY_ANSWER_RATE = 0.45;
export const VACCINATION_BOOKING_RATE: Record<string, number> = {
  [VACCINATION_VARIANTS.a]: 0.14,
  [VACCINATION_VARIANTS.b]: 0.32,
};

/** A new lead, as an ad form or the website's form would post it to the lead webhook. */
async function newLead(r: () => number): Promise<boolean> {
  const p = syntheticPerson(r, await nextPersonNumber(), false);
  const src = pickOne(r, LEAD_SOURCES);
  const reply = await processLead({
    first_name: p.firstName,
    last_name: p.lastName,
    email: p.email,
    phone: p.phone,
    source: src.source,
    medium: src.medium,
    campaign: src.campaign,
    activity: src.activity,
    status: "Lead",
    tags: src.source === "Facebook Ads" ? "meta-lead" : "",
    consentEmail: true,
    consentSms: r() > 0.1,
  });
  return reply.status === 200;
}

/** Somebody starts booking online and leaves halfway — the AI Agent's automation picks it up. */
async function abandonedBooking(r: () => number): Promise<boolean> {
  const p = syntheticPerson(r, await nextPersonNumber(), false);
  const svc = pickService(r);
  const reply = await processLead({
    first_name: p.firstName,
    last_name: p.lastName,
    email: p.email,
    phone: p.phone,
    source: STARTED_ONLINE,
    medium: "www",
    campaign: "",
    activity: demoText("Rezerwacja online — niedokończona", "Online booking — not finished"),
    details: svc.title,
    status: "Lead",
    tags: ABANDONED_TAG,
    consentEmail: true,
    consentSms: r() > 0.2,
  });
  return reply.status === 200;
}

/**
 * A booking, as the booking system would post it: online or taken by phone
 * at the front desk, for a returning patient now and then, otherwise for
 * somebody new. A third of them start within the next two and a half hours,
 * so a visitor sees visits end, too.
 */
async function newBooking(
  r: () => number,
  now: number,
  channel: "online" | "phone",
): Promise<boolean> {
  const db = getDb();
  let who: { firstName: string; lastName: string; email: string; phone: string; pesel: string };
  let isNew = false;
  if (r() < 0.35) {
    const pool = await db.select().from(contacts).orderBy(desc(contacts.createdAt)).limit(80);
    const known = pool.filter((c) => c.email || c.phone);
    if (known.length === 0) return false;
    const c = pickOne(r, known);
    who = {
      firstName: c.firstName,
      lastName: c.lastName,
      email: c.email,
      phone: c.phone,
      pesel: "",
    };
  } else {
    who = syntheticPerson(r, await nextPersonNumber());
    isNew = true;
  }
  const svc = pickService(r);
  let startsAt: number;
  if (r() < 0.35) {
    startsAt = Math.ceil((now + (40 + r() * 110) * MIN) / (10 * MIN)) * 10 * MIN;
  } else {
    startsAt = warsawAt(
      now,
      1 + Math.floor(r() * 14),
      8 + Math.floor(r() * 10),
      pickOne(r, [0, 20, 40]),
    );
  }
  const iso = new Date(startsAt).toISOString();
  const tags = [svc.specialization.toLowerCase()];
  if (isNew) tags.push(NEW_PATIENT_TAG);
  const result = await processBooking({
    imie: who.firstName,
    nazwisko: who.lastName,
    telefon: who.phone,
    // A phone booking often comes without an e-mail address.
    email: channel === "phone" && isNew && r() < 0.5 ? "" : who.email,
    pesel: who.pesel,
    usluga: svc.title,
    lekarz: DEMO_DOCTORS[pickOne(r, svc.doctors)],
    specjalizacja: svc.specialization,
    placowka: pickOne(r, DEMO_SITES),
    visitAt: iso,
    cena: svc.price,
    idx_terminu: 100_000 + Math.floor(r() * 899_999_999),
    tagi: tags,
    zgoda_email: true,
    zgoda_sms: r() > 0.15,
    zgoda_profilowanie: true,
    zgoda_regulamin: true,
    zgoda_marketingowa: r() > 0.3,
    // The two earlier-slot answers — asked by the booking form, or read out
    // on the phone. Fixed by the visit, not drawn: the draws above stay as
    // they were.
    zgoda_wczesniejszy_termin: hashUnit(`earlier:${who.phone}:${iso}`) < 0.6,
    zgoda_telefon_w_dniu_wizyty: hashUnit(`same-day:${who.phone}:${iso}`) < 0.5,
    zrodlo_zgody_termin: channel === "phone" ? "phone" : "online",
    source: channel === "phone" ? BOOKED_BY_PHONE : BOOKED_ONLINE,
  });
  return result.ok;
}

/** The demo's booking system, as the import sees it — named generically, never a vendor. */
const DEMO_SYSTEM = { id: "demo", name: DEMO_BOOKING_SYSTEM_NAME, historyIsComplete: false };

/**
 * A visit booked at the front desk reaches PRM Core the way a booking
 * system's sync brings it: by the system's IDs of the patient, doctor and
 * service, through the same import a clinic's sync uses (`applyVisits`),
 * which names the doctor and the service from the doctors table.
 */
async function syncedVisit(r: () => number, now: number): Promise<boolean> {
  const db = getDb();
  const pool = await db
    .select({ id: contacts.id, patientId: contacts.externalPatientId })
    .from(contacts)
    .where(and(eq(contacts.status, "patient"), isNotNull(contacts.externalPatientId)))
    .limit(300);
  if (pool.length === 0) return false;
  const who = pickOne(r, pool);
  const svc = pickService(r);
  const doctorIndex = pickOne(r, svc.doctors);
  const startsAt = warsawAt(
    now,
    1 + Math.floor(r() * 10),
    8 + Math.floor(r() * 10),
    pickOne(r, [0, 20, 40]),
  );
  const local = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Warsaw",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(startsAt));
  const result = await applyVisits(
    DEMO_SYSTEM,
    who.id,
    [
      {
        id: 50_000_000 + Math.floor(r() * 49_999_999),
        patientId: who.patientId ?? 0,
        doctorId: DEMO_DOCTOR_SYSTEM_IDS[doctorIndex],
        serviceId: svc.systemId,
        date: warsawDay(startsAt),
        time: local,
        state: "booked",
        price: svc.price,
      },
    ],
    now,
  );
  return result.ok && result.added > 0;
}

/**
 * Visits whose time has come: completed, or — once the two hours of grace
 * have passed — a no-show, with the same chance the seed used, so the model
 * keeps learning the same pattern.
 */
async function resolveVisits(now: number, out: SimulatorStep): Promise<void> {
  const db = getDb();
  const due = await db
    .select()
    .from(contactVisits)
    .where(
      and(
        eq(contactVisits.stateEventSent, ""),
        eq(contactVisits.systemStatus, ""),
        isNotNull(contactVisits.startsAt),
        lt(contactVisits.startsAt, now - 15 * MIN),
      ),
    )
    .orderBy(contactVisits.startsAt)
    .limit(25);
  // Visits written by the seed or the booking system carry "booked"; a webhook booking carries "".
  const dueBooked = await db
    .select()
    .from(contactVisits)
    .where(
      and(
        eq(contactVisits.stateEventSent, ""),
        eq(contactVisits.systemStatus, "booked"),
        isNotNull(contactVisits.startsAt),
        lt(contactVisits.startsAt, now - 15 * MIN),
      ),
    )
    .orderBy(contactVisits.startsAt)
    .limit(25);
  for (const v of [...due, ...dueBooked]) {
    const c = await db.select().from(contacts).where(eq(contacts.id, v.contactId)).get();
    if (!c) continue;
    const earlier = await db
      .select({ s: contactVisits.stateEventSent })
      .from(contactVisits)
      .where(
        and(eq(contactVisits.contactId, v.contactId), lt(contactVisits.startsAt, v.startsAt!)),
      );
    const hour = Number(
      new Intl.DateTimeFormat("en-GB", {
        timeZone: "Europe/Warsaw",
        hour: "numeric",
        hour12: false,
      })
        .format(new Date(v.startsAt!))
        .replace(/\D/g, ""),
    );
    const chance = noShowChance({
      leadDays: Math.max(0, (v.startsAt! - v.createdAt) / DAY),
      priorNoShows: earlier.filter((e) => e.s === "no_show").length,
      consentSms: c.consentSms === 1,
      hour,
      recent: true,
    });
    if (hashUnit(v.id) < chance) {
      if (now <= v.startsAt! + NO_SHOW_GRACE_MS) continue;
      // Still "booked" two hours after the start: that is what a no-show is.
      if (v.systemStatus !== "booked")
        await db
          .update(contactVisits)
          .set({ systemStatus: "booked" })
          .where(eq(contactVisits.id, v.id));
      out.noShows += await announceVisitState(v.id, v.contactId, "no_show", v.title, 0);
    } else {
      await db
        .update(contactVisits)
        .set({ systemStatus: "completed" })
        .where(eq(contactVisits.id, v.id));
      out.completed += await announceVisitState(v.id, v.contactId, "completed", v.title, 0);
    }
  }
}

/** Now and then a patient cancels an upcoming visit. */
async function cancelOne(r: () => number, now: number): Promise<boolean> {
  const db = getDb();
  const upcoming = await db
    .select()
    .from(contactVisits)
    .where(and(eq(contactVisits.stateEventSent, ""), gt(contactVisits.startsAt, now + 60 * MIN)))
    .orderBy(contactVisits.startsAt)
    .limit(40);
  const open = upcoming.filter((v) => v.systemStatus !== "cancelled");
  if (open.length === 0) return false;
  const v = pickOne(r, open);
  await db
    .update(contactVisits)
    .set({ systemStatus: "cancelled" })
    .where(eq(contactVisits.id, v.id));
  return (await announceVisitState(v.id, v.contactId, "cancelled", v.title, 0)) > 0;
}

/**
 * Patients open and click what the engine really sent them, a few minutes
 * later. Whether a given message is opened is fixed by its token.
 */
async function engage(now: number, out: SimulatorStep): Promise<void> {
  const db = getDb();
  const recent = await db
    .select()
    .from(emailSends)
    .where(gt(emailSends.sentAt, now - DAY))
    .orderBy(desc(emailSends.sentAt))
    .limit(200);
  if (recent.length === 0) return;
  const tokens = recent.map((s) => s.token);
  const seen = await db
    .select({ token: emailEvents.token, kind: emailEvents.kind })
    .from(emailEvents)
    .where(inArray(emailEvents.token, tokens));
  const has = (token: string, kind: string) =>
    seen.some((e) => e.token === token && e.kind === kind);
  for (const s of recent) {
    if (hashUnit(`${s.token}:open`) >= 0.5) continue;
    const openAt = s.sentAt + (1 + hashUnit(`${s.token}:delay`) * 8) * MIN;
    if (now < openAt) continue;
    if (!has(s.token, "open") && (await recordEmailOpen(s.token, now))) out.opens++;
    if (hashUnit(`${s.token}:click`) >= 0.45 || has(s.token, "click")) continue;
    if (now < openAt + 2 * MIN) continue;
    await recordEmailClick(s.token, BOOK_URL, undefined, now);
    out.clicks++;
  }
}

/** A patient writes back — preferably somebody the demo just "sent" something to. */
async function reply(r: () => number, now: number): Promise<boolean> {
  const db = getDb();
  await ensureDemoOutbox();
  const lately = await db
    .select({ to: demoOutbox.to, channel: demoOutbox.channel })
    .from(demoOutbox)
    .where(gt(demoOutbox.createdAt, now - 3 * 60 * MIN))
    .orderBy(desc(demoOutbox.createdAt))
    .limit(30);
  const msg = pickOne(r, PATIENT_REPLIES);
  let contactId: string | null = null;
  const addressed = lately.filter((m) => m.channel === msg.channel);
  if (addressed.length > 0) {
    const to = pickOne(r, addressed).to;
    const c = await db
      .select({ id: contacts.id })
      .from(contacts)
      .where(msg.channel === "sms" ? eq(contacts.phone, to) : eq(contacts.email, to))
      .get();
    contactId = c?.id ?? null;
  }
  if (!contactId) {
    const pool = await db
      .select({ id: contacts.id, email: contacts.email, phone: contacts.phone })
      .from(contacts)
      .where(eq(contacts.status, "patient"))
      .limit(200);
    const reachable = pool.filter((c) => (msg.channel === "sms" ? c.phone : c.email));
    if (reachable.length === 0) return false;
    contactId = pickOne(r, reachable).id;
  }
  await recordInboundMessage({
    contactId,
    channel: msg.channel,
    subject: msg.subject,
    body: msg.body,
    source: msg.channel,
    externalId: `demo-sim-${randomUUID()}`,
    occurredAt: now,
  });
  return true;
}

/**
 * Patients answer the NPS e-mail the engine sent them, a few minutes later —
 * the score into the survey's contact field, the answers as a note, a
 * `survey.submitted` event for the automations, and the inbox, as the
 * survey collector records them. Who answers, and how, is fixed by the
 * message's token.
 */
async function answerSurveys(now: number, out: SimulatorStep): Promise<void> {
  const db = getDb();
  const sent = await db
    .select()
    .from(emailSends)
    .where(
      and(
        eq(emailSends.contentItemId, templateId(TPL.npsSurvey)),
        gt(emailSends.sentAt, now - 6 * 60 * MIN),
      ),
    )
    .limit(50);
  for (const s of sent) {
    if (hashUnit(`${s.token}:nps`) >= SURVEY_ANSWER_RATE) continue;
    const at = s.sentAt + (3 + hashUnit(`${s.token}:nps-delay`) * 20) * MIN;
    if (now < at) continue;
    const c = await db.select().from(contacts).where(eq(contacts.email, s.toEmail)).get();
    if (!c) continue;
    const already = await db
      .select({ id: contactNotes.id })
      .from(contactNotes)
      .where(
        and(
          eq(contactNotes.contactId, c.id),
          eq(contactNotes.source, "survey"),
          gt(contactNotes.createdAt, s.sentAt),
        ),
      )
      .get();
    if (already) continue;
    const x = hashUnit(`${s.token}:score`);
    const score =
      x < 0.2 ? Math.floor(x * 35) : x < 0.45 ? 7 + Math.round(x) : 9 + Math.round(x - 0.45);
    const kind = score <= 6 ? "detractor" : score <= 8 ? "passive" : "promoter";
    const list = NPS_COMMENTS[kind];
    const comment = list[Math.floor(hashUnit(`${s.token}:comment`) * list.length) % list.length];
    await db
      .update(contacts)
      .set({ customFields: { ...(c.customFields ?? {}), [NPS_FIELD]: String(score) } })
      .where(eq(contacts.id, c.id));
    const body = `• ${t("Jak bardzo polecił(a)byś nas znajomym? (0–10)")}\n  ${score}\n• ${t("Co możemy poprawić?")}\n  ${comment}`;
    await addNote({
      contactId: c.id,
      text: t("Odpowiedzi z ankiety (pop-up):\n{body}", { body }),
      source: "survey",
    });
    await emitEvent({
      type: "survey.submitted",
      contactId: c.id,
      payload: { answers: "2", first: String(score) },
    });
    await recordInboundMessage({
      contactId: c.id,
      channel: "survey",
      subject: t("Ankieta"),
      body,
      source: "survey",
      externalId: `demo-nps-${s.token}`,
      occurredAt: now,
    });
    out.surveys++;
  }
}

/**
 * The autumn vaccination campaign takes in another patient: the front desk
 * tags them, and the tag starts the automation that splits them A/B.
 */
async function inviteToVaccination(r: () => number): Promise<boolean> {
  const db = getDb();
  const pool = await db
    .select({ id: contacts.id, tags: contacts.tags, email: contacts.email })
    .from(contacts)
    .where(eq(contacts.status, "patient"))
    .limit(400);
  const open = pool.filter((c) => c.email && !(c.tags ?? []).includes(VACCINATION_TAG));
  if (open.length === 0) return false;
  const c = pickOne(r, open);
  await db
    .update(contacts)
    .set({ tags: [...(c.tags ?? []), VACCINATION_TAG] })
    .where(eq(contacts.id, c.id));
  await emitEvent({
    type: "contact.tag_added",
    contactId: c.id,
    payload: { tag: VACCINATION_TAG },
  });
  return true;
}

/**
 * Some of those who got a vaccination e-mail book — more of them after
 * variant B, so the split's result means something. Read from the engine's
 * own log of which variant each run took.
 */
async function bookVaccinations(r: () => number, now: number, out: SimulatorStep): Promise<void> {
  const db = getDb();
  const picks = await db
    .select()
    .from(engineLog)
    .where(
      and(
        eq(engineLog.automationId, "demo-auto-vaccination"),
        eq(engineLog.kind, "condition"),
        like(engineLog.detail, '%"variant":%'),
        gt(engineLog.createdAt, now - 6 * 60 * MIN),
      ),
    )
    .limit(50);
  const flu = serviceByTitle(SERVICE.flu);
  if (!flu) return;
  for (const p of picks) {
    if (!p.runId || !p.contactId) continue;
    const rate = VACCINATION_BOOKING_RATE[p.detail?.variant ?? ""] ?? 0;
    if (hashUnit(`${p.runId}:book`) >= rate) continue;
    if (now < p.createdAt + (5 + hashUnit(`${p.runId}:delay`) * 40) * MIN) continue;
    const has = await db
      .select({ id: contactVisits.id })
      .from(contactVisits)
      .where(
        and(
          eq(contactVisits.contactId, p.contactId),
          eq(contactVisits.title, flu.title),
          gt(contactVisits.createdAt, p.createdAt),
        ),
      )
      .get();
    if (has) continue;
    const c = await db.select().from(contacts).where(eq(contacts.id, p.contactId)).get();
    if (!c) continue;
    const startsAt = warsawAt(
      now,
      1 + Math.floor(r() * 6),
      8 + Math.floor(r() * 9),
      pickOne(r, [0, 20, 40]),
    );
    const result = await processBooking({
      imie: c.firstName,
      nazwisko: c.lastName,
      telefon: c.phone,
      email: c.email,
      usluga: flu.title,
      lekarz: DEMO_DOCTORS[pickOne(r, flu.doctors)],
      specjalizacja: flu.specialization,
      placowka: pickOne(r, DEMO_SITES),
      visitAt: new Date(startsAt).toISOString(),
      cena: flu.price,
      idx_terminu: 100_000 + Math.floor(r() * 899_999_999),
      tagi: [demoText("szczepienia", "flu-shot")],
      zgoda_email: true,
      zgoda_sms: c.consentSms === 1,
      zgoda_regulamin: true,
      source: BOOKED_ONLINE,
    });
    if (result.ok) out.vaccinationBookings++;
  }
}

/** One step. `r` is the randomness — `Math.random` live, a seeded generator in tests. */
export async function simulateStep(
  now = Date.now(),
  r: () => number = Math.random,
): Promise<SimulatorStep> {
  const out = empty();
  await resolveVisits(now, out);
  await engage(now, out);
  await answerSurveys(now, out);
  await bookVaccinations(r, now, out);
  const queue = await answerQueueMessages(now);
  out.offerReplies += queue.offerReplies;
  out.consentReplies += queue.consentReplies;
  if (await askDoctorSometimes(now)) out.replies++;
  out.doctorReplies += await answerDoctorCases(now);
  out.confirmReplies += await answerConfirmations(now);
  if (r() < RATES.lead && (await newLead(r))) out.leads++;
  if (r() < RATES.booking && (await newBooking(r, now, "online"))) out.bookings++;
  if (r() < RATES.phone && (await newBooking(r, now, "phone"))) out.phoneBookings++;
  if (r() < RATES.sync && (await syncedVisit(r, now))) out.synced++;
  if (r() < RATES.abandoned && (await abandonedBooking(r))) out.abandoned++;
  if (r() < RATES.cancel && (await cancelOne(r, now))) out.cancelled++;
  if (r() < RATES.reply && (await reply(r, now))) out.replies++;
  if (r() < RATES.vaccinationInvite && (await inviteToVaccination(r))) out.vaccinationInvites++;
  return out;
}
