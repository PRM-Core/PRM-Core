/**
 * Visit confirmation (2.38.0) and the dashboard's numbers. Own temp database;
 * every SMS goes through a transport registered here, which only remembers —
 * nothing leaves the machine.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { normalizeConfirmSettings, parseConfirmReply } from "./confirm";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prm-confirm-"));
const dbUrl = `file:${path.join(dir, "test.db")}`;
process.env.DATABASE_URL = dbUrl;

const confirm = await import("./confirm.server");
const cases = await import("../cases/engine.server");
const { registerCaseTransport } = await import("../cases/transport.server");
const { recordInboundMessage } = await import("../inbox/inbox.server");
const { loadOverview } = await import("../dashboard/overview.server");
const { getDb } = await import("../db/client.server");
const schema = await import("../db/schema");
const { eq } = await import("drizzle-orm");

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/** 10:00 in Warsaw — inside the sending hours. */
const NOW = Date.parse("2026-12-16T09:00:00Z");

let sent: { to: string; body: string }[] = [];
let failSms = false;

beforeAll(() => {
  const r = spawnSync(process.execPath, ["scripts/migrate.mjs"], {
    env: { ...process.env, DATABASE_URL: dbUrl, MIGRATIONS_DIR: "./src/lib/db/migrations" },
    encoding: "utf8",
  });
  if (r.status !== 0) throw new Error(r.stderr);
  registerCaseTransport({
    id: "test",
    async sendSms({ to, body }) {
      if (failSms) throw new Error("provider down");
      sent.push({ to, body });
      return { providerMessageId: null, from: "+48000000000" };
    },
    async sendEmail() {
      throw new Error("no e-mail in these tests");
    },
  });
});
afterAll(() => registerCaseTransport(null));

beforeEach(async () => {
  const db = getDb();
  for (const table of [
    schema.cases,
    schema.caseMessages,
    schema.contacts,
    schema.contactVisits,
    schema.inboxMessages,
    schema.inboxThreads,
    schema.engineEvents,
    schema.appSettings,
    schema.auditLog,
  ])
    await db.delete(table);
  sent = [];
  failSms = false;
  await confirm.saveConfirmSettings({ enabled: true });
  await cases.saveCaseSettings({ enabled: true });
});

let seq = 0;
async function patient(id: string) {
  seq++;
  await getDb()
    .insert(schema.contacts)
    .values({
      id,
      prmId: `PRM-${id}`,
      firstName: "Jan",
      lastName: "Testowy",
      email: `${id}@example.invalid`,
      phone: `+48 000 ${String(200000 + seq)}`,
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

async function visit(contactId: string, startsAt: number, createdAt = NOW - 20 * DAY) {
  const id = `v-${contactId}-${startsAt}`;
  await getDb().insert(schema.contactVisits).values({
    id,
    contactId,
    externalId: id,
    title: "Konsultacja",
    doctor: "dr Anna Test",
    specialization: "Interna",
    location: "",
    startsAt,
    source: "test",
    systemStatus: "booked",
    createdAt,
  });
  return id;
}

const visitRow = async (id: string) =>
  (await getDb().select().from(schema.contactVisits).where(eq(schema.contactVisits.id, id)))[0];

const reply = (contactId: string, body: string, at = NOW + HOUR) =>
  recordInboundMessage({
    contactId,
    channel: "sms",
    subject: "SMS",
    body,
    source: "sms",
    occurredAt: at,
  });

describe("reading an answer", () => {
  test("digits and words", () => {
    expect(parseConfirmReply("1")).toBe("confirm");
    expect(parseConfirmReply("2.")).toBe("change");
    expect(parseConfirmReply("3")).toBe("cancel");
    expect(parseConfirmReply("Tak, będę")).toBe("confirm");
    expect(parseConfirmReply("Potwierdzam")).toBe("confirm");
    expect(parseConfirmReply("Odwołuję")).toBe("cancel");
    expect(parseConfirmReply("Spóźnię się 10 minut")).toBe("late");
    expect(parseConfirmReply("Czy da się później?")).toBe("change");
    expect(parseConfirmReply("Nie dam rady w piątek, przełóżmy")).toBe("change");
    expect(parseConfirmReply("Nie przyjdę")).toBe("cancel");
    expect(parseConfirmReply("Yes, I'll be there")).toBe("confirm");
    expect(parseConfirmReply("I need to cancel")).toBe("cancel");
  });

  test("a question is not an answer", () => {
    expect(parseConfirmReply("Tak, ale czy mam wziąć skierowanie?")).toBeNull();
    expect(parseConfirmReply("Gdzie jest parking")).toBeNull();
    expect(parseConfirmReply("")).toBeNull();
  });

  test("settings are normalised; the repeat is never earlier than the first request", () => {
    const s = normalizeConfirmSettings({ enabled: true, firstHours: 48, repeatHours: 100 });
    expect(s.repeatHours).toBe(48);
    expect(normalizeConfirmSettings({ sendHours: { from: "25:00", to: "x" } }).sendHours).toEqual({
      from: "08:00",
      to: "20:00",
    });
  });
});

describe("asking", () => {
  test("72 h before: the request; too far ahead or booked a moment ago: nothing", async () => {
    await patient("a1");
    const soon = await visit("a1", NOW + 60 * HOUR);
    await patient("a2");
    const far = await visit("a2", NOW + 100 * HOUR);
    await patient("a3");
    const fresh = await visit("a3", NOW + 20 * HOUR, NOW - 2 * HOUR);
    expect(await confirm.runConfirmations(NOW)).toBe(1);
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toContain("Odpisz 1, aby potwierdzić, 2, aby zmienić termin, lub 3");
    expect((await visitRow(soon)).confirmStatus).toBe("asked");
    expect((await visitRow(far)).confirmStatus).toBe("");
    expect((await visitRow(fresh)).confirmStatus).toBe("");
    // Run again: nobody is asked twice.
    expect(await confirm.runConfirmations(NOW + 10 * MIN)).toBe(0);
  });

  test("off, or outside the sending hours: nothing goes", async () => {
    await patient("b1");
    await visit("b1", NOW + 30 * HOUR);
    await confirm.saveConfirmSettings({ enabled: false });
    expect(await confirm.runConfirmations(NOW)).toBe(0);
    await confirm.saveConfirmSettings({ enabled: true });
    // 23:00 in Warsaw.
    expect(await confirm.runConfirmations(Date.parse("2026-12-16T22:00:00Z"))).toBe(0);
    expect(sent).toHaveLength(0);
  });

  test("silence: one repeat 24 h before — and the visit stays booked", async () => {
    await patient("c1");
    const v = await visit("c1", NOW + 70 * HOUR);
    await confirm.runConfirmations(NOW);
    expect(await confirm.runConfirmations(NOW + 30 * HOUR)).toBe(0);
    expect(await confirm.runConfirmations(NOW + 48 * HOUR)).toBe(1);
    expect(sent.at(-1)!.body).toContain("Jutro wizyta");
    expect(await confirm.runConfirmations(NOW + 49 * HOUR)).toBe(0);
    const row = await visitRow(v);
    expect(row.confirmStatus).toBe("asked");
    expect(row.systemStatus).toBe("booked");
  });

  test("an SMS that does not go out is 'failed', not 'no answer'", async () => {
    await patient("d1");
    const v = await visit("d1", NOW + 30 * HOUR);
    failSms = true;
    await confirm.runConfirmations(NOW);
    expect((await visitRow(v)).confirmStatus).toBe("failed");
  });
});

describe("answers", () => {
  test("1: confirmed, a thank-you, nothing for the desk", async () => {
    await patient("e1");
    const v = await visit("e1", NOW + 30 * HOUR);
    await confirm.runConfirmations(NOW);
    const res = await reply("e1", "1");
    expect((await visitRow(v)).confirmStatus).toBe("confirmed");
    expect(sent.at(-1)!.body).toContain("wizyta potwierdzona");
    expect(await getDb().select().from(schema.cases)).toHaveLength(0);
    const msg = (
      await getDb()
        .select()
        .from(schema.inboxMessages)
        .where(eq(schema.inboxMessages.id, res.messageId))
    )[0];
    expect(msg.readAt).not.toBeNull();
  });

  test("a change: the patient hears the visit stands, the desk gets a case, the visit stays booked", async () => {
    await patient("f1");
    const v = await visit("f1", NOW + 30 * HOUR);
    await confirm.runConfirmations(NOW);
    await reply("f1", "Nie dam rady w piątek, przełóżmy na inny termin");
    const row = await visitRow(v);
    expect(row.confirmStatus).toBe("change");
    expect(row.systemStatus).toBe("booked");
    expect(sent.at(-1)!.body).toContain("pozostaje aktualna");
    const [c] = await getDb().select().from(schema.cases);
    expect(c).toMatchObject({
      title: "Prośba o zmianę terminu",
      status: "pending_approval",
      visitId: v,
    });
  });

  test("3: a case; the desk cancels the visit, the patient is told, the case closes", async () => {
    await patient("g1");
    const v = await visit("g1", NOW + 30 * HOUR);
    await confirm.runConfirmations(NOW);
    await reply("g1", "3");
    expect((await visitRow(v)).systemStatus).toBe("booked");
    const [c] = await getDb().select().from(schema.cases);
    expect(c.title).toBe("Prośba o odwołanie wizyty");
    const detail = await (await import("../cases/views.server")).loadCase(c.id);
    expect(detail?.canCancelVisit).toBe(true);
    await cases.cancelVisitFromCase(c.id, { id: "u1", name: "Rejestracja" }, NOW + 2 * HOUR);
    expect((await visitRow(v)).systemStatus).toBe("cancelled");
    expect(sent.at(-1)!.body).toContain("Potwierdzamy odwołanie");
    expect((await getDb().select().from(schema.cases))[0].status).toBe("closed");
  });

  test("late: the desk is told", async () => {
    await patient("h1");
    const v = await visit("h1", NOW + 30 * HOUR);
    await confirm.runConfirmations(NOW);
    await reply("h1", "Spóźnię się ok. 15 minut");
    expect((await visitRow(v)).confirmStatus).toBe("late");
    expect((await getDb().select().from(schema.cases))[0].title).toBe("Pacjent się spóźni");
  });

  test("a question goes on to the cases as usual", async () => {
    await patient("i1");
    const v = await visit("i1", NOW + 30 * HOUR);
    await confirm.runConfirmations(NOW);
    await reply("i1", "Tak, ale czy mam wziąć skierowanie?");
    expect((await visitRow(v)).confirmStatus).toBe("asked");
    const [c] = await getDb().select().from(schema.cases);
    expect(c.title).not.toBe("Prośba o zmianę terminu");
  });

  test("a '1' from somebody who was never asked is not taken as a confirmation", async () => {
    await patient("j1");
    const v = await visit("j1", NOW + 30 * HOUR);
    const out = await confirm.handleConfirmReply({
      contactId: "j1",
      body: "1",
      channel: "sms",
      inboxMessageId: null,
      at: NOW,
    });
    expect(out.handled).toBe(false);
    expect((await visitRow(v)).confirmStatus).toBe("");
  });
});

describe("the dashboard", () => {
  test("confirmations, today and tomorrow, patients", async () => {
    for (const id of ["k1", "k2", "k3", "k4"]) await patient(id);
    await visit("k1", NOW + 5 * HOUR); // today
    await visit("k2", NOW + 30 * HOUR); // tomorrow
    await visit("k3", NOW + 26 * HOUR); // tomorrow
    await visit("k4", NOW + 60 * HOUR);
    await confirm.runConfirmations(NOW);
    await reply("k2", "1");
    await reply("k3", "3");
    const o = await loadOverview(NOW + 2 * HOUR, {
      confirmEnabled: true,
      queueEnabled: false,
      casesEnabled: true,
    });
    expect(o.confirm.asked).toBe(4);
    expect(o.confirm.byStatus).toMatchObject({ confirmed: 1, cancel: 1, asked: 2 });
    expect(o.confirm.confirmRate).toBeCloseTo(0.25);
    expect(o.plan[0]).toMatchObject({ day: "today", visits: 1, waiting: 1 });
    expect(o.plan[1]).toMatchObject({ day: "tomorrow", visits: 2, confirmed: 1, needsAction: 1 });
    expect(o.confirmActions).toBe(1);
    expect(o.patients.total).toBe(4);
    expect(o.patients.withUpcomingVisit).toBe(4);
    expect(o.questions.byCategory.organizational).toBeGreaterThanOrEqual(1);
  });
});
