/**
 * The operator's "New Lead - Demo PRM" e-mail: when it goes, to whom, what
 * it says — with the SMTP call replaced, so nothing is sent.
 */
import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prm-lead-notify-"));
const dbUrl = `file:${path.join(dir, "test.db")}`;
process.env.DATABASE_URL = dbUrl;

const { LEAD_NOTICE_SUBJECT, leadNoticeConfig, notifyDemoLead } =
  await import("./lead-notify.server");
const { getDb } = await import("../db/client.server");
const { engineLog } = await import("../db/schema");
type Send = NonNullable<Parameters<typeof notifyDemoLead>[2]>;

const KEYS = [
  "PRM_DEMO",
  "PRM_DEMO_LEAD_NOTIFY_TO",
  "PRM_DEMO_SMTP_HOST",
  "PRM_DEMO_SMTP_PORT",
  "PRM_DEMO_SMTP_USER",
  "PRM_DEMO_SMTP_PASSWORD",
  "PRM_DEMO_SMTP_FROM",
  "APP_BASE_URL",
] as const;
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));

beforeAll(() => {
  const r = spawnSync(process.execPath, ["scripts/migrate.mjs"], {
    env: { ...process.env, DATABASE_URL: dbUrl, MIGRATIONS_DIR: "./src/lib/db/migrations" },
    encoding: "utf8",
  });
  if (r.status !== 0) throw new Error(r.stderr);
});
afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

function configure(): void {
  Object.assign(process.env, {
    PRM_DEMO: "1",
    PRM_DEMO_LEAD_NOTIFY_TO: "operator@example.test",
    PRM_DEMO_SMTP_HOST: "smtp.example.test",
    PRM_DEMO_SMTP_USER: "noreply@example.test",
    PRM_DEMO_SMTP_PASSWORD: "not-a-real-password",
    APP_BASE_URL: "https://demo.example/",
  });
}

const lead = {
  firstName: "Anna",
  lastName: "Przykładowa",
  email: "anna.lead@example.test",
  phoneCountry: "PL",
  phoneNumber: "000111222",
  position: "Clinic manager",
  facility: "Example Clinic",
  country: "PL",
  consent: true as const,
  marketing: true,
  website: "",
};
const meta = { returning: false, visits: 1, locale: "en", at: Date.parse("2026-11-04T09:30:00Z") };

describe("leadNoticeConfig", () => {
  test("off unless the recipient and the whole mailbox are set", () => {
    expect(leadNoticeConfig({})).toBeNull();
    expect(
      leadNoticeConfig({
        PRM_DEMO_LEAD_NOTIFY_TO: "o@example.test",
        PRM_DEMO_SMTP_HOST: "smtp.example.test",
        PRM_DEMO_SMTP_USER: "u@example.test",
      }),
    ).toBeNull();
  });

  test("465 is TLS from the start, any other port STARTTLS; the sender defaults to the login", () => {
    const base = {
      PRM_DEMO_LEAD_NOTIFY_TO: "o@example.test",
      PRM_DEMO_SMTP_HOST: "smtp.example.test",
      PRM_DEMO_SMTP_USER: "u@example.test",
      PRM_DEMO_SMTP_PASSWORD: "p",
    };
    const tls = leadNoticeConfig(base)!;
    expect(tls.smtp).toMatchObject({ port: 465, security: "tls" });
    expect(tls.from).toBe("u@example.test");
    expect(leadNoticeConfig({ ...base, PRM_DEMO_SMTP_PORT: "587" })!.smtp.security).toBe(
      "starttls",
    );
  });
});

describe("notifyDemoLead", () => {
  test("goes to the operator, from the mailbox, with the lead's data and Reply-To", async () => {
    configure();
    const sent: Parameters<Send>[1][] = [];
    const send: Send = async (_cfg, msg) => void sent.push(msg);
    expect(await notifyDemoLead(lead, meta, send)).toBe("sent");
    expect(sent).toHaveLength(1);
    const msg = sent[0];
    expect(msg.subject).toBe("New Lead - Demo PRM");
    expect(LEAD_NOTICE_SUBJECT).toBe("New Lead - Demo PRM");
    expect(msg.to).toBe("operator@example.test");
    expect(msg.from).toBe("noreply@example.test");
    expect(msg.replyTo).toBe("anna.lead@example.test");
    for (const piece of [
      "Anna",
      "Przykładowa",
      "anna.lead@example.test",
      "+48 000111222",
      "Clinic manager",
      "Example Clinic",
      "yes",
      "https://demo.example/demo-leads",
    ])
      expect(msg.text).toContain(piece);
  });

  test("a returning visitor is marked as one", async () => {
    configure();
    let text = "";
    const send: Send = async (_cfg, msg) => void (text = msg.text);
    await notifyDemoLead(lead, { ...meta, returning: true, visits: 3 }, send);
    expect(text).toContain("returning visitor");
    expect(text).toContain("visit 3");
  });

  test("nothing without demo mode or without the settings", async () => {
    let calls = 0;
    const send: Send = async () => void calls++;
    configure();
    delete process.env.PRM_DEMO;
    expect(await notifyDemoLead(lead, meta, send)).toBe("off");
    configure();
    delete process.env.PRM_DEMO_SMTP_PASSWORD;
    expect(await notifyDemoLead(lead, meta, send)).toBe("off");
    expect(calls).toBe(0);
  });

  test("a failure is logged without the lead's data, and never thrown", async () => {
    configure();
    const send: Send = async () => {
      throw new Error("SMTP 535 authentication failed");
    };
    expect(await notifyDemoLead(lead, meta, send)).toBe("failed");
    const logs = await getDb().select().from(engineLog);
    const entry = logs.find((l) => JSON.stringify(l.detail).includes("demo-lead-notify"))!;
    expect(entry.message).toContain("535");
    expect(JSON.stringify(entry)).not.toContain("anna.lead@example.test");
    expect(JSON.stringify(entry)).not.toContain("Przykładowa");
  });
});

describe("the entry form", () => {
  test("lets the visitor in at once and sends the notice after; a dead mailbox only logs", async () => {
    configure();
    // A closed port on this machine: the notice must fail, quietly.
    Object.assign(process.env, { PRM_DEMO_SMTP_HOST: "127.0.0.1", PRM_DEMO_SMTP_PORT: "1" });
    const { acceptDemoEntry } = await import("./leads.server");
    const before = (await getDb().select().from(engineLog)).length;
    const result = await acceptDemoEntry(
      { ...lead, email: "entry.form@example.test" },
      { ip: "203.0.113.77", locale: "en" },
    );
    expect(result.ok).toBe(true);
    let logged = false;
    for (let i = 0; i < 40 && !logged; i++) {
      await new Promise((r) => setTimeout(r, 50));
      const logs = await getDb().select().from(engineLog);
      logged = logs
        .slice(before)
        .some((l) => JSON.stringify(l.detail).includes("demo-lead-notify"));
    }
    expect(logged).toBe(true);
  });
});
