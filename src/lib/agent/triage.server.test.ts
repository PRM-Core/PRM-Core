/**
 * Triage against the database and a fake model: own temp DB, `fetch`
 * replaced, no network. The rules answer with the AI off; with a model the
 * patient's name must not leave the process; a malformed answer falls back.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prm-triage-"));
const dbUrl = `file:${path.join(dir, "test.db")}`;
process.env.DATABASE_URL = dbUrl;

const { triageThread, triageDueThreads, correctTriage } = await import("./triage.server");
const { recordInboundMessage, recordOutboundMessage } = await import("../inbox/inbox.server");
const { getDb } = await import("../db/client.server");
const {
  agentDirections,
  agentExamples,
  contacts,
  contactVisits,
  engineLog,
  inboxMessages,
  inboxThreads,
  users,
} = await import("../db/schema");
const { eq } = await import("drizzle-orm");

const realFetch = globalThis.fetch;
let reply = "";
let sent: string[] = [];

beforeAll(() => {
  const r = spawnSync(process.execPath, ["scripts/migrate.mjs"], {
    env: { ...process.env, DATABASE_URL: dbUrl, MIGRATIONS_DIR: "./src/lib/db/migrations" },
    encoding: "utf8",
  });
  if (r.status !== 0) throw new Error(r.stderr);
});
beforeEach(async () => {
  process.env.DATABASE_URL = dbUrl;
  process.env.PRM_AI_MODE = "off";
  process.env.PRM_AI_LOCAL_URL = "http://127.0.0.1:11434/v1";
  process.env.PRM_AI_LOCAL_MODEL = "bielik";
  sent = [];
  globalThis.fetch = (async (_u: string | URL, init: RequestInit) => {
    sent.push(String(init.body));
    return Response.json({
      choices: [{ message: { content: reply }, finish_reason: "stop" }],
      usage: { prompt_tokens: 10, completion_tokens: 10 },
    });
  }) as unknown as typeof fetch;
  const db = getDb();
  for (const t of [
    agentDirections,
    agentExamples,
    contacts,
    contactVisits,
    engineLog,
    inboxMessages,
    inboxThreads,
    users,
  ])
    await db.delete(t);
  await db.insert(agentDirections).values({
    key: "triage_by_model",
    status: "enabled",
    proposedAt: 0,
    updatedAt: 0,
  });
  await db.insert(contacts).values({
    id: "c1",
    prmId: "PRM-1",
    firstName: "Anna",
    lastName: "Kowalska",
    email: "anna@example.invalid",
    phone: "+48000100200",
    segments: [],
    tags: [],
    source: "test",
    medium: "",
    campaign: "",
    createdAt: "2025-01-01",
    status: "patient",
    customFields: {},
  });
});
afterAll(() => {
  globalThis.fetch = realFetch;
});

async function inbound(body: string, at: number) {
  return recordInboundMessage({
    contactId: "c1",
    channel: "sms",
    body,
    source: "sms",
    occurredAt: at,
  });
}
const NOW = Date.parse("2026-10-13T10:00:00Z");

describe("triageThread", () => {
  test("AI off: the rules answer and the thread carries it", async () => {
    const { threadId } = await inbound("Po zabiegu krwawi, co robić?", NOW);
    const r = await triageThread(threadId, NOW);
    expect(r).toMatchObject({ urgency: "high", source: "rules" });
    const row = await getDb()
      .select()
      .from(inboxThreads)
      .where(eq(inboxThreads.id, threadId))
      .get();
    expect(row?.triageUrgency).toBe("high");
    expect(row?.triageAt).toBe(NOW);
    expect(sent).toHaveLength(0);
  });

  test("with a model: its verdict wins, the patient's name never leaves, the call is in the log", async () => {
    delete process.env.PRM_AI_MODE;
    reply = '{"urgency":"low","topic":"other","owner":"reception","reason":"Podziękowanie."}';
    const { threadId } = await inbound("Dziękuję, Anna Kowalska, anna@example.invalid", NOW);
    const r = await triageThread(threadId, NOW);
    expect(r).toMatchObject({ urgency: "low", source: "model", reason: "Podziękowanie." });
    expect(sent).toHaveLength(1);
    for (const secret of ["Anna", "Kowalsk", "anna@example.invalid"])
      expect(sent[0]).not.toContain(secret);
    const log = await getDb().select().from(engineLog);
    expect(log.map((l) => l.kind)).toEqual(["ai"]);
  });

  test("a malformed model answer falls back to the rules", async () => {
    delete process.env.PRM_AI_MODE;
    reply = "Trudno powiedzieć.";
    const { threadId } = await inbound("Chcę odwołać wizytę", NOW);
    const r = await triageThread(threadId, NOW);
    expect(r).toMatchObject({ topic: "cancellation", source: "rules" });
  });
});

describe("triageDueThreads", () => {
  test("only open threads whose latest message is inbound and newer than the last look", async () => {
    const a = await inbound("Pilne, boli", NOW);
    const b = await inbound("Dziękuję", NOW + 1);
    // b is the same contact and channel → same thread; make a second contact.
    expect(b.threadId).toBe(a.threadId);
    expect(await triageDueThreads(10, NOW + 2)).toBe(1);
    // Nothing new: nothing to do.
    expect(await triageDueThreads(10, NOW + 3)).toBe(0);
    // We replied: still nothing — the last word is ours.
    await recordOutboundMessage({
      contactId: "c1",
      channel: "sms",
      body: "Już dzwonimy.",
      source: "manual",
      occurredAt: NOW + 4,
    });
    expect(await triageDueThreads(10, NOW + 5)).toBe(0);
    // The patient wrote again: one more look.
    await inbound("Nikt nie dzwoni!", NOW + 6);
    expect(await triageDueThreads(10, NOW + 7)).toBe(1);
  });
});

describe("the specialist", () => {
  const DAY = 24 * 60 * 60 * 1000;
  const visit = (id: string, doctor: string, daysFromNow: number) => ({
    id,
    contactId: "c1",
    externalId: id,
    title: "Konsultacja kardiologiczna",
    doctor,
    specialization: "Kardiologia",
    location: "",
    startsAt: NOW + daysFromNow * DAY,
    source: "testsys",
    systemStatus: daysFromNow < 0 ? "completed" : "booked",
    createdAt: NOW - 30 * DAY,
    priceGrosze: null,
    systemVisitId: null,
    stateEventSent: "",
  });
  const staff = (
    id: string,
    firstName: string,
    lastName: string,
    role: "admin" | "reporter" = "admin",
  ) => ({
    id,
    email: `${id}@example.invalid`,
    passwordHash: "x:y",
    firstName,
    lastName,
    phone: "",
    company: "",
    role,
    createdAt: "2026-01-01",
  });
  const threadRow = async (threadId: string) =>
    getDb().select().from(inboxThreads).where(eq(inboxThreads.id, threadId)).get();

  test("a doctor's conversation goes to the doctor of the recent visit", async () => {
    process.env.PRM_AI_MODE = "off";
    await getDb()
      .insert(contactVisits)
      .values([visit("v1", "dr Jan Demowski", -10), visit("v2", "lek. Ewa Wzorcowa", 5)]);
    const { threadId } = await inbound("Dzień dobry, mam pytanie o wyniki badania.", NOW);
    const r = await triageThread(threadId, NOW);
    expect(r?.owner).toBe("doctor");
    const row = await threadRow(threadId);
    expect(row?.triageDoctor).toBe("dr Jan Demowski");
    expect(row?.triageDoctorBasis).toBe("recent_visit");
    expect(row?.triageDoctorVisitAt).toBe(NOW - 10 * DAY);
    // No staff account carries the doctor's name: nobody is assigned.
    expect(row?.assignedUserId).toBeNull();
  });

  test("a staff account with the doctor's name gets the conversation, unless somebody has it", async () => {
    process.env.PRM_AI_MODE = "off";
    await getDb()
      .insert(contactVisits)
      .values([visit("v1", "dr Jan Demowski", -10)]);
    await getDb()
      .insert(users)
      .values([staff("u-doc", "Jan", "Demowski"), staff("u-view", "Jan", "Demowski", "reporter")]);
    const first = await inbound("Pytanie o wyniki.", NOW);
    await triageThread(first.threadId, NOW);
    expect((await threadRow(first.threadId))?.assignedUserId).toBe("u-doc");
    // Picked up by somebody else: a later message does not take it away.
    await getDb()
      .update(inboxThreads)
      .set({ assignedUserId: "u-other" })
      .where(eq(inboxThreads.id, first.threadId));
    await inbound("Jeszcze jedno pytanie o wyniki.", NOW + 1);
    await triageThread(first.threadId, NOW + 2);
    const row = await threadRow(first.threadId);
    expect(row?.assignedUserId).toBe("u-other");
    expect(row?.triageDoctor).toBe("dr Jan Demowski");
  });

  test("not a doctor's matter: nobody is named", async () => {
    process.env.PRM_AI_MODE = "off";
    await getDb()
      .insert(contactVisits)
      .values([visit("v1", "dr Jan Demowski", -10)]);
    const { threadId } = await inbound("Chcę odwołać wizytę", NOW);
    const r = await triageThread(threadId, NOW);
    expect(r?.owner).toBe("reception");
    expect((await threadRow(threadId))?.triageDoctor).toBe("");
  });

  test("a doctor's matter, but no visit with a doctor: it stays with the role", async () => {
    process.env.PRM_AI_MODE = "off";
    const { threadId } = await inbound("Pytanie o wyniki badania.", NOW);
    const r = await triageThread(threadId, NOW);
    expect(r?.owner).toBe("doctor");
    const row = await threadRow(threadId);
    expect(row?.triageDoctor).toBe("");
    expect(row?.triageDoctorVisitAt).toBeNull();
  });

  test("a correction to 'doctor' names the specialist; a correction away clears it", async () => {
    process.env.PRM_AI_MODE = "off";
    await getDb()
      .insert(contactVisits)
      .values([visit("v1", "dr Jan Demowski", -10)]);
    const { threadId } = await inbound("Chcę odwołać wizytę", NOW);
    await triageThread(threadId, NOW);
    await correctTriage({
      threadId,
      triage: { urgency: "normal", topic: "other", owner: "doctor" },
      decidedBy: "Rejestracja",
      now: NOW + 1,
    });
    expect((await threadRow(threadId))?.triageDoctor).toBe("dr Jan Demowski");
    await correctTriage({
      threadId,
      triage: { urgency: "normal", topic: "other", owner: "reception" },
      decidedBy: "Rejestracja",
      now: NOW + 2,
    });
    expect((await threadRow(threadId))?.triageDoctor).toBe("");
  });
});
