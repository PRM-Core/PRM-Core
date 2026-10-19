/**
 * Claude on the public demo — offline, `fetch` stubbed:
 *
 * - `PRM_AI_MODE=demo-claude` is honoured only with `PRM_DEMO=1`; anywhere
 *   else it is `off`, nothing is sent, and the security report flags it;
 * - the request mapping: tools, `requireTool` without a forced tool choice,
 *   the output schema, images, thinking per model, the refusal fallback;
 * - the response: text, tool calls, usage, refusals, HTTP errors (never with
 *   the key), one retry without a rejected schema;
 * - every request is pseudonymised, and the demo's dollar cap stops calls.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prm-claude-demo-"));
const dbUrl = `file:${path.join(dir, "test.db")}`;
process.env.DATABASE_URL = dbUrl;

const { resolveMode, demoClaudeRefusal, hasStaleHostedConfig } = await import("./boundary");
const { buildRequest, claudeDemoProvider } = await import("./claude-demo.server");
const { AiProviderError } = await import("./provider.server");
const { resetModelQueue } = await import("./model-queue.server");
const { resetSpendMemory, spentToday } = await import("../demo/spend-cap.server");

const KEY = "sk-ant-test-not-a-real-key";
const ENV_KEYS = [
  "PRM_DEMO",
  "PRM_AI_MODE",
  "ANTHROPIC_API_KEY",
  "PRM_DEMO_CLAUDE_MODEL",
  "PRM_DEMO_AI_DAILY_USD",
  "PRM_AI_PARALLEL",
];
const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
const realFetch = globalThis.fetch;

interface Sent {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}
let sent: Sent[] = [];
let reply: (n: number) => { status: number; body: unknown } = () => ({ status: 200, body: {} });

beforeAll(() => {
  const r = spawnSync(process.execPath, ["scripts/migrate.mjs"], {
    env: { ...process.env, DATABASE_URL: dbUrl, MIGRATIONS_DIR: "./src/lib/db/migrations" },
    encoding: "utf8",
  });
  if (r.status !== 0) throw new Error(r.stderr);
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    sent.push({
      url: String(url),
      headers: init.headers as Record<string, string>,
      body: JSON.parse(String(init.body)),
    });
    const { status, body } = reply(sent.length);
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
});
afterAll(() => {
  globalThis.fetch = realFetch;
  for (const k of ENV_KEYS)
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
});
beforeEach(() => {
  sent = [];
  process.env.DATABASE_URL = dbUrl;
  resetModelQueue();
});

const ok = (
  content: unknown[],
  stop = "end_turn",
  usage = { input_tokens: 100, output_tokens: 20 },
) => ({
  status: 200,
  body: { model: "claude-sonnet-5-5", content, stop_reason: stop, usage },
});

describe("the boundary: Claude only on the public demo", () => {
  test("demo-claude needs PRM_DEMO=1; anywhere else it is off, and said so", () => {
    expect(resolveMode({ PRM_AI_MODE: "demo-claude", PRM_DEMO: "1" })).toBe("demo-claude");
    expect(resolveMode({ PRM_AI_MODE: " Demo-Claude ", PRM_DEMO: "true" })).toBe("demo-claude");
    expect(resolveMode({ PRM_AI_MODE: "demo-claude" })).toBe("off");
    expect(resolveMode({ PRM_AI_MODE: "demo-claude", PRM_DEMO: "0" })).toBe("off");
    expect(
      resolveMode({ PRM_AI_MODE: "demo-claude", PRM_AI_LOCAL_URL: "http://127.0.0.1:11434/v1" }),
    ).toBe("off");
    expect(demoClaudeRefusal({ PRM_AI_MODE: "demo-claude" })).toContain("PRM_DEMO=1");
    expect(demoClaudeRefusal({ PRM_AI_MODE: "demo-claude", PRM_DEMO: "1" })).toBeNull();
    expect(demoClaudeRefusal({ PRM_AI_MODE: "local" })).toBeNull();
  });

  test("the security report flags the mode and the key on a clinic, not on the demo", () => {
    expect(hasStaleHostedConfig({ PRM_AI_MODE: "demo-claude", ANTHROPIC_API_KEY: KEY })).toEqual([
      "PRM_AI_MODE=demo-claude",
      "ANTHROPIC_API_KEY",
    ]);
    expect(
      hasStaleHostedConfig({ PRM_AI_MODE: "demo-claude", PRM_DEMO: "1", ANTHROPIC_API_KEY: KEY }),
    ).toEqual([]);
    expect(hasStaleHostedConfig({ PRM_AI_MODE: "local", ANTHROPIC_API_KEY: KEY })).toEqual([
      "ANTHROPIC_API_KEY",
    ]);
  });

  test("on a clinic's installation the provider is the off stub: nothing reaches the network", async () => {
    delete process.env.PRM_DEMO;
    process.env.PRM_AI_MODE = "demo-claude";
    process.env.ANTHROPIC_API_KEY = KEY;
    const { getAiConfig } = await import("./settings.server");
    const config = await getAiConfig();
    expect(config.mode).toBe("off");
    expect(config.providerId).toBe("local");
    await expect(
      config.provider.complete({
        model: config.model,
        system: "s",
        messages: [{ role: "user", text: "hi" }],
        tools: [],
        maxTokens: 10,
      }),
    ).rejects.toThrow("PRM_AI_MODE=off");
    expect(sent).toHaveLength(0);
  });
});

describe("the request", () => {
  const tool = {
    name: "choose_path",
    description: "Pick a path",
    inputSchema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
  };

  test("requireTool asks for the call — never a forced tool_choice, which current models reject", () => {
    const { body, beta } = buildRequest({
      model: "claude-sonnet-5-5",
      system: "Base.",
      messages: [{ role: "user", text: "go" }],
      tools: [tool],
      maxTokens: 400,
      requireTool: true,
    });
    expect(body.tool_choice).toEqual({ type: "auto" });
    expect(body.tools).toEqual([
      { name: "choose_path", description: "Pick a path", input_schema: tool.inputSchema },
    ]);
    expect(String(body.system)).toStartWith("Base.");
    expect(String(body.system)).toContain("choose_path");
    // Sonnet 5.5: thinking off the way it allows, and the refusal fallback.
    expect(body.thinking).toEqual({ type: "between_tools" });
    expect(body.fallbacks).toBe("default");
    expect(beta).toEqual(["server-side-fallback-2026-07-01"]);
  });

  test("a response schema becomes structured output; tools and web search are passed natively", () => {
    const schema = {
      type: "object",
      properties: { urgency: { type: "string" } },
      required: ["urgency"],
      additionalProperties: false,
    };
    const { body } = buildRequest({
      model: "claude-haiku-5-5",
      system: "s",
      messages: [{ role: "user", text: "x" }],
      tools: [],
      maxTokens: 200,
      responseSchema: schema,
    });
    expect(body.output_config).toEqual({ format: { type: "json_schema", schema } });
    expect(body.thinking).toEqual({ type: "disabled" });
    expect(body.fallbacks).toBeUndefined();
    expect(body.tools).toBeUndefined();

    const web = buildRequest({
      model: "claude-opus-5-5",
      system: "s",
      messages: [{ role: "user", text: "x" }],
      tools: [tool],
      maxTokens: 200,
      webSearch: true,
    }).body;
    expect((web.tools as { name: string }[]).map((t) => t.name)).toEqual([
      "choose_path",
      "web_search",
    ]);
    // Opus 5.5 cannot turn thinking off: it is kept shallow instead.
    expect(web.thinking).toBeUndefined();
    expect(web.output_config).toEqual({ effort: "low" });
  });

  test("images go as base64 before the text; a type the API does not take is dropped and reported", () => {
    const { body, imagesDropped } = buildRequest({
      model: "claude-sonnet-5-5",
      system: "s",
      messages: [
        {
          role: "user",
          text: "What is on this design?",
          images: [
            { mimeType: "image/png", dataBase64: "iVBORw0KGgo=" },
            { mimeType: "image/svg+xml", dataBase64: "PHN2Zz4=" },
          ],
        },
      ],
      tools: [],
      maxTokens: 400,
    });
    const content = (body.messages as { content: Record<string, unknown>[] }[])[0].content;
    expect(content.map((b) => b.type)).toEqual(["image", "text"]);
    expect(content[0].source).toEqual({
      type: "base64",
      media_type: "image/png",
      data: "iVBORw0KGgo=",
    });
    expect(imagesDropped).toBe(true);
  });

  test("tool calls and results round-trip; the model's own blocks are echoed back as they came", () => {
    const raw = [{ type: "tool_use", id: "tu_1", name: "choose_path", input: { path: "sms" } }];
    const { body } = buildRequest({
      model: "claude-sonnet-5-5",
      system: "s",
      messages: [
        { role: "user", text: "go" },
        { role: "assistant", toolCalls: [{ id: "tu_1", name: "choose_path", input: {} }], raw },
        { role: "user", text: "and?", toolResults: [{ toolUseId: "tu_1", content: "done" }] },
      ],
      tools: [tool],
      maxTokens: 400,
    });
    const msgs = body.messages as { role: string; content: Record<string, unknown>[] }[];
    expect(msgs[1].content).toEqual(raw);
    expect(msgs[2].content.map((b) => b.type)).toEqual(["tool_result", "text"]);
  });
});

describe("the call", () => {
  const input = {
    model: "claude-sonnet-5-5",
    system: "s",
    messages: [{ role: "user" as const, text: "hi" }],
    tools: [],
    maxTokens: 100,
  };

  test("text, tool calls and usage come back; the key goes only in its header", async () => {
    process.env.ANTHROPIC_API_KEY = KEY;
    reply = () =>
      ok(
        [
          { type: "thinking", thinking: "" },
          { type: "text", text: "Wybieram SMS." },
          { type: "tool_use", id: "tu_9", name: "choose_path", input: { path: "sms" } },
          { type: "fallback", from: { model: "a" }, to: { model: "b" } },
        ],
        "tool_use",
      );
    const out = await claudeDemoProvider.complete(input);
    expect(out.text).toBe("Wybieram SMS.");
    expect(out.toolCalls).toEqual([{ id: "tu_9", name: "choose_path", input: { path: "sms" } }]);
    expect(out.wantsTools).toBe(true);
    expect(out.usage).toEqual({ inputTokens: 100, outputTokens: 20 });
    expect((out.raw as { type: string }[]).map((b) => b.type)).toEqual([
      "thinking",
      "text",
      "tool_use",
    ]);
    expect(sent[0].url).toBe("https://api.anthropic.com/v1/messages");
    expect(sent[0].headers["x-api-key"]).toBe(KEY);
    expect(sent[0].headers["anthropic-version"]).toBe("2023-06-01");
    expect(JSON.stringify(sent[0].body)).not.toContain(KEY);
  });

  test("a refusal, a bad key and an overload become provider errors — none carrying the key", async () => {
    process.env.ANTHROPIC_API_KEY = KEY;
    reply = () => ok([], "refusal");
    await expect(claudeDemoProvider.complete(input)).rejects.toBeInstanceOf(AiProviderError);
    reply = () => ({
      status: 401,
      body: { error: { type: "authentication_error", message: `bad ${KEY}` } },
    });
    const err = (await claudeDemoProvider.complete(input).catch((e: Error) => e)) as Error;
    expect(err).toBeInstanceOf(AiProviderError);
    expect(err.message).toContain("ANTHROPIC_API_KEY");
    expect(err.message).not.toContain(KEY);
    reply = () => ({
      status: 529,
      body: { error: { type: "overloaded_error", message: "Overloaded" } },
    });
    await expect(claudeDemoProvider.complete(input)).rejects.toThrow("Claude API");
  });

  test("no key: an error saying so, and no request", async () => {
    delete process.env.ANTHROPIC_API_KEY;
    await expect(claudeDemoProvider.complete(input)).rejects.toThrow("ANTHROPIC_API_KEY");
    expect(sent).toHaveLength(0);
  });

  test("a schema the API does not take: one retry without it", async () => {
    process.env.ANTHROPIC_API_KEY = KEY;
    reply = (n) =>
      n === 1
        ? {
            status: 400,
            body: {
              error: {
                type: "invalid_request_error",
                message: "output_config.format: schema not supported",
              },
            },
          }
        : ok([{ type: "text", text: '{"urgency":"pilne"}' }]);
    const out = await claudeDemoProvider.complete({
      ...input,
      responseSchema: { type: "object", properties: { urgency: { type: "string" } } },
    });
    expect(out.text).toBe('{"urgency":"pilne"}');
    expect(sent).toHaveLength(2);
    expect(sent[0].body.output_config).toBeDefined();
    expect(sent[1].body.output_config).toBeUndefined();
  });
});

describe("on the demo: pseudonymisation and the dollar cap", () => {
  test("names in the request never reach Claude; the day's cap stops further calls politely", async () => {
    process.env.PRM_DEMO = "1";
    process.env.PRM_AI_MODE = "demo-claude";
    process.env.ANTHROPIC_API_KEY = KEY;
    process.env.PRM_DEMO_CLAUDE_MODEL = "claude-sonnet-5-5";
    // One answer below costs 1000 × $2 + 1000 × $10 per million = $0.012.
    process.env.PRM_DEMO_AI_DAILY_USD = "0.02";
    resetSpendMemory();
    reply = () =>
      ok([{ type: "text", text: "OK" }], "end_turn", { input_tokens: 1000, output_tokens: 1000 });
    const { getAiConfig, isOverDailyLimit } = await import("./settings.server");
    const ask = async () =>
      (await getAiConfig()).provider.complete({
        model: "claude-sonnet-5-5",
        system: "Pacjentka Ewa Testowa, ewa.testowa.000123@example.test, tel. +48 000 123 456.",
        messages: [{ role: "user", text: "Kiedy Ewa Testowa była ostatnio?" }],
        tools: [],
        maxTokens: 100,
        identifiers: { firstNames: ["Ewa"], lastNames: ["Testowa"] },
      });

    await ask();
    const wire = JSON.stringify(sent[0].body);
    expect(wire).not.toContain("Ewa");
    expect(wire).not.toContain("Testowa");
    expect(wire).not.toContain("ewa.testowa.000123@example.test");
    expect(wire).not.toContain("000 123 456");
    expect(await spentToday()).toBeCloseTo(0.012, 6);

    await ask(); // $0.024 now — past the cap
    expect(sent).toHaveLength(2);
    await expect(ask()).rejects.toThrow("Limit AI na dziś");
    expect(sent).toHaveLength(2);
    const limit = await isOverDailyLimit();
    expect(limit.over).toBe(true);
    expect(limit.reason).toContain("Limit AI na dziś");

    // The ledger survives a restart: it is read back from the database.
    resetSpendMemory();
    expect(await spentToday()).toBeCloseTo(0.024, 6);
  });
});
