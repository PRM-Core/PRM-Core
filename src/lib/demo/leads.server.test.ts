/**
 * The public demo's entry form, against a temp database, no network:
 * validation, the honeypot, the per-address throttle, one lead per address,
 * the visitor account it signs in, and the visitor's model budget.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prm-demo-leads-"));
const dbUrl = `file:${path.join(dir, "test.db")}`;
process.env.DATABASE_URL = dbUrl;

const { acceptDemoEntry, demoLeadsCsv, listDemoLeads, VISITOR_EMAIL_DOMAIN } =
  await import("./leads.server");
const { demoLeadSchema, fullPhone, consentWording } = await import("./lead-form");
const { getDb } = await import("../db/client.server");
const { demoLeads, users } = await import("../db/schema");
const { eq } = await import("drizzle-orm");

const realFetch = globalThis.fetch;
beforeAll(() => {
  const r = spawnSync(process.execPath, ["scripts/migrate.mjs"], {
    env: { ...process.env, DATABASE_URL: dbUrl, MIGRATIONS_DIR: "./src/lib/db/migrations" },
    encoding: "utf8",
  });
  if (r.status !== 0) throw new Error(r.stderr);
  globalThis.fetch = (async () => {
    throw new Error("network is off in this test");
  }) as unknown as typeof fetch;
});
afterAll(() => {
  globalThis.fetch = realFetch;
});

const valid = {
  firstName: "Ewa",
  lastName: "Przykładowa",
  email: "Ewa.Przykladowa@Example.TEST",
  phoneCountry: "PL",
  phoneNumber: "000 111 222",
  position: "Kierowniczka rejestracji",
  facility: "Przychodnia Wzorcowa",
  country: "PL",
  consent: true,
  marketing: false,
  website: "",
};

let ipSeq = 0;
const freshIp = () => `198.51.100.${++ipSeq}`;

describe("validation", () => {
  test("a complete form passes, and the e-mail is normalised", () => {
    const r = demoLeadSchema().safeParse(valid);
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.email).toBe("ewa.przykladowa@example.test");
      expect(r.data.phoneNumber).toBe("000111222");
      expect(fullPhone(r.data)).toBe("+48 000111222");
    }
  });

  test("each required field, the consent and the lists are checked", () => {
    const fails = (patch: Record<string, unknown>) =>
      !demoLeadSchema().safeParse({ ...valid, ...patch }).success;
    expect(fails({ firstName: "  " })).toBe(true);
    expect(fails({ lastName: "" })).toBe(true);
    expect(fails({ email: "not-an-address" })).toBe(true);
    expect(fails({ phoneNumber: "12" })).toBe(true);
    expect(fails({ phoneNumber: "abc defg" })).toBe(true);
    expect(fails({ phoneCountry: "XX" })).toBe(true);
    expect(fails({ position: "" })).toBe(true);
    expect(fails({ facility: "" })).toBe(true);
    expect(fails({ country: "Atlantis" })).toBe(true);
    expect(fails({ consent: false })).toBe(true);
    expect(fails({ consent: undefined })).toBe(true);
    expect(fails({ firstName: "x".repeat(61) })).toBe(true);
    // Marketing is separate and optional.
    expect(fails({ marketing: true })).toBe(false);
    expect(fails({ marketing: undefined })).toBe(false);
  });

  test("the phone is stored with the chosen dial code", () => {
    expect(fullPhone({ phoneCountry: "GB", phoneNumber: "07000000000" })).toBe("+44 07000000000");
    expect(fullPhone({ phoneCountry: "US", phoneNumber: "5550000" })).toBe("+1 5550000");
  });

  test("the consent names the controller and the policy from .env, or a neutral operator", () => {
    const w = consentWording("Operator Demo sp. z o.o.", "https://demo.example/prywatnosc");
    expect(w.consent).toContain("Operator Demo sp. z o.o.");
    expect(w.consent).toContain("https://demo.example/prywatnosc");
    expect(w.marketing).toContain("Operator Demo sp. z o.o.");
    const bare = consentWording("", "javascript:alert(1)");
    expect(bare.privacyUrl).toBe("");
    expect(bare.consent).toContain("operator tej wersji demonstracyjnej");
  });
});

describe("the entry", () => {
  test("stores the lead, creates a restricted, expiring, synthetic visitor account", async () => {
    process.env.DATABASE_URL = dbUrl;
    const now = Date.parse("2026-10-18T10:00:00Z");
    const r = await acceptDemoEntry(valid, { ip: freshIp(), locale: "pl", now });
    expect(r.ok).toBe(true);
    if (!r.ok || !r.userId) throw new Error("no account");
    const account = await getDb().select().from(users).where(eq(users.id, r.userId)).get();
    expect(account?.role).toBe("demo");
    expect(account?.email.endsWith(`@${VISITOR_EMAIL_DOMAIN}`)).toBe(true);
    // The account carries nothing of the person: other visitors may see its name.
    expect(account?.firstName).not.toBe("Ewa");
    expect(account?.lastName).not.toContain("Przykład");
    expect(account?.expiresAt).toBe(now + 8 * 3_600_000);

    const leads = await listDemoLeads();
    expect(leads).toHaveLength(1);
    expect(leads[0].phone).toBe("+48 000111222");
    expect(leads[0].lastUserId).toBe(r.userId);
    expect(leads[0].marketingConsent).toBe(0);
    expect(leads[0].consentText.length).toBeGreaterThan(50);
  });

  test("a returning address updates its lead and counts the visit", async () => {
    process.env.DATABASE_URL = dbUrl;
    const r = await acceptDemoEntry(
      { ...valid, email: "ewa.przykladowa@example.test", marketing: true, position: "Dyrektorka" },
      { ip: freshIp(), locale: "en" },
    );
    expect(r.ok).toBe(true);
    const leads = await listDemoLeads();
    expect(leads).toHaveLength(1);
    expect(leads[0].visits).toBe(2);
    expect(leads[0].position).toBe("Dyrektorka");
    expect(leads[0].marketingConsent).toBe(1);
    expect(leads[0].locale).toBe("en");
  });

  test("invalid input is refused field by field, and nothing is stored", async () => {
    process.env.DATABASE_URL = dbUrl;
    const usersBefore = (await getDb().select().from(users)).length;
    const r = await acceptDemoEntry(
      { ...valid, email: "x", consent: false },
      { ip: freshIp(), locale: "pl" },
    );
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(Object.keys(r.fields ?? {}).sort()).toEqual(["consent", "email"]);
    }
    expect((await getDb().select().from(users)).length).toBe(usersBefore);
  });

  test("the honeypot: answered like a success, nothing stored, nobody signed in", async () => {
    process.env.DATABASE_URL = dbUrl;
    const before = (await listDemoLeads()).length;
    const r = await acceptDemoEntry(
      { ...valid, email: "bot@example.test", website: "https://spam.example" },
      { ip: freshIp(), locale: "pl" },
    );
    expect(r).toEqual({ ok: true, firstName: "", userId: null });
    expect((await listDemoLeads()).length).toBe(before);
  });

  test("one address gets eight entries in fifteen minutes, then waits", async () => {
    process.env.DATABASE_URL = dbUrl;
    const ip = freshIp();
    const now = Date.parse("2026-10-18T12:00:00Z");
    const results = [];
    for (let i = 0; i < 9; i++)
      results.push(
        await acceptDemoEntry(
          { ...valid, email: `team-${i}@example.test` },
          { ip, locale: "pl", now: now + i * 1000 },
        ),
      );
    expect(results.slice(0, 8).every((r) => r.ok)).toBe(true);
    const blocked = results[8];
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.error).toContain("Za dużo zgłoszeń");
    // Nine submissions, eight leads: the blocked one stored nothing.
    const team = (await listDemoLeads()).filter((l) => l.email.startsWith("team-"));
    expect(team).toHaveLength(8);
    // Another address is not affected.
    const other = await acceptDemoEntry(
      { ...valid, email: "other@example.test" },
      { ip: freshIp(), locale: "pl", now: now + 10_000 },
    );
    expect(other.ok).toBe(true);
    // Fifteen minutes later the address may enter again.
    const later = await acceptDemoEntry(
      { ...valid, email: "team-later@example.test" },
      { ip, locale: "pl", now: now + 16 * 60_000 },
    );
    expect(later.ok).toBe(true);
  });

  test("the CSV quotes every field and defuses spreadsheet formulas", async () => {
    process.env.DATABASE_URL = dbUrl;
    await getDb()
      .update(demoLeads)
      .set({ facility: '=HYPERLINK("x")' })
      .where(eq(demoLeads.email, "other@example.test"));
    const csv = demoLeadsCsv(await listDemoLeads());
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv.split("\r\n").filter(Boolean).length).toBe((await listDemoLeads()).length + 1);
  });
});

describe("the visitor's model budget", () => {
  test("counts each call of a visitor, refuses past the budget; background work is not counted", async () => {
    process.env.DATABASE_URL = dbUrl;
    const prev = { mode: process.env.PRM_AI_MODE, cap: process.env.PRM_DEMO_AI_CALLS_PER_VISITOR };
    process.env.PRM_AI_MODE = "local";
    process.env.PRM_DEMO_AI_CALLS_PER_VISITOR = "2";
    const { runAsVisitor, resetVisitorModelCalls, visitorModelCalls } =
      await import("./visitor-context.server");
    const { getAiConfig, isOverDailyLimit } = await import("../ai/settings.server");
    const { localProvider } = await import("../ai/local.server");
    const real = localProvider.complete;
    let calls = 0;
    localProvider.complete = async () => {
      calls++;
      return {
        text: "ok",
        toolCalls: [],
        usage: { inputTokens: 1, outputTokens: 1 },
        wantsTools: false,
      };
    };
    try {
      resetVisitorModelCalls();
      const ask = async () =>
        (await getAiConfig()).provider.complete({
          model: "m",
          system: "s",
          messages: [{ role: "user", text: "hi" }],
          tools: [],
          maxTokens: 10,
        });
      await runAsVisitor("visitor-a", async () => {
        await ask();
        expect((await isOverDailyLimit()).over).toBe(false);
        await ask();
        expect((await isOverDailyLimit()).over).toBe(true);
        expect((await isOverDailyLimit()).reason).toContain("publicznym demo");
        await expect(ask()).rejects.toThrow("publicznym demo");
      });
      expect(visitorModelCalls("visitor-a")).toBe(2);
      // Another visitor has their own budget.
      await runAsVisitor("visitor-b", ask);
      expect(visitorModelCalls("visitor-b")).toBe(1);
      // Outside a visitor's request — the engine, background summaries — nothing is counted.
      await ask();
      expect(calls).toBe(4);
      expect((await isOverDailyLimit()).over).toBe(false);
    } finally {
      localProvider.complete = real;
      resetVisitorModelCalls();
      if (prev.mode === undefined) delete process.env.PRM_AI_MODE;
      else process.env.PRM_AI_MODE = prev.mode;
      if (prev.cap === undefined) delete process.env.PRM_DEMO_AI_CALLS_PER_VISITOR;
      else process.env.PRM_DEMO_AI_CALLS_PER_VISITOR = prev.cap;
    }
  });

  test("with PRM_AI_MODE=off a visitor gets the explaining stub, and nothing is counted", async () => {
    process.env.DATABASE_URL = dbUrl;
    const prev = process.env.PRM_AI_MODE;
    process.env.PRM_AI_MODE = "off";
    const { runAsVisitor, visitorModelCalls, resetVisitorModelCalls } =
      await import("./visitor-context.server");
    const { getAiConfig } = await import("../ai/settings.server");
    try {
      resetVisitorModelCalls();
      await runAsVisitor("visitor-c", async () => {
        const config = await getAiConfig();
        expect(config.mode).toBe("off");
        await expect(
          config.provider.complete({
            model: "m",
            system: "s",
            messages: [{ role: "user", text: "hi" }],
            tools: [],
            maxTokens: 10,
          }),
        ).rejects.toThrow("PRM_AI_MODE=off");
      });
      expect(visitorModelCalls("visitor-c")).toBe(0);
    } finally {
      if (prev === undefined) delete process.env.PRM_AI_MODE;
      else process.env.PRM_AI_MODE = prev;
    }
  });
});
