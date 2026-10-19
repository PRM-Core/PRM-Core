/**
 * Live AI in a public demo, offline (the model is a stub, `fetch` trapped):
 *
 * - one queue in front of the model: a few calls at a time, a person ahead
 *   of the engine, a limited wait, and a status that says where one stands;
 * - an unreachable model is reported politely on a demo;
 * - the reset plants labelled example summaries for the cards a visitor opens
 *   first, and the background pass replaces them with the model's own.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prm-live-ai-"));
const dbUrl = `file:${path.join(dir, "test.db")}`;
process.env.DATABASE_URL = dbUrl;

const { withModelSlot, queueStatus, resetModelQueue, ModelBusyError } =
  await import("../ai/model-queue.server");
const { runAsRequester } = await import("./visitor-context.server");
const { getDb } = await import("../db/client.server");
const { contactSummaries } = await import("../db/schema");
const { eq } = await import("drizzle-orm");

const saved = { ...process.env };
const realFetch = globalThis.fetch;
let fetchCalls = 0;

beforeAll(() => {
  const r = spawnSync(process.execPath, ["scripts/migrate.mjs"], {
    env: { ...process.env, DATABASE_URL: dbUrl, MIGRATIONS_DIR: "./src/lib/db/migrations" },
    encoding: "utf8",
  });
  if (r.status !== 0) throw new Error(r.stderr);
  globalThis.fetch = (async () => {
    fetchCalls++;
    throw new Error("fetch failed: network is off in this test");
  }) as unknown as typeof fetch;
});
afterAll(() => {
  globalThis.fetch = realFetch;
  for (const k of [
    "PRM_DEMO",
    "PRM_AI_MODE",
    "PRM_AI_LOCAL_URL",
    "PRM_AI_LOCAL_MODEL",
    "PRM_AI_PARALLEL",
    "PRM_AI_QUEUE_WAIT_SECONDS",
  ])
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
});

/** A completion that finishes when the test says so. */
function gate() {
  let open = () => {};
  const done = new Promise<void>((resolve) => (open = resolve));
  return { done, open };
}

describe("the model queue", () => {
  test("one at a time by default; a person ahead of the engine; places in line", async () => {
    resetModelQueue();
    delete process.env.PRM_AI_PARALLEL;
    const order: string[] = [];
    const first = gate();
    const a = withModelSlot({ userId: "u1", live: true }, async () => {
      order.push("u1");
      await first.done;
    });
    const bg = withModelSlot({ userId: null, live: false }, async () => {
      order.push("engine");
    });
    const b = withModelSlot({ userId: "u2", live: true }, async () => {
      order.push("u2");
    });
    const c = withModelSlot({ userId: "u3", live: true }, async () => {
      order.push("u3");
    });
    expect(queueStatus("u1")).toEqual({ running: 1, waiting: 3, position: null, answering: true });
    expect(queueStatus("u2").position).toBe(1);
    expect(queueStatus("u3").position).toBe(2);
    expect(queueStatus("nobody").position).toBeNull();
    first.open();
    await Promise.all([a, b, c, bg]);
    // The engine's call came before u2 and u3, but people go first.
    expect(order).toEqual(["u1", "u2", "u3", "engine"]);
    expect(queueStatus("u1")).toEqual({ running: 0, waiting: 0, position: null, answering: false });
  });

  test("PRM_AI_PARALLEL lets several run at once", async () => {
    resetModelQueue();
    process.env.PRM_AI_PARALLEL = "2";
    const g = gate();
    let running = 0;
    let peak = 0;
    const run = (userId: string) =>
      withModelSlot({ userId, live: true }, async () => {
        running++;
        peak = Math.max(peak, running);
        await g.done;
        running--;
      });
    const all = [run("a"), run("b"), run("c")];
    await Bun.sleep(5);
    expect(peak).toBe(2);
    expect(queueStatus("c").position).toBe(1);
    g.open();
    await Promise.all(all);
    delete process.env.PRM_AI_PARALLEL;
  });

  test("nobody waits forever: the call gives up saying the agent is busy", async () => {
    resetModelQueue();
    process.env.PRM_AI_QUEUE_WAIT_SECONDS = "10";
    const g = gate();
    const holder = withModelSlot({ userId: "a", live: true }, () => g.done);
    const realTimeout = globalThis.setTimeout;
    // Make the queue's 10-second limit pass at once.
    globalThis.setTimeout = ((fn: () => void) => realTimeout(fn, 1)) as typeof setTimeout;
    try {
      await expect(
        withModelSlot({ userId: "b", live: true }, async () => 1),
      ).rejects.toBeInstanceOf(ModelBusyError);
    } finally {
      globalThis.setTimeout = realTimeout;
    }
    expect(queueStatus("b").position).toBeNull();
    g.open();
    await holder;
    delete process.env.PRM_AI_QUEUE_WAIT_SECONDS;
  });
});

describe("the model, live, on a demo", () => {
  test("a model that does not answer is reported politely, and calls queue as the person's", async () => {
    resetModelQueue();
    process.env.DATABASE_URL = dbUrl;
    process.env.PRM_DEMO = "1";
    process.env.PRM_AI_MODE = "local";
    process.env.PRM_AI_LOCAL_URL = "http://127.0.0.1:11434/v1";
    process.env.PRM_AI_LOCAL_MODEL = "test-model";
    const { getAiConfig } = await import("../ai/settings.server");
    const ask = async () =>
      (await getAiConfig()).provider.complete({
        model: "test-model",
        system: "s",
        messages: [{ role: "user", text: "hi" }],
        tools: [],
        maxTokens: 10,
      });
    const before = fetchCalls;
    await runAsRequester("staff-1", false, async () => {
      await expect(ask()).rejects.toThrow("PRM_Agent jest chwilowo niedostępny");
    });
    // It really tried the model on loopback — and only that.
    expect(fetchCalls).toBeGreaterThan(before);
    expect(queueStatus("staff-1")).toEqual({
      running: 0,
      waiting: 0,
      position: null,
      answering: false,
    });
    delete process.env.PRM_DEMO;
    await runAsRequester("staff-1", false, async () => {
      // Outside a demo the technical reason stays, for whoever runs the server.
      await expect(ask()).rejects.toThrow(/fetch failed|połączenia|connection/i);
    });
  });
});

describe("prepared summaries", () => {
  test("the reset plants labelled examples; the background pass replaces them with the model's", async () => {
    process.env.DATABASE_URL = dbUrl;
    process.env.PRM_DEMO = "1";
    process.env.PRM_AI_MODE = "local";
    process.env.PRM_AI_LOCAL_URL = "http://127.0.0.1:11434/v1";
    process.env.PRM_AI_LOCAL_MODEL = "test-model";
    const { localProvider } = await import("../ai/local.server");
    const realComplete = localProvider.complete;
    // The nightly pass and the reset must not need the model; the summary does.
    localProvider.complete = async () => ({
      text: "**Kim jest** pacjent testowy.\n\n**Historia** —\n\n**Na co uważać** —\n\n**Proponowany następny krok** —",
      toolCalls: [],
      usage: { inputTokens: 10, outputTokens: 20 },
      wantsTools: false,
    });
    try {
      const { resetDemo } = await import("./seed.server");
      const now = Date.now();
      await resetDemo(now);
      const examples = await getDb()
        .select()
        .from(contactSummaries)
        .where(eq(contactSummaries.source, "example"));
      expect(examples.length).toBeGreaterThan(15);
      for (const e of examples) {
        expect(e.text).toContain("**Kim jest**");
        expect(e.text).toContain("**Proponowany następny krok**");
        expect(e.model).toBe("");
      }
      const { cachedSummary, prefetchNextSummary, summaryCandidates } =
        await import("../ai/contact-agent.server");
      const shown = await cachedSummary(examples[0].contactId, now);
      expect(shown?.source).toBe("example");
      expect(shown?.stale).toBe(false);

      // Today's and tomorrow's patients get the model's own summary in the background.
      const candidates = new Set(await summaryCandidates(now));
      const replaceable = examples.filter((e) => candidates.has(e.contactId));
      expect(replaceable.length).toBeGreaterThan(0);
      const written = await prefetchNextSummary(now);
      expect(written).not.toBeNull();
      const row = await getDb()
        .select()
        .from(contactSummaries)
        .where(eq(contactSummaries.contactId, written!))
        .get();
      expect(row?.source).toBe("background");
      expect(row?.model).toBe("test-model");
    } finally {
      localProvider.complete = realComplete;
    }
  }, 120_000);
});
