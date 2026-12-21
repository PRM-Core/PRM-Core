/**
 * Cases against the twelve demo scenarios of the specification (the numbers
 * in the test names are the scenarios'). Own temp database; every SMS and
 * e-mail goes through a transport registered here, which only remembers —
 * nothing leaves the machine.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prm-cases-"));
const dbUrl = `file:${path.join(dir, "test.db")}`;
process.env.DATABASE_URL = dbUrl;

const engine = await import("./engine.server");
const { registerCaseTransport } = await import("./transport.server");
const { recordInboundMessage } = await import("../inbox/inbox.server");
const { getDb } = await import("../db/client.server");
const schema = await import("../db/schema");
const {
  appSettings,
  auditLog,
  caseMessages,
  cases,
  contacts,
  contactVisits,
  doctorContacts,
  engineEvents,
  inboxMessages,
  inboxThreads,
  knowledgeEntries,
  patientRecommendations,
  relayBindings,
} = schema;
const { eq } = await import("drizzle-orm");

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const NOW = Date.parse("2026-12-16T09:00:00Z");
const DOCTOR = "dr Jan Kowalski";
const DOCTOR_PHONE = "+48 600 700 800";
const OTHER = "lek. Ewa Nowak";
const OTHER_PHONE = "+48 600 700 900";

interface Sent {
  kind: "sms" | "email";
  to: string;
  body: string;
  from?: string | null;
}
let sent: Sent[] = [];

beforeAll(() => {
  const r = spawnSync(process.execPath, ["scripts/migrate.mjs"], {
    env: { ...process.env, DATABASE_URL: dbUrl, MIGRATIONS_DIR: "./src/lib/db/migrations" },
    encoding: "utf8",
  });
  if (r.status !== 0) throw new Error(r.stderr);
  registerCaseTransport({
    id: "test",
    async sendSms({ to, body, from }) {
      sent.push({ kind: "sms", to, body, from });
      return { providerMessageId: null, from: from ?? "+48000000000" };
    },
    async sendEmail({ to, body }) {
      sent.push({ kind: "email", to, body });
      return { providerMessageId: null, from: "clinic@example.invalid" };
    },
  });
});
afterAll(() => registerCaseTransport(null));

let seq = 0;
async function patient(
  id: string,
  over: { firstName?: string; lastName?: string; phone?: string } = {},
) {
  seq++;
  await getDb()
    .insert(contacts)
    .values({
      id,
      prmId: `PRM-${id}`,
      firstName: over.firstName ?? "Anna",
      lastName: over.lastName ?? "Kwiatkowska",
      email: `${id}@example.invalid`,
      phone: over.phone ?? `+48 000 ${String(100000 + seq)}`,
      pesel: "",
      segments: [],
      tags: [],
      source: "test",
      medium: "",
      campaign: "",
      createdAt: "2025-01-01",
      status: "patient",
      customFields: {},
    });
}

async function visit(contactId: string, startsAt: number, doctor = DOCTOR, status = "completed") {
  await getDb()
    .insert(contactVisits)
    .values({
      id: `v-${contactId}-${startsAt}`,
      contactId,
      externalId: `v-${contactId}-${startsAt}`,
      title: "Zabieg kolana",
      doctor,
      specialization: "Ortopedia",
      location: "Filia Centrum",
      startsAt,
      source: "test",
      systemStatus: status,
      createdAt: NOW - 30 * DAY,
      priceGrosze: 30000,
      systemVisitId: null,
      stateEventSent: "",
    });
}

async function message(contactId: string, body: string, at = NOW) {
  return recordInboundMessage({
    contactId,
    channel: "sms",
    subject: "SMS",
    body,
    source: "sms",
    occurredAt: at,
  });
}

const doctorSays = (body: string, at = NOW, phone = DOCTOR_PHONE) =>
  engine.routeInbound({ channel: "sms", from: phone, body, at });

async function caseOf(contactId: string) {
  return getDb().select().from(cases).where(eq(cases.contactId, contactId));
}
const messagesOf = (caseId: string) =>
  getDb().select().from(caseMessages).where(eq(caseMessages.caseId, caseId));
const toPatient = (phoneTail: string) =>
  sent.filter((s) => s.to.replace(/\D/g, "").endsWith(phoneTail));
const toDoctor = () => sent.filter((s) => s.to === DOCTOR_PHONE);

beforeEach(async () => {
  const db = getDb();
  for (const table of [
    cases,
    caseMessages,
    relayBindings,
    patientRecommendations,
    contacts,
    contactVisits,
    inboxMessages,
    inboxThreads,
    engineEvents,
    knowledgeEntries,
    doctorContacts,
    auditLog,
    appSettings,
  ])
    await db.delete(table);
  sent = [];
  await engine.saveCaseSettings({ enabled: true, medicalViaEncryptedEmail: false });
  await engine.saveDoctorContact({
    doctorName: DOCTOR,
    phone: DOCTOR_PHONE,
    email: "j.kowalski@example.invalid",
    preferredChannel: "sms",
    smsEnabled: true,
    active: true,
  });
  await engine.saveDoctorContact({
    doctorName: OTHER,
    phone: OTHER_PHONE,
    email: "",
    preferredChannel: "sms",
    smsEnabled: true,
    active: true,
  });
  await db.insert(knowledgeEntries).values({
    id: "k1",
    title: "Godziny otwarcia",
    content: "Filia Centrum: poniedziałek–piątek 8:00–20:00, sobota 8:00–14:00.",
    createdAt: NOW,
    updatedAt: NOW,
  });
});

const STAFF = { id: "u-desk", name: "Ewa z rejestracji" };

describe("the agent", () => {
  test("1 — opening hours: the agent answers itself; the case is in the list and on the patient's card", async () => {
    await patient("p1");
    await message("p1", "Dzień dobry, do której jesteście dziś otwarci?");
    const [c] = await caseOf("p1");
    expect(c).toMatchObject({
      category: "organizational",
      topic: "hours",
      status: "agent_answered",
    });
    expect(c.title).toBe("Godziny otwarcia");
    const reply = toPatient(String(100000 + seq).slice(-6));
    expect(reply).toHaveLength(1);
    expect(reply[0].body).toContain("8:00–20:00");
    expect(reply[0].body.startsWith("Wiadomość automatyczna:")).toBe(true);
    // Nothing for the automations: the case answered.
    expect(await getDb().select().from(engineEvents)).toHaveLength(0);
    const list = await (await import("./views.server")).listCases({});
    expect(list.map((x) => x.number)).toContain(c.number);
    const card = await (await import("./views.server")).casesForContact("p1");
    expect(card[0].messages.map((m) => m.authorType)).toEqual(["patient", "agent"]);
  });

  test("2 — an unusual change: a draft, the desk approves, the patient gets it signed 'Rejestracja'", async () => {
    await patient("p2");
    await message(
      "p2",
      "Czy mogłabym przyjść z córką i jednocześnie zapisać mamę na wizytę u innego lekarza tego samego dnia?",
    );
    const [c] = await caseOf("p2");
    expect(c.status).toBe("pending_approval");
    expect(c.dueAt).toBe(NOW + 15 * MIN);
    expect(sent).toHaveLength(0);
    const pending = await (await import("./views.server")).pendingCaseCount();
    expect(pending).toBe(1);
    await engine.approveDraft(c.id, STAFF, null, NOW + 5 * MIN);
    expect(sent).toHaveLength(1);
    expect(sent[0].body.startsWith("Rejestracja:")).toBe(true);
    const after = (await caseOf("p2"))[0];
    expect(after.status).toBe("closed");
    const out = (await messagesOf(c.id)).find((m) => m.status === "sent" && m.party === "patient");
    expect(out?.approvedByName).toBe(STAFF.name);
  });

  test("3 — the desk corrects the draft: the corrected text goes, and the history shows who changed it", async () => {
    await patient("p3");
    await message("p3", "Gdzie jest parking i ile kosztuje wizyta?");
    const [c] = await caseOf("p3");
    await engine.approveDraft(
      c.id,
      STAFF,
      "Parking jest za budynkiem, wizyta kosztuje 200 zł.",
      NOW + MIN,
    );
    expect(sent[0].body).toBe("Rejestracja: Parking jest za budynkiem, wizyta kosztuje 200 zł.");
    const all = await messagesOf(c.id);
    const original = all.find((m) => m.status === "draft");
    const corrected = all.find((m) => m.status === "sent" && m.party === "patient");
    expect(original?.replacedAt).not.toBeNull();
    expect(corrected).toMatchObject({
      authorType: "staff",
      editedFrom: original?.id,
      approvedByName: STAFF.name,
    });
    const trail = await getDb().select().from(auditLog).where(eq(auditLog.action, "case.edited"));
    expect(trail[0].actorName).toBe(STAFF.name);
  });

  test("12 — a second topic during an open case starts a second case", async () => {
    await patient("p12");
    await visit("p12", NOW - 5 * DAY);
    await message("p12", "Czy mogę zdjąć opatrunek dzień później?");
    await message("p12", "A do której jesteście otwarci w sobotę?", NOW + 2 * MIN);
    const list = await caseOf("p12");
    expect(list).toHaveLength(2);
    expect(list.map((c) => c.category).sort()).toEqual(["medical", "organizational"]);
    // "Thanks" continues the last one and needs nobody.
    await message("p12", "Dziękuję!", NOW + 4 * MIN);
    expect(await caseOf("p12")).toHaveLength(2);
  });

  test("10 — chest pain: at once the 112 text and an alert for the staff", async () => {
    await patient("p10");
    await message("p10", "Od godziny bardzo boli mnie w klatce piersiowej i drętwieje ręka");
    const [c] = await caseOf("p10");
    expect(c.category).toBe("alarm");
    expect(c.status).toBe("pending_approval");
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toContain("112");
    expect(sent.filter((s) => s.to === DOCTOR_PHONE)).toHaveLength(0);
  });

  test("9 — an unknown number: a request to verify, nothing medical, a task for the desk", async () => {
    const out = await engine.routeInbound({
      channel: "sms",
      from: "+48 555 444 333",
      body: "Czy wyniki morfologii są już gotowe? Jaki mam hemoglobinę?",
      at: NOW,
    });
    expect(out).toBe("handled");
    const [c] = await getDb().select().from(cases);
    expect(c).toMatchObject({
      category: "unknown_sender",
      contactId: null,
      status: "pending_approval",
    });
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toContain("nie rozpoznajemy");
    expect(sent[0].body.toLowerCase()).not.toContain("morfolog");
    expect(sent[0].body.toLowerCase()).not.toContain("hemoglob");
    // The desk finds the patient: the case becomes theirs and goes on.
    await patient("p9", { phone: "+48 555 444 333" });
    await visit("p9", NOW - 3 * DAY);
    await engine.assignPatient(c.id, "p9", STAFF, NOW + 10 * MIN);
    const after = (await caseOf("p9"))[0];
    expect(after.category).toBe("medical");
    expect(after.status).toBe("doctor_offered");
  });

  test("one number, two patients: the agent asks whom it is about, and the answer settles it", async () => {
    await patient("mum", { firstName: "Joanna", phone: "+48 511 222 333" });
    await patient("kid", { firstName: "Kacper", phone: "+48 511 222 333" });
    await engine.routeInbound({
      channel: "sms",
      from: "+48511222333",
      body: "Do której jesteście otwarci?",
      at: NOW,
    });
    expect(sent[0].body).toContain("1 — Joanna");
    expect(sent[0].body).toContain("2 — Kacper");
    await engine.routeInbound({ channel: "sms", from: "+48511222333", body: "2", at: NOW + MIN });
    const [c] = await caseOf("kid");
    expect(c.status).toBe("agent_answered");
    expect(sent[1].body).toContain("8:00–20:00");
  });
});

describe("the doctor", () => {
  async function medicalCase(
    id: string,
    body = "Czy mogę zdjąć opatrunek dzień później niż było zalecone?",
  ) {
    await patient(id, { firstName: "Anna", lastName: "Kwiatkowska" });
    await visit(id, NOW - 4 * DAY);
    await getDb()
      .insert(patientRecommendations)
      .values({
        id: `r-${id}`,
        contactId: id,
        visitId: null,
        doctor: DOCTOR,
        body: "Opatrunek zmieniać co 2 dni, po 5 dniach można go zdjąć.",
        createdBy: "test",
        createdAt: NOW - 4 * DAY,
      });
    await message(id, body);
    return (await caseOf(id))[0];
  }

  test("4 — header, 1, question and draft, OK: the patient gets the doctor's answer", async () => {
    const c = await medicalCase("p4");
    expect(c).toMatchObject({ category: "medical", status: "doctor_offered", doctorName: DOCTOR });
    expect(c.routingConfidence).toBeCloseTo(0.85);
    const header = toDoctor()[0].body;
    expect(c.title.endsWith("?")).toBe(true);
    expect(header).toBe(
      // The title is the patient's question: no full stop after its "?".
      `Sprawa #${c.number}: ${c.title} Anna K., wizyta 12.12. Odpisz: 1 = odpisuję, 2 = nie mój pacjent, 3 = do rejestracji.`,
    );
    // The header says nothing medical about the patient beyond the title.
    expect(header).not.toContain("Kwiatkowska");

    await doctorSays("1", NOW + 10 * MIN);
    const question = toDoctor()[1].body;
    expect(question).toContain("Proponowana odpowiedź");
    expect(question).toContain("po 5 dniach można go zdjąć");
    expect((await caseOf("p4"))[0].status).toBe("doctor_accepted");

    await doctorSays("OK", NOW + 20 * MIN);
    const answer = sent.find((s) => s.body.startsWith(`Odpowiedź lekarza (${DOCTOR})`));
    expect(answer).toBeDefined();
    const after = (await caseOf("p4"))[0];
    expect(after.status).toBe("closed");
    const out = (await messagesOf(c.id)).find((m) => m.status === "sent" && m.party === "patient");
    expect(out?.authorType).toBe("doctor");
    expect(out?.note).toContain("zatwierdzony przez lekarza");
  });

  test("5 — the doctor answers 2: the case goes to the desk, the refusal is kept", async () => {
    const c = await medicalCase("p5");
    await doctorSays("2", NOW + 5 * MIN);
    const after = (await caseOf("p5"))[0];
    expect(after.status).toBe("pending_approval");
    expect(after.declinedBy).toHaveLength(1);
    const trail = await getDb()
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, "case.forwarded"));
    expect(trail.some((a) => a.detail.declinedBy === DOCTOR)).toBe(true);
    // The desk can still send it to another doctor.
    const other = (await getDb().select().from(doctorContacts)).find(
      (d) => d.doctorName === OTHER,
    )!;
    await engine.forwardToDoctor(c.id, other.id, STAFF, NOW + 10 * MIN);
    expect(sent.some((s) => s.to === OTHER_PHONE && s.body.startsWith(`Sprawa #${c.number}`))).toBe(
      true,
    );
  });

  test("6 — two open cases and no number: the doctor is asked which; with the number it works", async () => {
    const a = await medicalCase("p6a");
    await patient("p6b", { firstName: "Marek", lastName: "Zieliński" });
    await visit("p6b", NOW - 2 * DAY);
    await message("p6b", "Czy po zabiegu mogę brać prysznic?", NOW + MIN);
    const b = (await caseOf("p6b"))[0];
    expect(b.status).toBe("doctor_offered");

    const before = sent.length;
    await doctorSays("1", NOW + 5 * MIN);
    const ask = sent.slice(before);
    expect(ask).toHaveLength(1);
    expect(ask[0].body).toContain(`#${a.number}`);
    expect(ask[0].body).toContain(`#${b.number}`);
    expect((await caseOf("p6a"))[0].status).toBe("doctor_offered");
    expect((await caseOf("p6b"))[0].status).toBe("doctor_offered");

    await doctorSays(`${b.number} 1`, NOW + 6 * MIN);
    expect((await caseOf("p6b"))[0].status).toBe("doctor_accepted");
    expect((await caseOf("p6a"))[0].status).toBe("doctor_offered");
  });

  test("7 — a medicine the case never mentions: the doctor must confirm before the patient gets it", async () => {
    const c = await medicalCase("p7");
    await doctorSays("1", NOW + 5 * MIN);
    await doctorSays("Proszę brać Ketonal 100 mg 2x dziennie przez 3 dni.", NOW + 10 * MIN);
    const confirm = toDoctor().at(-1)!.body;
    expect(confirm).toBe(
      `Czy na pewno do Anna K. (sprawa #${c.number})? Odpowiedź wymienia: Ketonal. Odpisz TAK.`,
    );
    expect(sent.some((s) => s.body.includes("Ketonal") && s.to !== DOCTOR_PHONE)).toBe(false);
    await doctorSays("TAK", NOW + 12 * MIN);
    const answer = sent.find((s) => s.to !== DOCTOR_PHONE && s.body.includes("Ketonal"));
    expect(answer?.body.startsWith(`Odpowiedź lekarza (${DOCTOR})`)).toBe(true);
    expect((await caseOf("p7"))[0].status).toBe("closed");
  });

  test("8 — the doctor is silent: a reminder, then the desk; the patient hears the case is in progress", async () => {
    const c = await medicalCase("p8");
    await engine.runCases(NOW + 4 * HOUR + MIN);
    expect(toDoctor().at(-1)!.body).toContain("Przypomnienie");
    expect((await caseOf("p8"))[0].status).toBe("doctor_offered");
    await engine.runCases(NOW + 5 * HOUR + 2 * MIN);
    const after = (await caseOf("p8"))[0];
    expect(after.status).toBe("pending_approval");
    expect(after.assigneeType).toBe("staff");
    const patientSms = sent.filter((s) => s.to !== DOCTOR_PHONE);
    expect(patientSms.at(-1)!.body).toContain(`sprawa #${c.number} jest w toku`);
    // A late "1" no longer reaches the case.
    await doctorSays("1", NOW + 6 * HOUR);
    expect((await caseOf("p8"))[0].status).toBe("pending_approval");
  });

  test("the desk is silent: the next person is told and the patient gets a time", async () => {
    await patient("pd");
    await message(
      "pd",
      "Czy mogłabym przyjść z córką i jednocześnie zapisać mamę na wizytę u innego lekarza tego samego dnia?",
    );
    await engine.runCases(NOW + 16 * MIN);
    const [c] = await caseOf("pd");
    expect(c.escalationStage).toBe(1);
    expect(sent.at(-1)!.body).toMatch(/odpowiemy do godz\. \d\d:\d\d/);
  });

  test("high confidence, the handshake skipped: header and question in one, 2 still works", async () => {
    await engine.saveCaseSettings({ skipHandshakeAboveConfidence: 0.8 });
    const c = await medicalCase("ps");
    expect(toDoctor()).toHaveLength(1);
    expect(toDoctor()[0].body).toContain("Pytanie:");
    expect(toDoctor()[0].body).toContain("2 = nie mój pacjent");
    await doctorSays("Tak, można zdjąć opatrunek dzień później.", NOW + 5 * MIN);
    expect((await caseOf("ps"))[0].status).toBe("closed");
    expect(
      sent.some(
        (s) => s.to !== DOCTOR_PHONE && s.body.includes("można zdjąć opatrunek dzień później"),
      ),
    ).toBe(true);
    expect(c.number).toBeGreaterThan(1000);
  });

  test("medical answers not by SMS: the patient is told, the desk delivers it", async () => {
    await engine.saveCaseSettings({ medicalViaEncryptedEmail: true });
    await medicalCase("pe");
    await doctorSays("1", NOW + 5 * MIN);
    await doctorSays("OK", NOW + 6 * MIN);
    const after = (await caseOf("pe"))[0];
    expect(after.status).toBe("pending_approval");
    const patientSms = sent.filter((s) => s.to !== DOCTOR_PHONE);
    expect(patientSms.at(-1)!.body).toContain("bezpiecznym kanałem");
    expect(patientSms.some((s) => s.body.includes("po 5 dniach"))).toBe(false);
  });
});

describe("privacy", () => {
  test("11 — no doctor's contact to a patient, no patient's to a doctor — even when someone writes it", async () => {
    await patient("p11", { phone: "+48 512 345 678" });
    await visit("p11", NOW - 2 * DAY);
    await message("p11", "Boli mnie kolano, proszę o kontakt pod 512 345 678");
    const c = (await caseOf("p11"))[0];
    // The header is fine; the question (with the patient's number) is stopped.
    await doctorSays("1", NOW + 5 * MIN);
    expect(toDoctor().some((s) => s.body.includes("512 345 678"))).toBe(false);
    const blocked = await getDb()
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, "case.blocked"));
    expect(blocked.length).toBeGreaterThan(0);

    // A doctor who writes their own number: the answer does not reach the patient.
    const p = await patient("p11b").then(() => "p11b");
    await visit(p, NOW - 2 * DAY);
    await message(p, "Czy mogę ćwiczyć po zabiegu?", NOW + 20 * MIN);
    const c2 = (await caseOf(p))[0];
    await doctorSays(`${c2.number} 1`, NOW + 25 * MIN);
    await doctorSays(`${c2.number} Proszę zadzwonić do mnie: 600 700 800`, NOW + 30 * MIN);
    const doctorKey = "600700800";
    const toPatients = sent.filter((s) => s.to !== DOCTOR_PHONE && s.to !== OTHER_PHONE);
    expect(toPatients.some((s) => s.body.replace(/\D/g, "").includes(doctorKey))).toBe(false);
    expect((await caseOf(p))[0].status).toBe("pending_approval");

    // And across everything that went out in this test:
    const patientKeys = ["512345678"];
    for (const s of sent.filter((x) => x.to === DOCTOR_PHONE || x.to === OTHER_PHONE))
      for (const k of patientKeys) expect(s.body.replace(/\D/g, "").includes(k)).toBe(false);
    expect(c.number).toBeLessThan(c2.number);
  });

  test("every disclosure to a doctor and every send is in the audit trail", async () => {
    await patient("pa");
    await visit("pa", NOW - 2 * DAY);
    await message("pa", "Czy mogę zdjąć szwy w domu?");
    await doctorSays("1", NOW + 5 * MIN);
    const actions = (await getDb().select().from(auditLog)).map((a) => a.action);
    expect(actions).toContain("case.created");
    expect(actions).toContain("case.disclosed");
    expect(actions.filter((a) => a === "case.disclosed").length).toBe(2);
  });
});

test("off: nothing changes for the inbox and the automations", async () => {
  await engine.saveCaseSettings({ enabled: false });
  await patient("off");
  await message("off", "Do której jesteście otwarci?");
  expect(await getDb().select().from(cases)).toHaveLength(0);
  expect(await getDb().select().from(engineEvents)).toHaveLength(1);
  expect(sent).toHaveLength(0);
  expect(
    await engine.routeInbound({ channel: "sms", from: DOCTOR_PHONE, body: "1", at: NOW }),
  ).toBe("off");
});

describe("2.38.0 — substitutes and the emergency number", () => {
  async function withSubstitute() {
    const other = (await getDb().select().from(doctorContacts)).find(
      (d) => d.doctorName === OTHER,
    )!;
    await engine.saveDoctorContact({
      doctorName: DOCTOR,
      phone: DOCTOR_PHONE,
      email: "j.kowalski@example.invalid",
      preferredChannel: "sms",
      smsEnabled: true,
      active: true,
      substituteId: other.id,
    });
  }
  async function medical(id: string) {
    await patient(id);
    await visit(id, NOW - 4 * DAY);
    await message(id, "Czy po zabiegu kolana mogę wziąć prysznic i zmoczyć ranę?");
    return (await caseOf(id))[0];
  }

  test("the doctor declines: the substitute gets the question, not the desk", async () => {
    await withSubstitute();
    const c = await medical("s1");
    expect(c.status).toBe("doctor_offered");
    await doctorSays("2", NOW + 5 * MIN);
    const after = (await caseOf("s1"))[0];
    expect(after.status).toBe("doctor_offered");
    expect(after.doctorName).toBe(OTHER);
    expect(sent.some((s) => s.to === OTHER_PHONE && s.body.startsWith(`Sprawa #${c.number}`))).toBe(
      true,
    );
    const notes = (await messagesOf(c.id)).filter((m) => m.direction === "internal");
    expect(notes.some((m) => m.body.includes("zastępcy"))).toBe(true);
    // The substitute declines too: now the desk.
    await doctorSays("2", NOW + 10 * MIN, OTHER_PHONE);
    expect((await caseOf("s1"))[0].status).toBe("pending_approval");
  });

  test("the doctor is silent past the reminder: the substitute before the desk", async () => {
    await withSubstitute();
    const c = await medical("s2");
    await engine.runCases(NOW + 4 * HOUR + MIN);
    await engine.runCases(NOW + 5 * HOUR + 2 * MIN);
    const after = (await caseOf("s2"))[0];
    expect(after.status).toBe("doctor_offered");
    expect(after.assigneeType).toBe("doctor");
    expect(after.doctorName).toBe(OTHER);
    expect(sent.some((s) => s.to === OTHER_PHONE && s.body.startsWith(`Sprawa #${c.number}`))).toBe(
      true,
    );
  });

  test("no substitute set: the desk, as before", async () => {
    await medical("s3");
    await doctorSays("2", NOW + 5 * MIN);
    expect((await caseOf("s3"))[0].status).toBe("pending_approval");
    expect(sent.some((s) => s.to === OTHER_PHONE)).toBe(false);
  });

  test("the emergency number follows the clinic's setting (911 for a US clinic)", async () => {
    await engine.saveCaseSettings({ emergencyNumber: "911" });
    await patient("s4");
    await message("s4", "Od godziny bardzo boli mnie w klatce piersiowej i drętwieje ręka");
    expect(sent[0].body).toContain("911");
    expect(sent[0].body).not.toContain("112");
  });
});
