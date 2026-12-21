/**
 * Cases: a patient's SMS or e-mail as a piece of work (KOMUNIKACJA, 19.12).
 *
 * A message comes in → the sender is recognised (a doctor, one patient,
 * several patients on one number, nobody) → it joins the patient's open case
 * or starts a new one → the agent answers it, drafts an answer for the front
 * desk, or asks a doctor. Everything said goes into `case_messages`, every
 * change of hands into the audit trail.
 *
 * What the agent never does: give medical advice, guess which case a
 * doctor's reply is about, put a doctor's contact in a patient's message or
 * the other way round.
 *
 * Off until an administrator turns it on. While on, a patient's SMS or
 * e-mail is handled here and does not start "patient wrote" automations.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, isNull, lte, ne, sql } from "drizzle-orm";
import { getDb } from "../db/client.server";
import {
  appSettings,
  caseMessages,
  cases,
  contacts,
  contactVisits,
  doctorContacts,
  knowledgeEntries,
  patientRecommendations,
  relayBindings,
  users,
} from "../db/schema";
import type {
  CaseAwaiting,
  CaseCategory,
  CaseMessageRow,
  CaseRow,
  CaseStatus,
  ContactRow,
  DoctorContactRow,
} from "../db/schema";
import { recordAudit, type Actor, type AuditAction } from "../audit/audit.server";
import { checkConsent } from "../consent/consent.server";
import { logStep } from "../engine/log.server";
import { pickSpecialist, type SpecialistBasis } from "../agent/specialist";
import { fold } from "../agent/triage";
import { defaultLocale, intlLocale, t } from "../i18n";
import {
  caseTitle,
  classifyMessage,
  isFollowUp,
  TOPIC_KNOWLEDGE,
  TOPIC_TITLES,
  type Classification,
} from "./classify";
import { leakedContact, unfamiliarTerms } from "./checks";
import { parseDoctorReply, patientLabel } from "./doctor-replies";
import { emergencyNumberOf, normalizeCaseSettings, type CaseSettings } from "./settings";
import * as T from "./texts";
import { caseTransport, replyToAddress, tokenFromAddress } from "./transport.server";

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const SETTINGS_KEY = "cases.settings";
const FIRST_NUMBER = 1001;

const AGENT: Actor = { id: "agent", name: "PRM_Agent" };

// ── settings ────────────────────────────────────────────────────────────────

export async function getCaseSettings(): Promise<CaseSettings> {
  const row = await getDb()
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, SETTINGS_KEY))
    .get();
  if (!row) return normalizeCaseSettings(undefined);
  try {
    return normalizeCaseSettings(JSON.parse(row.value));
  } catch {
    return normalizeCaseSettings(undefined);
  }
}

export async function saveCaseSettings(patch: Partial<CaseSettings>): Promise<CaseSettings> {
  const next = normalizeCaseSettings({ ...(await getCaseSettings()), ...patch });
  const value = JSON.stringify(next);
  await getDb()
    .insert(appSettings)
    .values({ key: SETTINGS_KEY, value })
    .onConflictDoUpdate({ target: appSettings.key, set: { value } });
  return next;
}

// ── small helpers ───────────────────────────────────────────────────────────

const phoneKey = (phone: string) => phone.replace(/\D/g, "").slice(-9);
const sameAddress = (a: string, b: string) =>
  a.includes("@") || b.includes("@")
    ? a.trim().toLowerCase() === b.trim().toLowerCase()
    : phoneKey(a).length === 9 && phoneKey(a) === phoneKey(b);

function clock(ms: number): string {
  return new Date(ms).toLocaleTimeString(intlLocale(), {
    timeZone: "Europe/Warsaw",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function dateOf(ms: number | null | undefined): string {
  if (!ms) return "";
  return new Date(ms).toLocaleDateString(intlLocale(), {
    timeZone: "Europe/Warsaw",
    day: "2-digit",
    month: "2-digit",
  });
}

function whenOf(ms: number): string {
  return new Date(ms).toLocaleString(intlLocale(), {
    timeZone: "Europe/Warsaw",
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** At most `max` characters, cut at the end of a sentence where one fits. */
function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  return end > max / 3 ? cut.slice(0, end + 1) : `${cut.slice(0, max - 1).trimEnd()}…`;
}

const fullName = (c: Pick<ContactRow, "firstName" | "lastName"> | undefined | null) =>
  c ? [c.firstName, c.lastName].filter(Boolean).join(" ") : "";

async function audit(
  action: AuditAction,
  c: Pick<CaseRow, "number">,
  detail: Record<string, string>,
  actor: Actor = AGENT,
  at = Date.now(),
): Promise<void> {
  await recordAudit({ action, target: `#${c.number}`, detail, actor, at });
}

async function loadCaseRow(id: string): Promise<CaseRow | null> {
  return (await getDb().select().from(cases).where(eq(cases.id, id)).get()) ?? null;
}

async function setCase(
  c: CaseRow,
  patch: Partial<CaseRow>,
  now: number,
  actor: Actor = AGENT,
): Promise<CaseRow> {
  const next = { ...c, ...patch, updatedAt: now };
  await getDb()
    .update(cases)
    .set({ ...patch, updatedAt: now })
    .where(eq(cases.id, c.id));
  if (patch.status && patch.status !== c.status) {
    await audit("case.status", c, { from: c.status, to: patch.status }, actor, now);
  }
  return next;
}

async function nextNumber(): Promise<number> {
  const row = await getDb()
    .select({ max: sql<number | null>`max(${cases.number})` })
    .from(cases)
    .get();
  return Math.max(FIRST_NUMBER, (row?.max ?? FIRST_NUMBER - 1) + 1);
}

async function createCase(
  input: {
    contactId: string | null;
    category: CaseCategory;
    topic?: string;
    title: string;
    channel: "sms" | "email";
    fromAddress?: string;
    candidates?: string[];
    awaiting?: CaseAwaiting;
  },
  now: number,
): Promise<CaseRow> {
  const db = getDb();
  for (let attempt = 0; ; attempt++) {
    const row: CaseRow = {
      id: randomUUID(),
      number: await nextNumber(),
      title: input.title.slice(0, 80),
      contactId: input.contactId,
      visitId: null,
      category: input.category,
      topic: input.topic ?? "",
      status: "new",
      awaiting: input.awaiting ?? "",
      assigneeType: "agent",
      assigneeId: "",
      doctorName: "",
      routingConfidence: null,
      routingBasis: "",
      declinedBy: [],
      dueAt: null,
      escalationStage: 0,
      agentOff: 0,
      channel: input.channel,
      fromAddress: input.fromAddress ?? "",
      candidates: input.candidates ?? [],
      replyToken: randomBytes(9).toString("base64url"),
      createdAt: now,
      updatedAt: now,
      lastMessageAt: now,
      closedAt: null,
    };
    try {
      await db.insert(cases).values(row);
      await audit("case.created", row, { category: row.category }, AGENT, now);
      return row;
    } catch (err) {
      // Two messages in the same instant took the same number: take the next.
      if (attempt >= 5) throw err;
    }
  }
}

async function addMessage(
  c: CaseRow,
  m: Pick<CaseMessageRow, "direction" | "party" | "authorType" | "channel" | "body" | "status"> &
    Partial<CaseMessageRow>,
  now: number,
): Promise<CaseMessageRow> {
  const row: CaseMessageRow = {
    id: randomUUID(),
    caseId: c.id,
    authorId: "",
    authorName: "",
    approvedBy: null,
    approvedByName: "",
    editedFrom: null,
    replacedAt: null,
    providerMessageId: null,
    inboxMessageId: null,
    note: "",
    createdAt: now,
    sentAt: null,
    ...m,
  };
  const db = getDb();
  await db.insert(caseMessages).values(row);
  if (row.direction !== "internal") {
    await db.update(cases).set({ lastMessageAt: now, updatedAt: now }).where(eq(cases.id, c.id));
  }
  return row;
}

const internal = (c: CaseRow, body: string, now: number) =>
  addMessage(
    c,
    {
      direction: "internal",
      party: "staff",
      authorType: "agent",
      authorName: AGENT.name,
      channel: "panel",
      body,
      status: "sent",
    },
    now,
  );

async function messagesOf(caseId: string): Promise<CaseMessageRow[]> {
  return getDb()
    .select()
    .from(caseMessages)
    .where(eq(caseMessages.caseId, caseId))
    .orderBy(asc(caseMessages.createdAt));
}

/** The draft waiting for somebody: the newest one that was not replaced or sent. */
export async function openDraft(caseId: string): Promise<CaseMessageRow | null> {
  const all = await messagesOf(caseId);
  return (
    [...all]
      .reverse()
      .find(
        (m) =>
          m.party === "patient" &&
          (m.status === "draft" || m.status === "approved") &&
          m.replacedAt === null,
      ) ?? null
  );
}

async function contactOf(c: CaseRow): Promise<ContactRow | null> {
  if (!c.contactId) return null;
  return (await getDb().select().from(contacts).where(eq(contacts.id, c.contactId)).get()) ?? null;
}

async function allDoctorContacts(): Promise<DoctorContactRow[]> {
  return getDb().select().from(doctorContacts);
}

/** The next person at the desk after `current`: administrators and marketing, in turn. */
async function nextStaff(current: string): Promise<string> {
  const people = await getDb()
    .select({ id: users.id, role: users.role })
    .from(users)
    .orderBy(asc(users.createdAt));
  const staff = people.filter((u) => u.role === "admin" || u.role === "marketing");
  if (staff.length === 0) return "";
  const i = staff.findIndex((u) => u.id === current);
  return staff[(i + 1) % staff.length].id;
}

// ── sending ─────────────────────────────────────────────────────────────────

interface Author {
  type: "agent" | "staff" | "doctor";
  id?: string;
  name?: string;
}

/**
 * A message to the patient — from the clinic's number or address, never with
 * a doctor's contact in it. Returns the stored message, or null when it could
 * not go (then the case is a task for the desk, saying why).
 */
async function sendToPatient(
  c: CaseRow,
  text: string,
  author: Author,
  now: number,
  options: {
    note?: string;
    approvedBy?: Actor | null;
    editedFrom?: string | null;
    /** An alarm's answer goes whatever the consents say: it may save a life. */
    safety?: boolean;
  } = {},
): Promise<CaseMessageRow | null> {
  const contact = await contactOf(c);
  const doctors = await allDoctorContacts();
  const leak = leakedContact(text, {
    phones: doctors.map((d) => d.phone).filter(Boolean),
    emails: doctors.map((d) => d.email).filter(Boolean),
  });
  const fail = async (why: string) => {
    await addMessage(
      c,
      {
        direction: "outbound",
        party: "patient",
        authorType: author.type,
        authorId: author.id ?? "",
        authorName: author.name ?? "",
        channel: c.channel,
        body: text,
        status: "failed",
        note: why,
        approvedBy: options.approvedBy?.id ?? null,
        approvedByName: options.approvedBy?.name ?? "",
        editedFrom: options.editedFrom ?? null,
      },
      now,
    );
    await toDesk(c, why, now);
    return null;
  };
  if (leak) {
    await audit("case.blocked", c, { reason: `contact:${leak}`, to: "patient" }, AGENT, now);
    return fail(t("Zatrzymane: treść zawiera dane kontaktowe lekarza."));
  }

  let channel = c.channel;
  let to = "";
  if (contact) {
    if (channel === "email" && !contact.email) channel = "sms";
    if (channel === "sms" && !contact.phone && contact.email) channel = "email";
    to = channel === "sms" ? contact.phone : contact.email;
    if (!options.safety && !checkConsent(contact, channel, "administrative").allowed) {
      return fail(t("Pacjent nie zgadza się na kontakt tym kanałem."));
    }
  } else {
    to = c.fromAddress;
    channel = to.includes("@") ? "email" : "sms";
  }
  if (!to) return fail(t("Brak numeru i adresu pacjenta."));

  let providerMessageId: string | null = null;
  try {
    const res =
      channel === "sms"
        ? await caseTransport().sendSms({ to, body: text })
        : await caseTransport().sendEmail({
            to,
            subject: t("Sprawa #{n}: {title}", { n: c.number, title: c.title }),
            body: text,
          });
    providerMessageId = res.providerMessageId;
  } catch (err) {
    return fail(
      t("Nie udało się wysłać: {err}", { err: err instanceof Error ? err.message : String(err) }),
    );
  }

  let inboxMessageId: string | null = null;
  if (contact) {
    const { recordOutboundMessage } = await import("../inbox/inbox.server");
    const res = await recordOutboundMessage({
      contactId: contact.id,
      channel,
      subject: channel === "email" ? t("Sprawa #{n}", { n: c.number }) : "SMS",
      body: text,
      source: author.type === "staff" ? "manual" : "agent",
      sentByUserId: author.type === "staff" ? (author.id ?? null) : null,
      occurredAt: now,
    });
    inboxMessageId = res.messageId;
  }
  const row = await addMessage(
    c,
    {
      direction: "outbound",
      party: "patient",
      authorType: author.type,
      authorId: author.id ?? "",
      authorName: author.name ?? "",
      channel,
      body: text,
      status: "sent",
      sentAt: now,
      providerMessageId,
      inboxMessageId,
      note: options.note ?? "",
      approvedBy: options.approvedBy?.id ?? null,
      approvedByName: options.approvedBy?.name ?? "",
      editedFrom: options.editedFrom ?? null,
    },
    now,
  );
  await audit("case.sent", c, { to: "patient", author: author.type, channel }, AGENT, now);
  return row;
}

/** A message to a doctor — never with the patient's number or address. */
async function sendToDoctor(
  c: CaseRow,
  doctor: DoctorContactRow,
  text: string,
  now: number,
): Promise<boolean> {
  const contact = await contactOf(c);
  const leak = leakedContact(text, {
    phones: [contact?.phone ?? "", c.fromAddress].filter((x) => x && !x.includes("@")),
    emails: [contact?.email ?? "", c.fromAddress].filter((x) => x.includes("@")),
  });
  if (leak) {
    await audit("case.blocked", c, { reason: `contact:${leak}`, to: "doctor" }, AGENT, now);
    await internal(
      c,
      t("Zatrzymano wiadomość do lekarza: zawierała dane kontaktowe pacjenta."),
      now,
    );
    return false;
  }
  const binding = await getDb()
    .select()
    .from(relayBindings)
    .where(
      and(
        eq(relayBindings.caseId, c.id),
        eq(relayBindings.doctorContactId, doctor.id),
        eq(relayBindings.active, 1),
      ),
    )
    .get();
  const bySms = doctor.preferredChannel === "sms" && doctor.smsEnabled === 1 && !!doctor.phone;
  const byEmail = !bySms && !!doctor.email;
  if (!bySms && !byEmail) {
    await internal(c, t("Lekarz nie ma numeru ani adresu do spraw — przekazano rejestracji."), now);
    return false;
  }
  try {
    const res = bySms
      ? await caseTransport().sendSms({
          to: doctor.phone,
          body: text,
          from: binding?.relayNumber || null,
        })
      : await caseTransport().sendEmail({
          to: doctor.email,
          subject: t("Sprawa #{n}: {title}", { n: c.number, title: c.title }),
          body: text,
          replyTo: await replyToAddress(c.replyToken),
        });
    await addMessage(
      c,
      {
        direction: "outbound",
        party: "doctor",
        authorType: "agent",
        authorName: AGENT.name,
        channel: bySms ? "sms" : "email",
        body: text,
        status: "sent",
        sentAt: now,
        providerMessageId: res.providerMessageId,
      },
      now,
    );
    return true;
  } catch (err) {
    await internal(
      c,
      t("Nie udało się wysłać wiadomości do lekarza: {err}", {
        err: err instanceof Error ? err.message : String(err),
      }),
      now,
    );
    return false;
  }
}

/** The case becomes the front desk's: with a deadline, saying why. */
async function toDesk(c: CaseRow, why: string, now: number): Promise<CaseRow> {
  const settings = await getCaseSettings();
  const fresh = (await loadCaseRow(c.id)) ?? c;
  await deactivateBindings(fresh.id, now);
  if (why) await internal(fresh, why, now);
  return setCase(
    fresh,
    {
      status: "pending_approval",
      awaiting: fresh.awaiting.startsWith("patient_") ? fresh.awaiting : "",
      assigneeType: "staff",
      assigneeId: fresh.assigneeType === "staff" ? fresh.assigneeId : "",
      dueAt: now + settings.staffMinutes * MIN,
      escalationStage: 0,
      closedAt: null,
    },
    now,
  );
}

async function deactivateBindings(caseId: string, now: number): Promise<void> {
  await getDb()
    .update(relayBindings)
    .set({ active: 0, closedAt: now })
    .where(and(eq(relayBindings.caseId, caseId), eq(relayBindings.active, 1)));
}

async function close(c: CaseRow, now: number, actor: Actor = AGENT): Promise<CaseRow> {
  await deactivateBindings(c.id, now);
  const next = await setCase(
    c,
    { status: "closed", awaiting: "", dueAt: null, closedAt: now },
    now,
    actor,
  );
  await audit("case.closed", c, {}, actor, now);
  return next;
}

// ── the agent ───────────────────────────────────────────────────────────────

async function recommendationsOf(contactId: string) {
  return getDb()
    .select()
    .from(patientRecommendations)
    .where(eq(patientRecommendations.contactId, contactId))
    .orderBy(desc(patientRecommendations.createdAt));
}

async function visitsOf(contactId: string) {
  return getDb().select().from(contactVisits).where(eq(contactVisits.contactId, contactId));
}

/** An answer the agent may give on its own: from the knowledge base, or the patient's own visit. */
async function autoAnswer(
  topic: string,
  body: string,
  contact: ContactRow,
  settings: CaseSettings,
  now: number,
): Promise<string | null> {
  if (topic === "confirm") {
    const next = (await visitsOf(contact.id))
      .filter((v) => v.startsAt !== null && v.startsAt > now && v.systemStatus !== "cancelled")
      .sort((a, b) => (a.startsAt as number) - (b.startsAt as number))[0];
    if (!next) return null;
    return T.confirmVisitText(next.title, whenOf(next.startsAt as number), next.location);
  }
  const stems = TOPIC_KNOWLEDGE[topic as keyof typeof TOPIC_KNOWLEDGE] ?? [];
  if (stems.length === 0) return null;
  const entries = (await getDb().select().from(knowledgeEntries)).filter((e) =>
    stems.some((s) => fold(`${e.title} ${e.content}`).includes(s)),
  );
  if (entries.length === 0) return null;
  let entry = entries[0];
  if (entries.length > 1 || topic === "preparation") {
    // Which one: the entry that shares a word with the question ("USG", "morfologia").
    const asked = new Set(
      fold(body)
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 3),
    );
    const sharing = entries.filter((e) =>
      fold(e.title)
        .split(/[^a-z0-9]+/)
        .some((w) => w.length >= 3 && asked.has(w) && !stems.some((s) => w.startsWith(s))),
    );
    if (sharing.length === 1) entry = sharing[0];
    else if (topic === "preparation" || entries.length > 1) return null;
  }
  return clip(entry.content, settings.maxAgentChars);
}

/**
 * First thing on an alarm: the patient hears the emergency number at once
 * (112 in Poland, 911 in the US, or the clinic's own), the staff are told.
 */
async function raiseAlarm(c: CaseRow, now: number): Promise<CaseRow> {
  const number = emergencyNumberOf(await getCaseSettings(), defaultLocale());
  await sendToPatient(
    c,
    T.agentLabel(T.alarmText(number)),
    { type: "agent", name: AGENT.name },
    now,
    {
      safety: true,
    },
  );
  await logStep({
    kind: "error",
    contactId: c.contactId ?? undefined,
    message: t(
      "Sprawa #{n}: wiadomość wygląda na stan nagły — pacjent dostał numer alarmowy {number}.",
      {
        n: c.number,
        number,
      },
    ),
    detail: { source: "cases", case: String(c.number) },
  });
  const fresh = (await loadCaseRow(c.id)) ?? c;
  return toDesk(
    fresh,
    t("Alarm: pacjent dostał numer alarmowy {number}. Skontaktuj się z nim.", { number }),
    now,
  );
}

/**
 * The agent's turn on a case whose sender is known: answer, draft, or ask a
 * doctor. `text` is the patient's latest message.
 */
async function processCase(
  c: CaseRow,
  contact: ContactRow,
  text: string,
  cls: Classification,
  settings: CaseSettings,
  now: number,
): Promise<CaseRow> {
  if (cls.category === "alarm") return raiseAlarm(c, now);
  if (cls.category === "medical") return routeToDoctor(c, contact, text, settings, now, null);

  if (cls.category === "from_recommendations") {
    const rec = (await recommendationsOf(contact.id))[0];
    const draft = rec
      ? T.recommendationDraft(rec.doctor, dateOf(rec.createdAt), rec.body)
      : T.holdingDraft();
    await addMessage(
      c,
      {
        direction: "outbound",
        party: "patient",
        authorType: "agent",
        authorName: AGENT.name,
        channel: c.channel,
        body: draft,
        status: "draft",
        note: t("Cytat z zaleceń lekarza — do zatwierdzenia."),
      },
      now,
    );
    return toDesk(
      c,
      t("Pytanie o zalecenia lekarza: agent przygotował cytat do zatwierdzenia."),
      now,
    );
  }

  // Organizational.
  const allowed = (settings.autoAnswerTopics as string[]).includes(cls.topic);
  const answer =
    cls.topic !== "other" ? await autoAnswer(cls.topic, text, contact, settings, now) : null;
  if (answer && allowed && !cls.complex) {
    const sent = await sendToPatient(
      c,
      T.agentLabel(answer),
      { type: "agent", name: AGENT.name },
      now,
    );
    if (!sent) return (await loadCaseRow(c.id)) ?? c;
    return setCase(
      (await loadCaseRow(c.id)) ?? c,
      {
        status: "agent_answered",
        assigneeType: "agent",
        assigneeId: "",
        dueAt: null,
      },
      now,
    );
  }
  if (!answer && cls.topic !== "other") {
    const { recordGap } = await import("../ai/knowledge.server");
    await recordGap({ question: text, source: "agent", now });
  }
  await addMessage(
    c,
    {
      direction: "outbound",
      party: "patient",
      authorType: "agent",
      authorName: AGENT.name,
      channel: c.channel,
      body: answer ?? T.holdingDraft(),
      status: "draft",
    },
    now,
  );
  const why = answer
    ? t(
        "Pytanie złożone albo spoza tematów, na które agent odpowiada sam — szkic do zatwierdzenia.",
      )
    : t("Baza wiedzy nie ma odpowiedzi — szkic do uzupełnienia i zatwierdzenia.");
  return toDesk(c, why, now);
}

const CONFIDENCE: Record<SpecialistBasis | "staff", number> = {
  staff: 1,
  named: 0.95,
  recent_visit: 0.85,
  next_visit: 0.75,
  last_visit: 0.55,
};

/**
 * Who answers a medical question: the doctor the patient named, else the
 * latest visit within 90 days, else the next one, else the last. A doctor
 * who said "not my patient" is not asked again; low confidence or no way to
 * reach the doctor → the desk.
 */
/** The doctor's substitute, when one is set, active and has not declined this case. */
function substituteFor(
  doctor: DoctorContactRow,
  c: CaseRow,
  all: DoctorContactRow[],
): DoctorContactRow | null {
  if (!doctor.substituteId || doctor.substituteId === doctor.id) return null;
  const sub = all.find((d) => d.id === doctor.substituteId);
  return sub && sub.active === 1 && !c.declinedBy.includes(sub.id) && (sub.phone || sub.email)
    ? sub
    : null;
}

async function routeToDoctor(
  c: CaseRow,
  contact: ContactRow,
  text: string,
  settings: CaseSettings,
  now: number,
  chosen: DoctorContactRow | null,
): Promise<CaseRow> {
  const visits = await visitsOf(contact.id);
  const pick = chosen
    ? null
    : pickSpecialist(
        text,
        visits.map((v) => ({
          doctor: v.doctor,
          title: v.title,
          startsAt: v.startsAt,
          systemStatus: v.systemStatus,
        })),
        now,
      );
  const doctorName = chosen?.doctorName ?? pick?.doctor ?? "";
  const basis = chosen ? "staff" : (pick?.basis ?? "");
  const confidence = basis ? CONFIDENCE[basis as SpecialistBasis | "staff"] : 0;
  const all = await allDoctorContacts();
  let doctor =
    chosen ??
    all.find(
      (d) =>
        d.active === 1 && fold(d.doctorName) === fold(doctorName) && !c.declinedBy.includes(d.id),
    ) ??
    null;
  // The patient's doctor declined, is away or has no contact: their substitute takes it.
  let substituteOf = "";
  if (!doctor && doctorName) {
    const primary = all.find((d) => fold(d.doctorName) === fold(doctorName));
    const sub = primary ? substituteFor(primary, c, all) : null;
    if (primary && sub) {
      doctor = sub;
      substituteOf = primary.doctorName;
    }
  }
  const visit = visits
    .filter((v) => fold(v.doctor) === fold(doctorName) && v.startsAt !== null)
    .sort(
      (a, b) => Math.abs((a.startsAt as number) - now) - Math.abs((b.startsAt as number) - now),
    )[0];

  let fresh = await setCase(
    c,
    {
      doctorName: doctor && substituteOf ? doctor.doctorName : doctorName,
      routingConfidence: confidence || null,
      routingBasis: basis,
      visitId: visit?.id ?? c.visitId,
    },
    now,
  );
  if (!doctor || confidence < settings.minRoutingConfidence) {
    const why = !doctorName
      ? t("Pytanie medyczne, ale pacjent nie ma wizyty u żadnego lekarza — wybierz lekarza.")
      : !doctor
        ? t(
            "Pytanie medyczne do: {doctor} — brak kontaktu do lekarza albo odmówił. Wybierz lekarza.",
            {
              doctor: doctorName,
            },
          )
        : t(
            "Pytanie medyczne, niska pewność wyboru lekarza ({doctor}) — potwierdź albo wybierz innego.",
            {
              doctor: doctorName,
            },
          );
    return toDesk(fresh, why, now);
  }
  if (substituteOf) {
    await internal(
      fresh,
      t("Lekarz {doctor} niedostępny — pytanie idzie do zastępcy: {substitute}.", {
        doctor: substituteOf,
        substitute: doctor.doctorName,
      }),
      now,
    );
  }

  // The proposed answer: a recommendation of this doctor, quoted — or nothing.
  const recs = (await recommendationsOf(contact.id)).filter(
    (r) => !r.doctor || fold(r.doctor) === fold(doctor.doctorName),
  );
  const existing = await openDraft(fresh.id);
  if (existing)
    await getDb()
      .update(caseMessages)
      .set({ replacedAt: now })
      .where(eq(caseMessages.id, existing.id));
  const draft = recs[0]
    ? T.recommendationDraft(recs[0].doctor, dateOf(recs[0].createdAt), recs[0].body)
    : "";
  if (draft) {
    await addMessage(
      fresh,
      {
        direction: "outbound",
        party: "patient",
        authorType: "agent",
        authorName: AGENT.name,
        channel: fresh.channel,
        body: draft,
        status: "draft",
        note: t("Szkic agenta dla lekarza — z zaleceń po wizycie."),
      },
      now,
    );
  }

  await getDb().insert(relayBindings).values({
    id: randomUUID(),
    doctorContactId: doctor.id,
    relayNumber: "",
    replyToken: fresh.replyToken,
    caseId: fresh.id,
    active: 1,
    createdAt: now,
    closedAt: null,
  });
  const label = patientLabel(contact.firstName, contact.lastName);
  const visitDate = settings.showVisitDateToDoctor && visit ? dateOf(visit.startsAt) : "";
  const question = clip(await patientQuestion(fresh.id, text), 400);
  const combined =
    settings.skipHandshakeAboveConfidence !== null &&
    confidence >= settings.skipHandshakeAboveConfidence;
  const body = combined
    ? T.doctorCombined(fresh.number, fresh.title, label, visitDate, question, draft)
    : T.doctorHeader(fresh.number, fresh.title, label, visitDate);
  fresh = await setCase(
    fresh,
    {
      status: "doctor_offered",
      awaiting: combined ? "doctor_answer" : "doctor_decision",
      assigneeType: "doctor",
      assigneeId: doctor.id,
      dueAt: now + settings.doctorMinutes * MIN,
      escalationStage: 0,
    },
    now,
  );
  await audit(
    "case.disclosed",
    fresh,
    {
      doctor: doctor.doctorName,
      fields: combined
        ? "first name, surname initial, visit date, title, question"
        : "first name, surname initial, visit date, title",
    },
    AGENT,
    now,
  );
  if (!(await sendToDoctor(fresh, doctor, body, now))) {
    return toDesk(fresh, "", now);
  }
  return fresh;
}

/** The patient's words since the case began, as one question. */
async function patientQuestion(caseId: string, fallback: string): Promise<string> {
  const inbound = (await messagesOf(caseId)).filter(
    (m) => m.direction === "inbound" && m.party === "patient",
  );
  const text = inbound.map((m) => m.body.trim()).join(" ");
  return text || fallback;
}

// ── patients' messages ──────────────────────────────────────────────────────

/** The case a new message of this patient may continue. */
async function continuingCase(
  contactId: string,
  settings: CaseSettings,
  now: number,
): Promise<CaseRow | null> {
  const recent = await getDb()
    .select()
    .from(cases)
    .where(eq(cases.contactId, contactId))
    .orderBy(desc(cases.lastMessageAt))
    .limit(1)
    .get();
  if (!recent) return null;
  if (recent.status !== "closed") return recent;
  return recent.closedAt !== null && now - recent.closedAt <= settings.followUpMinutes * MIN
    ? recent
    : null;
}

export interface PatientMessageResult {
  handled: boolean;
  /** A person has something to do — the inbox keeps the message unread. */
  needsPerson: boolean;
  caseId?: string;
}

/**
 * A known patient wrote (called from `recordInboundMessage`). It joins the
 * open case it continues, or starts a new one, and the agent takes its turn.
 */
export async function handlePatientMessage(input: {
  contactId: string;
  body: string;
  channel: "sms" | "email";
  inboxMessageId: string | null;
  at?: number;
}): Promise<PatientMessageResult> {
  const settings = await getCaseSettings();
  if (!settings.enabled) return { handled: false, needsPerson: false };
  const now = input.at ?? Date.now();
  const contact = await getDb()
    .select()
    .from(contacts)
    .where(eq(contacts.id, input.contactId))
    .get();
  if (!contact) return { handled: false, needsPerson: false };

  const recs = await recommendationsOf(contact.id);
  const cls = classifyMessage(input.body, {
    hasRecommendations: recs.length > 0,
    simpleMaxChars: settings.simpleMaxChars,
  });
  const open = await continuingCase(contact.id, settings, now);
  const inbound = {
    direction: "inbound" as const,
    party: "patient" as const,
    authorType: "patient" as const,
    authorId: contact.id,
    authorName: fullName(contact),
    channel: input.channel,
    body: input.body,
    status: "delivered" as const,
    inboxMessageId: input.inboxMessageId,
  };

  if (open) {
    const recentEnough = now - open.lastMessageAt <= settings.followUpMinutes * MIN;
    const sameMatter =
      cls.category === open.category &&
      (cls.category !== "organizational" || cls.topic === open.topic || cls.topic === "other");
    const follow = isFollowUp(input.body);
    const continues =
      (cls.category !== "alarm" || open.category === "alarm") &&
      (follow ||
        (recentEnough && sameMatter) ||
        (open.status !== "closed" && open.status !== "agent_answered" && sameMatter));
    if (continues) {
      await addMessage(open, inbound, now);
      const fresh = (await loadCaseRow(open.id)) ?? open;
      if (follow) {
        // "Thanks" needs nobody; anything else waits for whoever holds the case.
        return {
          handled: true,
          needsPerson: fresh.status === "pending_approval",
          caseId: fresh.id,
        };
      }
      if (fresh.agentOff === 1 || fresh.status === "pending_approval") {
        return { handled: true, needsPerson: true, caseId: fresh.id };
      }
      if (fresh.status === "doctor_offered" || fresh.status === "doctor_accepted") {
        await internal(fresh, t("Pacjent dopisał wiadomość — lekarz zobaczy ją w pytaniu."), now);
        return { handled: true, needsPerson: false, caseId: fresh.id };
      }
      // An answered or closed case asked again about the same thing: the agent's turn again.
      const reopened = await setCase(fresh, { status: "new", closedAt: null }, now);
      const after = await processCase(reopened, contact, input.body, cls, settings, now);
      return { handled: true, needsPerson: after.status === "pending_approval", caseId: after.id };
    }
  }

  const c = await createCase(
    {
      contactId: contact.id,
      category: cls.category,
      topic: cls.topic,
      title: caseTitle(input.body, cls),
      channel: input.channel,
    },
    now,
  );
  await addMessage(c, inbound, now);
  if (cls.reason.length > 0) {
    await internal(
      c,
      t("Agent: {category} — słowa: {words}.", {
        category: CATEGORY_LABELS()[cls.category],
        // A topic by its name ("Dojazd i parking"), a matched word as it is.
        words: cls.reason.map((r) => (TOPIC_TITLES() as Record<string, string>)[r] ?? r).join(", "),
      }),
      now,
    );
  }
  const after = await processCase(c, contact, input.body, cls, settings, now);
  return { handled: true, needsPerson: after.status === "pending_approval", caseId: after.id };
}

/**
 * A case for the front desk, opened by another part of the product — an
 * answer to the visit confirmation (change, cancel, late). The patient has
 * already had an acknowledgement; the desk acts, and answers from the case.
 */
export async function openDeskCase(input: {
  contactId: string;
  visitId: string | null;
  title: string;
  body: string;
  channel: "sms" | "email";
  inboxMessageId: string | null;
  note: string;
  topic?: string;
  at?: number;
}): Promise<CaseRow | null> {
  const settings = await getCaseSettings();
  if (!settings.enabled) return null;
  const now = input.at ?? Date.now();
  const contact = await getDb()
    .select()
    .from(contacts)
    .where(eq(contacts.id, input.contactId))
    .get();
  if (!contact) return null;
  const c = await createCase(
    {
      contactId: contact.id,
      category: "organizational",
      topic: input.topic ?? "reschedule",
      title: input.title,
      channel: input.channel,
    },
    now,
  );
  if (input.visitId)
    await getDb().update(cases).set({ visitId: input.visitId }).where(eq(cases.id, c.id));
  await addMessage(
    c,
    {
      direction: "inbound",
      party: "patient",
      authorType: "patient",
      authorId: contact.id,
      authorName: fullName(contact),
      channel: input.channel,
      body: input.body,
      status: "delivered",
      inboxMessageId: input.inboxMessageId,
    },
    now,
  );
  return toDesk({ ...c, visitId: input.visitId }, input.note, now);
}

/**
 * The desk cancels the visit a patient asked to cancel. Only where PRM Core
 * holds the schedule (no booking system that it cannot write to): the visit
 * becomes `cancelled`, and the earlier-slot queue takes the freed slot on its
 * next run. The patient is told; the case closes.
 */
export async function cancelVisitFromCase(
  caseId: string,
  actor: Actor,
  now = Date.now(),
): Promise<CaseRow> {
  const c = await loadCaseRow(caseId);
  if (!c || !c.visitId) throw new Error(t("Sprawa nie dotyczy wizyty."));
  const { activeScheduleProvider } = await import("../slots/engine.server");
  if (!(await activeScheduleProvider()).writes) {
    throw new Error(
      t(
        "Grafik prowadzi system rezerwacji — odwołaj wizytę tam; PRM Core zobaczy to przy synchronizacji.",
      ),
    );
  }
  const db = getDb();
  const visit = await db.select().from(contactVisits).where(eq(contactVisits.id, c.visitId)).get();
  if (!visit) throw new Error(t("Nie znaleziono wizyty."));
  if (visit.systemStatus !== "cancelled") {
    await db
      .update(contactVisits)
      .set({ systemStatus: "cancelled" })
      .where(eq(contactVisits.id, visit.id));
  }
  await audit("case.status", c, { visit: visit.id, action: "visit_cancelled" }, actor, now);
  const { cancelDoneText } = await import("../visits/confirm");
  const text = T.staffLabel(
    cancelDoneText({ startsAt: visit.startsAt ?? now, doctor: visit.doctor, title: visit.title }),
  );
  await sendToPatient(c, text, { type: "staff", id: actor.id, name: actor.name }, now, {
    approvedBy: actor,
  });
  return closeCase(c.id, actor, now);
}

export const CATEGORY_LABELS = (): Record<CaseCategory, string> => ({
  organizational: t("organizacyjna"),
  from_recommendations: t("z zaleceń lekarza"),
  medical: t("medyczna"),
  alarm: t("alarm"),
  unknown_sender: t("nierozpoznany nadawca"),
});

// ── the webhooks' entrance ──────────────────────────────────────────────────

async function contactsByAddress(address: string): Promise<ContactRow[]> {
  const db = getDb();
  if (address.includes("@")) {
    return db
      .select()
      .from(contacts)
      .where(sql`lower(${contacts.email}) = ${address.trim().toLowerCase()}`);
  }
  const key = phoneKey(address);
  if (key.length < 9) return [];
  const stripped = sql`replace(replace(replace(replace(replace(${contacts.phone}, ' ', ''), '-', ''), '(', ''), ')', ''), '+', '')`;
  return db
    .select()
    .from(contacts)
    .where(sql`${stripped} LIKE ${`%${key}`}`);
}

async function doctorByAddress(address: string): Promise<DoctorContactRow | null> {
  const all = (await allDoctorContacts()).filter((d) => d.active === 1);
  return (
    all.find((d) =>
      address.includes("@")
        ? !!d.email && sameAddress(d.email, address)
        : !!d.phone && sameAddress(d.phone, address),
    ) ?? null
  );
}

async function seenProviderId(id: string | null | undefined): Promise<boolean> {
  if (!id) return false;
  const row = await getDb()
    .select({ id: caseMessages.id })
    .from(caseMessages)
    .where(eq(caseMessages.providerMessageId, id))
    .get();
  return !!row;
}

/**
 * Called by the inbound SMS and e-mail webhooks before anything else.
 * "handled" — a doctor's reply, or a sender who is not exactly one patient;
 * "patient" — one patient: the webhook records it as before, and the inbox
 * hands it to `handlePatientMessage`; "off" — cases are off.
 */
export async function routeInbound(input: {
  channel: "sms" | "email";
  from: string;
  to?: string;
  body: string;
  externalId?: string | null;
  at?: number;
}): Promise<"handled" | "patient" | "off"> {
  const settings = await getCaseSettings();
  if (!settings.enabled) return "off";
  const now = input.at ?? Date.now();
  if (await seenProviderId(input.externalId)) return "handled";

  const doctor = await doctorByAddress(input.from);
  if (doctor) {
    await handleDoctorMessage(doctor, input.body, input.channel, now, {
      token: input.to ? tokenFromAddress(input.to) : null,
      externalId: input.externalId ?? null,
    });
    return "handled";
  }

  const matches = await contactsByAddress(input.from);
  if (matches.length === 1) return "patient";

  const inbound = {
    direction: "inbound" as const,
    party: "patient" as const,
    authorType: "patient" as const,
    channel: input.channel,
    body: input.body,
    status: "delivered" as const,
    providerMessageId: input.externalId ?? null,
  };
  // A case already waiting for this sender to say who they are.
  const waiting = (
    await getDb()
      .select()
      .from(cases)
      .where(and(isNull(cases.contactId), ne(cases.status, "closed")))
      .orderBy(desc(cases.lastMessageAt))
  ).find((c) => sameAddress(c.fromAddress, input.from));

  if (waiting) {
    await addMessage(waiting, inbound, now);
    if (waiting.awaiting === "patient_choice") {
      const pick = choiceOf(input.body, waiting.candidates.length);
      if (pick !== null) {
        await assignPatient(waiting.id, waiting.candidates[pick], AGENT, now);
        return "handled";
      }
    }
    if (
      classifyMessage(input.body, { hasRecommendations: false, simpleMaxChars: 9999 }).category ===
      "alarm"
    ) {
      await raiseAlarm(waiting, now);
    }
    return "handled";
  }

  const cls = classifyMessage(input.body, {
    hasRecommendations: false,
    simpleMaxChars: settings.simpleMaxChars,
  });
  if (matches.length > 1) {
    // One number, several patients (a parent and a child): ask whom it is about.
    const c = await createCase(
      {
        contactId: null,
        category: cls.category,
        topic: cls.topic,
        title: caseTitle(input.body, cls),
        channel: input.channel,
        fromAddress: input.from,
        candidates: matches.map((m) => m.id),
        awaiting: "patient_choice",
      },
      now,
    );
    await addMessage(c, inbound, now);
    if (cls.category === "alarm") {
      await raiseAlarm(c, now);
      return "handled";
    }
    const list = matches.map((m, i) => `${i + 1} — ${m.firstName || "?"}`).join(", ");
    await sendToPatient(
      c,
      T.agentLabel(T.whoIsItText(list)),
      { type: "agent", name: AGENT.name },
      now,
    );
    await setCase(
      (await loadCaseRow(c.id)) ?? c,
      { status: "new", dueAt: now + settings.staffMinutes * MIN },
      now,
    );
    return "handled";
  }

  // Nobody: ask for data to verify; never anything medical.
  const c = await createCase(
    {
      contactId: null,
      category: "unknown_sender",
      title: cls.category === "alarm" ? caseTitle(input.body, cls) : t("Nierozpoznany nadawca"),
      channel: input.channel,
      fromAddress: input.from,
      awaiting: "patient_identity",
    },
    now,
  );
  await addMessage(c, inbound, now);
  if (cls.category === "alarm") {
    await raiseAlarm(c, now);
    return "handled";
  }
  await sendToPatient(
    c,
    T.agentLabel(T.unknownSenderText()),
    { type: "agent", name: AGENT.name },
    now,
  );
  await toDesk(
    (await loadCaseRow(c.id)) ?? c,
    t("Nadawca spoza bazy — sprawdź, kto to, i przypisz sprawę do pacjenta."),
    now,
  );
  return "handled";
}

function choiceOf(body: string, count: number): number | null {
  const m = /^\s*(\d{1,2})\b/.exec(body);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 1 && n <= count ? n - 1 : null;
}

// ── doctors' replies ────────────────────────────────────────────────────────

/** Cases open with this doctor, newest first. */
async function openCasesOf(doctor: DoctorContactRow): Promise<CaseRow[]> {
  const bound = await getDb()
    .select({ caseId: relayBindings.caseId })
    .from(relayBindings)
    .where(and(eq(relayBindings.doctorContactId, doctor.id), eq(relayBindings.active, 1)));
  if (bound.length === 0) return [];
  return getDb()
    .select()
    .from(cases)
    .where(
      and(
        inArray(
          cases.id,
          bound.map((b) => b.caseId),
        ),
        inArray(cases.status, ["doctor_offered", "doctor_accepted"]),
      ),
    )
    .orderBy(desc(cases.updatedAt));
}

async function replyToDoctor(doctor: DoctorContactRow, text: string): Promise<void> {
  try {
    if (doctor.preferredChannel === "sms" && doctor.phone && doctor.smsEnabled === 1) {
      await caseTransport().sendSms({ to: doctor.phone, body: text });
    } else if (doctor.email) {
      await caseTransport().sendEmail({
        to: doctor.email,
        subject: t("PRM Core — sprawy"),
        body: text,
      });
    }
  } catch (err) {
    console.error("[cases] reply to doctor", err);
  }
}

/**
 * A doctor wrote. Which case: the one the e-mail's token names; else the
 * number at the start; else their only open case. Several open and no
 * number → the doctor gets the list and is asked. Never a guess.
 */
export async function handleDoctorMessage(
  doctor: DoctorContactRow,
  body: string,
  channel: "sms" | "email",
  now: number,
  options: { token?: string | null; externalId?: string | null } = {},
): Promise<CaseRow | null> {
  const parsed = parseDoctorReply(body);
  const open = await openCasesOf(doctor);
  let c: CaseRow | null = null;
  if (options.token) c = open.find((x) => x.replyToken === options.token) ?? null;
  if (!c && parsed.caseNumber !== null)
    c = open.find((x) => x.number === parsed.caseNumber) ?? null;
  if (!c && parsed.caseNumber === null && !options.token && open.length === 1) c = open[0];
  if (!c) {
    if (open.length === 0) {
      await replyToDoctor(doctor, T.doctorNoCases());
    } else {
      const list = open.map((x) => `#${x.number} (${x.title})`).join(", ");
      await replyToDoctor(doctor, T.doctorPickCase(list, open[0].number));
    }
    return null;
  }

  await addMessage(
    c,
    {
      direction: "inbound",
      party: "doctor",
      authorType: "doctor",
      authorId: doctor.id,
      authorName: doctor.doctorName,
      channel,
      body,
      status: "delivered",
      providerMessageId: options.externalId ?? null,
    },
    now,
  );
  const settings = await getCaseSettings();
  const actor: Actor = { id: `doctor:${doctor.id}`, name: doctor.doctorName };

  if (parsed.kind === "decline") {
    await audit("case.forwarded", c, { declinedBy: doctor.doctorName }, actor, now);
    await deactivateBindings(c.id, now);
    const declined = await setCase(c, { declinedBy: [...c.declinedBy, doctor.id] }, now, actor);
    await replyToDoctor(doctor, T.doctorToDesk(c.number));
    const contact = await contactOf(declined);
    if (!contact) return toDesk(declined, "", now);
    // The next candidate — or the desk, saying the doctor declined.
    return routeToDoctor(declined, contact, await patientQuestion(c.id, ""), settings, now, null);
  }
  if (parsed.kind === "to_desk") {
    await replyToDoctor(doctor, T.doctorToDesk(c.number));
    return toDesk(
      c,
      t("Lekarz ({doctor}) przekazał sprawę rejestracji.", { doctor: doctor.doctorName }),
      now,
    );
  }

  if (c.awaiting === "doctor_decision" && (parsed.kind === "accept" || parsed.kind === "ok")) {
    const draft = await openDraft(c.id);
    const accepted = await setCase(
      c,
      {
        status: "doctor_accepted",
        awaiting: "doctor_answer",
        dueAt: now + settings.doctorMinutes * MIN,
        escalationStage: 0,
      },
      now,
      actor,
    );
    await audit("case.disclosed", c, { doctor: doctor.doctorName, fields: "question" }, AGENT, now);
    const question = clip(await patientQuestion(c.id, ""), 400);
    await sendToDoctor(
      accepted,
      doctor,
      T.doctorQuestion(c.number, question, draft?.body ?? ""),
      now,
    );
    return accepted;
  }

  if (c.awaiting === "doctor_confirm" && (parsed.kind === "yes" || parsed.kind === "ok")) {
    const pending = await openDraft(c.id);
    if (pending && pending.authorType === "doctor")
      return deliverDoctorAnswer(c, doctor, pending, settings, now);
  }

  if (parsed.kind === "ok" || parsed.kind === "yes" || parsed.kind === "accept") {
    const draft = await openDraft(c.id);
    if (!draft) {
      await replyToDoctor(doctor, T.doctorNeedText(c.number));
      return c;
    }
    // The doctor approved the agent's draft: the words are the agent's, the answer the doctor's.
    await getDb()
      .update(caseMessages)
      .set({ replacedAt: now })
      .where(eq(caseMessages.id, draft.id));
    const answer = await addMessage(
      c,
      {
        direction: "outbound",
        party: "patient",
        authorType: "doctor",
        authorId: doctor.id,
        authorName: doctor.doctorName,
        channel: c.channel,
        body: draft.body,
        status: "approved",
        approvedBy: actor.id,
        approvedByName: doctor.doctorName,
        editedFrom: draft.id,
        note: t("Szkic agenta zatwierdzony przez lekarza („OK”)."),
      },
      now,
    );
    return checkAndDeliver(c, doctor, answer, settings, now);
  }

  if (parsed.kind === "text") {
    const previous = await openDraft(c.id);
    if (previous)
      await getDb()
        .update(caseMessages)
        .set({ replacedAt: now })
        .where(eq(caseMessages.id, previous.id));
    const answer = await addMessage(
      c,
      {
        direction: "outbound",
        party: "patient",
        authorType: "doctor",
        authorId: doctor.id,
        authorName: doctor.doctorName,
        channel: c.channel,
        body: parsed.text,
        status: "approved",
        approvedBy: actor.id,
        approvedByName: doctor.doctorName,
        note: t("Odpowiedź napisana przez lekarza."),
      },
      now,
    );
    if (c.status === "doctor_offered") {
      c = await setCase(c, { status: "doctor_accepted" }, now, actor);
    }
    return checkAndDeliver(c, doctor, answer, settings, now);
  }
  return c;
}

/** First names the installation knows — to recognise a wrong one in a doctor's answer. */
async function knownFirstNames(): Promise<string[]> {
  const rows = await getDb()
    .selectDistinct({ name: contacts.firstName })
    .from(contacts)
    .limit(5000);
  return rows.map((r) => r.name).filter((n) => n && n.length >= 3);
}

/** Step 4: does the answer fit the case? If it names what the case never did, ask once more. */
async function checkAndDeliver(
  c: CaseRow,
  doctor: DoctorContactRow,
  answer: CaseMessageRow,
  settings: CaseSettings,
  now: number,
): Promise<CaseRow> {
  const contact = await contactOf(c);
  const recs = contact ? await recommendationsOf(contact.id) : [];
  const visit = c.visitId
    ? await getDb().select().from(contactVisits).where(eq(contactVisits.id, c.visitId)).get()
    : null;
  const context = [
    ...(await messagesOf(c.id))
      .filter((m) => m.party === "patient" && m.id !== answer.id && m.authorType !== "doctor")
      .map((m) => m.body),
    ...recs.map((r) => r.body),
    visit ? `${visit.title} ${visit.specialization}` : "",
    c.title,
  ].join(" ");
  const terms = unfamiliarTerms(
    answer.body,
    context,
    contact?.firstName ?? "",
    await knownFirstNames(),
  );
  if (terms.length > 0) {
    const flagged = await setCase(
      c,
      { awaiting: "doctor_confirm", status: "doctor_accepted" },
      now,
    );
    await internal(
      flagged,
      t(
        "Kontrola przed wysyłką: odpowiedź wymienia {terms} — spoza karty sprawy. Lekarz musi potwierdzić.",
        { terms: terms.join(", ") },
      ),
      now,
    );
    await sendToDoctor(
      flagged,
      doctor,
      T.doctorConfirm(
        contact ? patientLabel(contact.firstName, contact.lastName) : "?",
        c.number,
        terms.join(", "),
      ),
      now,
    );
    return flagged;
  }
  return deliverDoctorAnswer(c, doctor, answer, settings, now);
}

async function deliverDoctorAnswer(
  c: CaseRow,
  doctor: DoctorContactRow,
  answer: CaseMessageRow,
  settings: CaseSettings,
  now: number,
): Promise<CaseRow> {
  const doctors = await allDoctorContacts();
  if (
    leakedContact(answer.body, {
      phones: doctors.map((d) => d.phone).filter(Boolean),
      emails: doctors.map((d) => d.email).filter(Boolean),
    })
  ) {
    await audit("case.blocked", c, { reason: "contact", to: "patient" }, AGENT, now);
    await replyToDoctor(doctor, T.doctorBlocked(c.number));
    return toDesk(
      c,
      t("Odpowiedź lekarza zawiera dane kontaktowe — nie wyszła. Przekaż ją po poprawce."),
      now,
    );
  }
  if (settings.medicalViaEncryptedEmail) {
    // Medical content does not go by SMS: the desk delivers it by a protected channel.
    await sendToPatient(
      c,
      T.agentLabel(T.secureDeliveryText(c.number)),
      { type: "agent", name: AGENT.name },
      now,
    );
    await replyToDoctor(doctor, T.doctorSent(c.number));
    return toDesk(
      (await loadCaseRow(c.id)) ?? c,
      t(
        "Odpowiedź lekarza gotowa — przekaż ją pacjentowi bezpiecznym kanałem (zaszyfrowany e-mail), potem zamknij sprawę.",
      ),
      now,
    );
  }
  await getDb().update(caseMessages).set({ replacedAt: now }).where(eq(caseMessages.id, answer.id));
  const sent = await sendToPatient(
    c,
    T.doctorLabel(doctor.doctorName, answer.body),
    { type: "doctor", id: doctor.id, name: doctor.doctorName },
    now,
    {
      note: answer.note,
      approvedBy: { id: `doctor:${doctor.id}`, name: doctor.doctorName },
      editedFrom: answer.editedFrom ?? answer.id,
    },
  );
  if (!sent) return (await loadCaseRow(c.id)) ?? c;
  await replyToDoctor(doctor, T.doctorSent(c.number));
  return close((await loadCaseRow(c.id)) ?? c, now);
}

// ── the front desk ──────────────────────────────────────────────────────────

async function requireCase(id: string): Promise<CaseRow> {
  const c = await loadCaseRow(id);
  if (!c) throw new Error(t("Nie znaleziono sprawy."));
  return c;
}

/**
 * "Approve" or "correct": the draft goes to the patient, signed as the front
 * desk. A corrected draft is kept next to the original, so the history shows
 * who changed what.
 */
export async function approveDraft(
  caseId: string,
  actor: Actor,
  editedBody: string | null = null,
  now = Date.now(),
): Promise<CaseRow> {
  const c = await requireCase(caseId);
  const draft = await openDraft(c.id);
  const text = (editedBody ?? draft?.body ?? "").trim();
  if (!text) throw new Error(t("Brak treści do wysłania."));
  if (draft)
    await getDb()
      .update(caseMessages)
      .set({ replacedAt: now })
      .where(eq(caseMessages.id, draft.id));
  const edited = draft ? text !== draft.body.trim() : true;
  await audit(edited ? "case.edited" : "case.approved", c, { draft: draft?.id ?? "" }, actor, now);
  const fromDoctor = draft?.authorType === "doctor" && !edited;
  const sent = await sendToPatient(
    c,
    fromDoctor ? T.doctorLabel(c.doctorName, text) : T.staffLabel(text),
    fromDoctor
      ? { type: "doctor", id: draft?.authorId, name: draft?.authorName }
      : edited
        ? { type: "staff", id: actor.id, name: actor.name }
        : {
            type: draft?.authorType === "doctor" ? "doctor" : "agent",
            name: draft?.authorName || AGENT.name,
          },
    now,
    {
      approvedBy: actor,
      editedFrom: draft?.id ?? null,
      note: edited && draft ? t("Szkic poprawiony przez: {name}.", { name: actor.name }) : "",
    },
  );
  if (!sent) throw new Error(t("Wiadomość nie wyszła — szczegóły w sprawie."));
  return close((await loadCaseRow(c.id)) ?? c, now, actor);
}

/** The front desk writes to the patient itself — the agent stays out. */
export async function staffReply(
  caseId: string,
  body: string,
  actor: Actor,
  now = Date.now(),
): Promise<CaseRow> {
  const c = await requireCase(caseId);
  const draft = await openDraft(c.id);
  if (draft)
    await getDb()
      .update(caseMessages)
      .set({ replacedAt: now })
      .where(eq(caseMessages.id, draft.id));
  const sent = await sendToPatient(
    c,
    T.staffLabel(body.trim()),
    { type: "staff", id: actor.id, name: actor.name },
    now,
    {
      approvedBy: actor,
    },
  );
  if (!sent) throw new Error(t("Wiadomość nie wyszła — szczegóły w sprawie."));
  return close((await loadCaseRow(c.id)) ?? c, now, actor);
}

/** "Take over the conversation": the agent writes nothing more in this case. */
export async function takeOver(caseId: string, actor: Actor, now = Date.now()): Promise<CaseRow> {
  const c = await requireCase(caseId);
  await deactivateBindings(c.id, now);
  await audit("case.taken_over", c, {}, actor, now);
  return setCase(
    c,
    {
      agentOff: 1,
      status: c.status === "closed" ? "closed" : "pending_approval",
      awaiting: "",
      assigneeType: "staff",
      assigneeId: actor.id,
      dueAt: null,
    },
    now,
    actor,
  );
}

/** "Forward to a doctor" — the desk's choice counts as full confidence. */
export async function forwardToDoctor(
  caseId: string,
  doctorContactId: string,
  actor: Actor,
  now = Date.now(),
): Promise<CaseRow> {
  const c = await requireCase(caseId);
  const doctor = await getDb()
    .select()
    .from(doctorContacts)
    .where(eq(doctorContacts.id, doctorContactId))
    .get();
  if (!doctor) throw new Error(t("Nie znaleziono lekarza."));
  const contact = await contactOf(c);
  if (!contact) throw new Error(t("Najpierw przypisz sprawę do pacjenta."));
  await deactivateBindings(c.id, now);
  await audit("case.forwarded", c, { doctor: doctor.doctorName }, actor, now);
  const settings = await getCaseSettings();
  const ready = await setCase(
    c,
    { declinedBy: c.declinedBy.filter((d) => d !== doctor.id), agentOff: 0 },
    now,
    actor,
  );
  return routeToDoctor(ready, contact, await patientQuestion(c.id, c.title), settings, now, doctor);
}

export async function closeCase(caseId: string, actor: Actor, now = Date.now()): Promise<CaseRow> {
  return close(await requireCase(caseId), now, actor);
}

/**
 * An unknown or shared number turned out to be this patient: the case and its
 * messages become theirs (the inbox gets them too) and the agent takes its turn.
 */
export async function assignPatient(
  caseId: string,
  contactId: string,
  actor: Actor,
  now = Date.now(),
): Promise<CaseRow> {
  const c = await requireCase(caseId);
  const contact = await getDb().select().from(contacts).where(eq(contacts.id, contactId)).get();
  if (!contact) throw new Error(t("Nie znaleziono pacjenta."));
  const { recordInboundQuietly } = await import("../inbox/inbox.server");
  const messages = (await messagesOf(c.id)).filter(
    (m) => m.direction === "inbound" && m.party === "patient",
  );
  // The patient's words go into their inbox thread, without starting anything again.
  for (const m of messages) {
    if (m.inboxMessageId) continue;
    const res = await recordInboundQuietly({
      contactId,
      channel: m.channel === "email" ? "email" : "sms",
      body: m.body,
      source: m.channel === "email" ? "email" : "sms",
      occurredAt: m.createdAt,
    });
    await getDb()
      .update(caseMessages)
      .set({ inboxMessageId: res.messageId })
      .where(eq(caseMessages.id, m.id));
  }
  await audit("case.assigned", c, { contact: contact.prmId ?? "" }, actor, now);
  const settings = await getCaseSettings();
  const text = messages.map((m) => m.body).join(" ");
  const recs = await recommendationsOf(contactId);
  const cls = classifyMessage(text, {
    hasRecommendations: recs.length > 0,
    simpleMaxChars: settings.simpleMaxChars,
  });
  const assigned = await setCase(
    c,
    {
      contactId,
      category: cls.category,
      topic: cls.topic,
      title: c.category === "unknown_sender" ? caseTitle(text, cls) : c.title,
      fromAddress: "",
      candidates: [],
      awaiting: "",
      status: "new",
    },
    now,
    actor,
  );
  if (assigned.agentOff === 1) return toDesk(assigned, "", now);
  return processCase(assigned, contact, text, cls, settings, now);
}

export async function addRecommendation(
  input: { contactId: string; body: string; doctor?: string; visitId?: string | null },
  actor: Actor,
  now = Date.now(),
): Promise<void> {
  const body = input.body.trim();
  if (!body) throw new Error(t("Zalecenie nie może być puste."));
  await getDb()
    .insert(patientRecommendations)
    .values({
      id: randomUUID(),
      contactId: input.contactId,
      visitId: input.visitId ?? null,
      doctor: (input.doctor ?? "").trim(),
      body: body.slice(0, 2000),
      createdBy: actor.name,
      createdAt: now,
    });
}

export async function deleteRecommendation(id: string): Promise<void> {
  await getDb().delete(patientRecommendations).where(eq(patientRecommendations.id, id));
}

export async function saveDoctorContact(input: {
  doctorName: string;
  phone: string;
  email: string;
  preferredChannel: "sms" | "email";
  smsEnabled: boolean;
  active: boolean;
  substituteId?: string;
}): Promise<void> {
  const name = input.doctorName.trim();
  if (!name) throw new Error(t("Brak nazwiska lekarza."));
  const now = Date.now();
  const values = {
    phone: input.phone.trim(),
    email: input.email.trim(),
    preferredChannel: input.preferredChannel,
    smsEnabled: input.smsEnabled ? 1 : 0,
    active: input.active ? 1 : 0,
    ...(input.substituteId !== undefined ? { substituteId: input.substituteId } : {}),
    updatedAt: now,
  };
  await getDb()
    .insert(doctorContacts)
    .values({ id: randomUUID(), doctorName: name, doctorId: null, createdAt: now, ...values })
    .onConflictDoUpdate({ target: doctorContacts.doctorName, set: values });
}

// ── the clock ───────────────────────────────────────────────────────────────

/**
 * Deadlines. The desk: after `staffMinutes` the next person is told and the
 * patient hears when to expect an answer. A doctor: a reminder, then — after
 * as long again — the desk, and the patient hears the case is in progress.
 * Agent-answered cases close after a quiet day.
 */
export async function runCases(now = Date.now()): Promise<{ escalated: number; closed: number }> {
  const settings = await getCaseSettings();
  if (!settings.enabled) return { escalated: 0, closed: 0 };
  const db = getDb();
  let escalated = 0;
  const due = await db
    .select()
    .from(cases)
    .where(
      and(
        lte(cases.dueAt, now),
        inArray(cases.status, ["new", "pending_approval", "doctor_offered", "doctor_accepted"]),
      ),
    );
  for (const c of due) {
    try {
      if (c.status === "pending_approval" || c.status === "new") {
        if (c.escalationStage > 0 || c.agentOff === 1) continue;
        const next = await nextStaff(c.assigneeId);
        const promise = Math.ceil((now + settings.promiseHours * HOUR) / HOUR) * HOUR;
        const fresh = await setCase(
          c,
          { escalationStage: 1, assigneeType: "staff", assigneeId: next },
          now,
        );
        await audit("case.escalated", c, { to: next ? "next_staff" : "staff" }, AGENT, now);
        await internal(fresh, t("Brak reakcji w terminie — przekazano kolejnej osobie."), now);
        if (c.category !== "unknown_sender" && c.awaiting !== "patient_choice") {
          await sendToPatient(
            fresh,
            T.agentLabel(T.promiseText(c.number, clock(promise))),
            { type: "agent", name: AGENT.name },
            now,
          );
        }
        escalated++;
        continue;
      }
      const doctor = await db
        .select()
        .from(doctorContacts)
        .where(eq(doctorContacts.id, c.assigneeId))
        .get();
      if (c.escalationStage === 0 && doctor) {
        const waiting =
          c.awaiting === "doctor_decision" ? T.doctorReminderDecision() : T.doctorReminderAnswer();
        await sendToDoctor(c, doctor, T.doctorReminder(c.number, waiting), now);
        await setCase(
          c,
          { escalationStage: 1, dueAt: now + Math.min(settings.doctorMinutes, 60) * MIN },
          now,
        );
        await audit("case.escalated", c, { to: "doctor_reminder" }, AGENT, now);
      } else {
        if (doctor) await replyToDoctor(doctor, T.doctorToDesk(c.number));
        // Before the desk: the doctor's substitute, once.
        const sub = doctor ? substituteFor(doctor, c, await allDoctorContacts()) : null;
        const contact = sub ? await contactOf(c) : null;
        if (doctor && sub && contact) {
          await deactivateBindings(c.id, now);
          const passed = await setCase(c, { declinedBy: [...c.declinedBy, doctor.id] }, now);
          await internal(
            passed,
            t(
              "Lekarz ({doctor}) nie odpowiedział w terminie — pytanie idzie do zastępcy: {substitute}.",
              {
                doctor: doctor.doctorName,
                substitute: sub.doctorName,
              },
            ),
            now,
          );
          await routeToDoctor(passed, contact, await patientQuestion(c.id, ""), settings, now, sub);
          await audit("case.escalated", c, { to: "substitute" }, AGENT, now);
          escalated++;
          continue;
        }
        const promise = Math.ceil((now + settings.promiseHours * HOUR) / HOUR) * HOUR;
        await sendToPatient(
          c,
          T.agentLabel(T.inProgressText(c.number, clock(promise))),
          { type: "agent", name: AGENT.name },
          now,
        );
        await toDesk(
          (await loadCaseRow(c.id)) ?? c,
          t("Lekarz ({doctor}) nie odpowiedział w terminie — sprawa wraca do rejestracji.", {
            doctor: c.doctorName,
          }),
          now,
        );
        await audit("case.escalated", c, { to: "staff" }, AGENT, now);
      }
      escalated++;
    } catch (err) {
      console.error("[cases] escalation", c.number, err);
    }
  }

  const quiet = await db
    .select()
    .from(cases)
    .where(
      and(
        eq(cases.status, "agent_answered"),
        lte(cases.lastMessageAt, now - settings.autoCloseHours * HOUR),
      ),
    );
  for (const c of quiet) await close(c, now);
  return { escalated, closed: quiet.length };
}

const STATE_KEY = Symbol.for("prm.cases.clock");
const RUN_EVERY_MS = 30 * 1000;

export async function maybeRunCases(now = Date.now()): Promise<void> {
  const g = globalThis as unknown as Record<symbol, { lastRunAt: number } | undefined>;
  const state = (g[STATE_KEY] ??= { lastRunAt: 0 });
  if (now - state.lastRunAt < RUN_EVERY_MS) return;
  state.lastRunAt = now;
  try {
    await runCases(now);
  } catch (err) {
    console.error(t("[PRM Engine] obsługa spraw nie powiodła się"), err);
  }
}
