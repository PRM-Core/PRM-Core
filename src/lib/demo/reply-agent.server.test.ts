/**
 * The demo's "a patient writes" automation, end to end: a message comes in,
 * the engine starts the automation, the AI Agent node answers from the
 * knowledge base — or hands the conversation on — and the answer is in the
 * inbox and in the demo outbox, sent to nobody. The model is a stub, the
 * network is trapped.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prm-reply-agent-"));
const dbUrl = `file:${path.join(dir, "test.db")}`;
process.env.DATABASE_URL = dbUrl;

const { resetDemo } = await import("./seed.server");
const { listDemoOutbox } = await import("./outbox.server");
const { demoAutomations } = await import("./scenarios");
const { recordInboundMessage } = await import("../inbox/inbox.server");
const { tick } = await import("../engine/runner.server");
const { getDb } = await import("../db/client.server");
const { automations, automationRuns, contacts, engineLog, inboxMessages } =
  await import("../db/schema");
const { and, eq } = await import("drizzle-orm");

const KEYS = ["PRM_DEMO", "PRM_AI_MODE", "PRM_AI_LOCAL_URL", "PRM_AI_LOCAL_MODEL"] as const;
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
const realFetch = globalThis.fetch;
let replies: unknown[] = [];
let modelCalls = 0;

const toolCall = (name: string, args: Record<string, unknown>) => ({
  choices: [
    {
      message: {
        content: "",
        tool_calls: [
          {
            id: `call-${name}`,
            type: "function",
            function: { name, arguments: JSON.stringify(args) },
          },
        ],
      },
      finish_reason: "tool_calls",
    },
  ],
  usage: { prompt_tokens: 10, completion_tokens: 10 },
});

beforeAll(async () => {
  const r = spawnSync(process.execPath, ["scripts/migrate.mjs"], {
    env: { ...process.env, DATABASE_URL: dbUrl, MIGRATIONS_DIR: "./src/lib/db/migrations" },
    encoding: "utf8",
  });
  if (r.status !== 0) throw new Error(r.stderr);
  process.env.PRM_DEMO = "1";
  // The seed runs with the model off; the stub model is switched on afterwards.
  process.env.PRM_AI_MODE = "off";
  globalThis.fetch = (async (url: string | URL) => {
    if (!String(url).includes("127.0.0.1:11434")) throw new Error("network is off in this test");
    modelCalls++;
    return Response.json(
      replies.shift() ?? { choices: [{ message: { content: "" }, finish_reason: "stop" }] },
    );
  }) as unknown as typeof fetch;
  await resetDemo(Date.now());
  // The demo runs with cases on, and the automation paused — this test is
  // about the other way: cases off, the automation answering with the model.
  const { saveCaseSettings } = await import("../cases/engine.server");
  await saveCaseSettings({ enabled: false });
  await getDb()
    .update(automations)
    .set({ status: "active" })
    .where(eq(automations.id, "demo-auto-reply"));
  process.env.PRM_AI_MODE = "local";
  process.env.PRM_AI_LOCAL_URL = "http://127.0.0.1:11434/v1";
  process.env.PRM_AI_LOCAL_MODEL = "stub";
});
afterAll(() => {
  globalThis.fetch = realFetch;
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

/** A seeded patient with both channels, and the automation's runs for them. */
async function patient(offset: number) {
  const rows = await getDb().select().from(contacts).where(eq(contacts.status, "patient"));
  return rows.filter((c) => c.email && c.phone && c.consentEmail === 1)[offset];
}
const runsOf = (contactId: string) =>
  getDb()
    .select()
    .from(automationRuns)
    .where(
      and(
        eq(automationRuns.automationId, "demo-auto-reply"),
        eq(automationRuns.contactId, contactId),
      ),
    );
/** Engine ticks until this contact's run of the automation has ended. */
async function settle(contactId: string) {
  for (let i = 0; i < 12; i++) {
    await tick();
    const runs = await runsOf(contactId);
    if (runs.length > 0 && runs.every((r) => r.status !== "running")) return runs;
  }
  return runsOf(contactId);
}

describe("the demo's reply automation", () => {
  test("it is seeded: a patient's message is the trigger, the agent may write, the front desk is the fallback", async () => {
    const def = demoAutomations().find((a) => a.id === "demo-auto-reply")!;
    const ai = def.flow.nodes.find((n) => n.kind === "aiAgent")!;
    expect(def.flow.nodes.find((n) => n.kind === "trigger")?.key).toBe("chat_message");
    expect(ai.config?.canWriteMessages).toBe("1");
    // Without a model the node takes its first path — that must be a person.
    expect(ai.paths?.[0].id).toBe("frontdesk");
    // Seeded paused: with cases on, the cases agent answers patients' messages.
    expect(def.active).toBe(false);
    const row = await getDb().select().from(automations).where(eq(automations.id, def.id)).get();
    expect(row?.aiCallsPerDay).toBe(40);
  });

  test("an organisational question is answered from the knowledge base — into the inbox and the demo outbox", async () => {
    const who = await patient(0);
    replies = [
      toolCall("send_message", {
        channel: "email",
        subject: "Płatności",
        text: "Dzień dobry, na miejscu przyjmujemy płatność kartą i gotówką.",
      }),
      toolCall("choose_path", { pathId: "answered", reasoning: "Odpowiedź z bazy wiedzy." }),
    ];
    const before = (await listDemoOutbox()).length;
    await recordInboundMessage({
      contactId: who.id,
      channel: "email",
      subject: "Pytanie",
      body: "Dzień dobry, czy można zapłacić kartą na miejscu?",
      source: "email",
      occurredAt: Date.now(),
    });
    const runs = await settle(who.id);
    expect(runs.length).toBe(1);
    expect(modelCalls).toBeGreaterThanOrEqual(2);
    const out = await getDb()
      .select()
      .from(inboxMessages)
      .where(and(eq(inboxMessages.contactId, who.id), eq(inboxMessages.direction, "out")));
    expect(out.some((m) => m.body.includes("płatność kartą i gotówką"))).toBe(true);
    const outbox = await listDemoOutbox();
    expect(outbox.length).toBeGreaterThan(before);
    expect(outbox.some((m) => m.to === who.email && m.body.includes("płatność kartą"))).toBe(true);
    const log = await getDb().select().from(engineLog).where(eq(engineLog.contactId, who.id));
    // The agent's choice is on the patient's timeline, with its reasoning.
    expect(
      log.some(
        (l) =>
          l.automationId === "demo-auto-reply" &&
          l.kind === "ai" &&
          l.message.includes("Agent odpowiedział"),
      ),
    ).toBe(true);
  });

  test("a price the knowledge base does not have is stopped; the conversation goes to the front desk", async () => {
    const who = await patient(1);
    replies = [
      toolCall("send_message", {
        channel: "email",
        subject: "Cena",
        text: "Dzień dobry, konsultacja kosztuje 137 zł.",
      }),
      toolCall("choose_path", { pathId: "frontdesk", reasoning: "Brak ceny w bazie wiedzy." }),
    ];
    await recordInboundMessage({
      contactId: who.id,
      channel: "email",
      subject: "Cena",
      body: "Ile kosztuje konsultacja?",
      source: "email",
      occurredAt: Date.now(),
    });
    await settle(who.id);
    const out = await getDb()
      .select()
      .from(inboxMessages)
      .where(and(eq(inboxMessages.contactId, who.id), eq(inboxMessages.direction, "out")));
    expect(out.some((m) => m.body.includes("137"))).toBe(false);
    const after = await getDb().select().from(contacts).where(eq(contacts.id, who.id)).get();
    expect(after?.tags).toContain("do-telefonu");
  });
});
