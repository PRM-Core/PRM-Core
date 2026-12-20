/**
 * The demo seed and the simulator against a temp database, `fetch` trapped.
 *
 * - The reset refuses a database with real-looking patients.
 * - After a reset every PRM_Agent list has people on it, the no-show model is
 *   trained on at least 40 resolved visits, the recommendations and the
 *   brief exist.
 * - The reset never touches the demo's leads, nor the accounts.
 * - The scenarios are there from the first minute: every segment has
 *   members, the automations show conversion, the vaccination A/B test has
 *   a winner, the campaigns and the finance view have numbers, and the
 *   decision log has people's decisions in it.
 * - A few simulated hours move data through the real entrances and the real
 *   engine: every kind of event the simulator makes happens, messages land in
 *   the demo outbox — and every person in the database is still synthetic.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prm-demo-"));
const dbUrl = `file:${path.join(dir, "test.db")}`;
process.env.DATABASE_URL = dbUrl;

const { resetDemo, assertDemoDatabase, DemoResetRefused } = await import("./seed.server");
const { simulateStep } = await import("./simulator.server");
const { listDemoOutbox } = await import("./outbox.server");
const { isSyntheticIdentity, rng } = await import("./synthetic");
const { agentList } = await import("../agent/drafts.server");
const { latestBrief } = await import("../agent/brief.server");
const { tick } = await import("../engine/runner.server");
const { getDb } = await import("../db/client.server");
const {
  agentInsights,
  agentModels,
  appSettings,
  automationRuns,
  campaigns,
  contacts,
  contactVisits,
  demoLeads,
  engineLog,
  users,
} = await import("../db/schema");
const { DEMO_SEGMENTS, VACCINATION_VARIANTS } = await import("./scenarios");
const { eq, like } = await import("drizzle-orm");

const saved = process.env.PRM_DEMO;
const realFetch = globalThis.fetch;
let fetchCalls = 0;

beforeAll(() => {
  const r = spawnSync(process.execPath, ["scripts/migrate.mjs"], {
    env: { ...process.env, DATABASE_URL: dbUrl, MIGRATIONS_DIR: "./src/lib/db/migrations" },
    encoding: "utf8",
  });
  if (r.status !== 0) throw new Error(r.stderr);
  process.env.PRM_DEMO = "1";
  globalThis.fetch = (async () => {
    fetchCalls++;
    throw new Error("network is off in this test");
  }) as unknown as typeof fetch;
});
afterAll(() => {
  globalThis.fetch = realFetch;
  if (saved === undefined) delete process.env.PRM_DEMO;
  else process.env.PRM_DEMO = saved;
});

const NOW = Date.parse("2026-10-14T10:00:00Z");

describe("the reset", () => {
  test("refuses a database with real-looking patients, and wipes nothing", async () => {
    process.env.DATABASE_URL = dbUrl;
    await getDb().insert(contacts).values({
      id: "real-1",
      prmId: "PRM-1",
      firstName: "Anna",
      lastName: "Nowak",
      email: "anna@clinic-mail.test.invalid",
      phone: "",
      segments: [],
      tags: [],
      createdAt: "2026-01-01",
    });
    await expect(assertDemoDatabase()).rejects.toBeInstanceOf(DemoResetRefused);
    await expect(resetDemo(NOW)).rejects.toBeInstanceOf(DemoResetRefused);
    expect(await getDb().select().from(contacts)).toHaveLength(1);
    await getDb().delete(contacts);
  });

  test("seeds a base on which every PRM_Agent list, the model and the brief have something", async () => {
    process.env.DATABASE_URL = dbUrl;
    const summary = await resetDemo(NOW);
    expect(summary.contacts).toBeGreaterThan(150);
    expect(summary.resolvedVisits).toBeGreaterThanOrEqual(40);

    for (const key of [
      "recall_due",
      "first_visit_no_followup",
      "post_visit_no_reply",
      "drifting",
      "high_risk",
      "no_phone",
    ] as const) {
      const list = await agentList(key, NOW);
      expect({ key, n: list.length }).toEqual({ key, n: expect.any(Number) });
      expect(list.length).toBeGreaterThan(0);
    }

    const model = await getDb()
      .select()
      .from(agentModels)
      .where(eq(agentModels.id, "no-show"))
      .get();
    expect(model?.samples ?? 0).toBeGreaterThanOrEqual(40);
    expect((model?.params as { mode?: string }).mode).toBe("trained");

    const recs = await getDb()
      .select({ signature: agentInsights.signature })
      .from(agentInsights)
      .where(like(agentInsights.signature, "agent:%"));
    const sigs = recs.map((r) => r.signature);
    for (const s of [
      "agent:recall-due",
      "agent:first-visit-no-followup",
      "agent:drifting",
      "agent:post-visit-no-reply",
      "agent:high-risk-visits",
      "agent:no-show-rise:all",
      "agent:open-rate-drop",
      "agent:knowledge-gaps",
    ])
      expect(sigs).toContain(s);

    expect((await latestBrief())?.text.length ?? 0).toBeGreaterThan(50);
    // The database is now marked as the demo's, so the next reset needs no check.
    const marker = await getDb()
      .select()
      .from(appSettings)
      .where(eq(appSettings.key, "demo.database"))
      .get();
    expect(marker?.value).toBe("1");
  }, 60_000);
});

describe("the public demo's leads", () => {
  test("survive the nightly reset, with the accounts", async () => {
    process.env.DATABASE_URL = dbUrl;
    const now = Date.now();
    await getDb().insert(demoLeads).values({
      id: "lead-1",
      email: "prospect@example.test",
      firstName: "Ewa",
      lastName: "Testowa",
      phone: "+48 000111222",
      position: "Kierowniczka",
      facility: "Przychodnia Wzorcowa",
      country: "PL",
      consentText: "zgoda",
      createdAt: now,
      lastSeenAt: now,
    });
    await getDb()
      .insert(users)
      .values({
        id: "visitor-1",
        email: "gosc-test@demo.invalid",
        passwordHash: "x",
        firstName: "Gość",
        lastName: "Demo",
        company: "",
        role: "demo",
        createdAt: new Date(now).toISOString(),
        expiresAt: now + 3_600_000,
      });
    await resetDemo(now);
    const leads = await getDb().select().from(demoLeads);
    expect(leads.map((l) => l.email)).toEqual(["prospect@example.test"]);
    const visitor = await getDb().select().from(users).where(eq(users.id, "visitor-1")).get();
    expect(visitor?.role).toBe("demo");
    // ...and the reset ran: the seed is back.
    expect((await getDb().select().from(contacts)).length).toBeGreaterThan(150);
  }, 60_000);

  test("the reset refuses to run if a later edit stopped keeping them", async () => {
    const { DURABLE_TABLES } = await import("./seed.server");
    expect(DURABLE_TABLES).toContain("demo_leads");
    const source = await Bun.file(new URL("./seed.server.ts", import.meta.url)).text();
    const keep = source.slice(source.indexOf("const KEEP_TABLES"), source.indexOf("]);"));
    for (const name of DURABLE_TABLES) expect(keep).toContain(`"${name}"`);
  });
});

describe("the scenarios, from the first minute", () => {
  test("segments, conversion, the A/B winner, campaigns, finance, the decision log", async () => {
    process.env.DATABASE_URL = dbUrl;
    const now = Date.now();
    await resetDemo(now);
    const { segmentMembers } = await import("../segments/segments.server");
    for (const seg of DEMO_SEGMENTS) {
      const n = (await segmentMembers(seg.id, 500)).length;
      expect({ segment: seg.name, n: n > 0 }).toEqual({ segment: seg.name, n: true });
    }

    const { goalReports } = await import("../engine/goals.server");
    const goals = await goalReports(now);
    for (const id of [
      "demo-auto-welcome",
      "demo-auto-confirm",
      "demo-auto-noshow",
      "demo-auto-survey",
      "demo-auto-recall-cardio",
      "demo-auto-vaccination",
      "demo-auto-abandoned",
    ]) {
      expect({ id, entered: (goals[id]?.entered ?? 0) > 10 }).toEqual({ id, entered: true });
      expect({ id, converted: (goals[id]?.converted ?? 0) > 0 }).toEqual({ id, converted: true });
    }
    const ab = goals["demo-auto-vaccination"];
    const rate = (label: string) => ab.variants.find((v) => v.label === label)?.rate ?? 0;
    expect(ab.variants).toHaveLength(2);
    expect(rate(VACCINATION_VARIANTS.b)).toBeGreaterThan(rate(VACCINATION_VARIANTS.a));

    const { marketingView, financeView } = await import("../reports/roles.server");
    const mv = await marketingView(now);
    expect(mv.splits.some((s) => s.automationId === "demo-auto-vaccination")).toBe(true);
    expect(mv.campaigns.length).toBe(2);
    expect(mv.campaigns.find((c) => c.kind === "newsletter")?.opened ?? 0).toBeGreaterThan(0);
    expect((await getDb().select().from(campaigns)).every((c) => c.status === "sent")).toBe(true);

    const fv = await financeView(now);
    expect(fv.visits.revenue).toBeGreaterThan(0);
    expect(fv.visits.lostRevenue).toBeGreaterThan(0);
    expect(fv.totalCost ?? 0).toBeGreaterThan(0);

    const decisions = (
      await getDb().select().from(engineLog).where(eq(engineLog.kind, "agent"))
    ).filter((l) => l.detail?.decision);
    expect(decisions.length).toBeGreaterThan(0);
    // The AI Agent node's choices are on record, with the reason.
    const routed = await getDb()
      .select()
      .from(engineLog)
      .where(eq(engineLog.automationId, "demo-auto-abandoned"));
    expect(routed.some((l) => l.kind === "agent")).toBe(true);

    for (const c of await getDb().select().from(contacts))
      expect({ id: c.id, ok: isSyntheticIdentity(c) }).toEqual({ id: c.id, ok: true });
  }, 120_000);
});

describe("the simulator", () => {
  test("hours of simulated traffic go through the engine; nothing leaves; everyone is synthetic", async () => {
    process.env.DATABASE_URL = dbUrl;
    const r = rng(42);
    // One clock for the clinic and the engine: twelve hours of a weekday from
    // 9:00 Warsaw, in 30-second steps, the engine ticking every 10 steps — so
    // delays elapse, the send window is open, and patients answer surveys.
    // Twelve, not six: which visit is a no-show follows a hash of its random
    // id, and six hours gave 2–7 of them — about one run in fifty saw none.
    const realNow = Date.now;
    let now = Date.parse("2026-10-14T07:00:00Z");
    // A millisecond per call within a step, as a real clock would move —
    // ids made from the time (`lead-<ms>`) must not collide.
    let drift = 0;
    Date.now = () => now + drift++;
    const total: Record<string, number> = {};
    try {
      await resetDemo(now);
      for (let i = 0; i < 1440; i++) {
        const s = await simulateStep(now, r);
        for (const [k, v] of Object.entries(s)) total[k] = (total[k] ?? 0) + v;
        if (i % 10 === 0) await tick();
        now += 30_000;
        drift = 0;
      }
      await tick();
    } finally {
      Date.now = realNow;
    }

    // Every kind of event the simulator makes, happened.
    for (const kind of [
      "leads",
      "bookings",
      "phoneBookings",
      "synced",
      "abandoned",
      "completed",
      "noShows",
      "cancelled",
      "opens",
      "clicks",
      "replies",
      "surveys",
      "vaccinationInvites",
      "vaccinationBookings",
    ])
      expect({ kind, happened: (total[kind] ?? 0) > 0 }).toEqual({ kind, happened: true });
    expect(total.leads).toBeGreaterThan(20);
    expect(total.bookings).toBeGreaterThan(20);

    // The automations really ran on what the simulator did.
    const runs = await getDb().select().from(automationRuns);
    const by = new Set(runs.map((x) => x.automationId));
    for (const id of [
      "demo-auto-welcome",
      "demo-auto-confirm",
      "demo-auto-survey",
      "demo-auto-nps-branch",
      "demo-auto-vaccination",
      "demo-auto-abandoned",
    ])
      expect({
        id,
        ran: runs.some((x) => x.automationId === id && x.startedAt > now - 13 * 3_600_000),
      }).toEqual({
        id,
        ran: true,
      });
    expect(by.size).toBeGreaterThan(5);

    // Visits from the booking system's sync are named from its doctors and services.
    const synced = await getDb()
      .select()
      .from(contactVisits)
      .where(eq(contactVisits.source, "System rezerwacji"));
    expect(
      synced.some(
        (v) => v.systemVisitId && v.doctor.includes("Demo") === false && v.doctor.length > 0,
      ),
    ).toBe(true);

    const outbox = await listDemoOutbox(1000);
    expect(outbox.some((m) => m.channel === "email")).toBe(true);
    expect(outbox.some((m) => m.channel === "sms")).toBe(true);
    expect(fetchCalls).toBe(0);

    for (const c of await getDb().select().from(contacts))
      expect({ id: c.id, ok: isSyntheticIdentity(c) }).toEqual({ id: c.id, ok: true });
    for (const m of outbox) {
      if (m.channel === "email") expect(m.to.endsWith("@example.test")).toBe(true);
      if (m.channel === "sms") expect(m.to.startsWith("+48000")).toBe(true);
    }
    const visits = await getDb().select().from(contactVisits);
    expect(visits.some((v) => v.source === "Rejestracja online")).toBe(true);
    expect(visits.some((v) => v.source === "Telefon")).toBe(true);
  }, 300_000);
});

describe("demoResetHour", () => {
  test("empty, as .env.example ships it, is the default 3:00 — not midnight", async () => {
    const { demoResetHour } = await import("./mode.server");
    const before = process.env.PRM_DEMO_RESET_HOUR;
    try {
      process.env.PRM_DEMO_RESET_HOUR = "";
      expect(demoResetHour()).toBe(3);
      process.env.PRM_DEMO_RESET_HOUR = "0";
      expect(demoResetHour()).toBe(0);
      process.env.PRM_DEMO_RESET_HOUR = "25";
      expect(demoResetHour()).toBe(3);
    } finally {
      if (before === undefined) delete process.env.PRM_DEMO_RESET_HOUR;
      else process.env.PRM_DEMO_RESET_HOUR = before;
    }
  });
});

describe("the patient queue", () => {
  test("a fresh demo has freed slots, each with somebody to offer it to, the waiting list first", async () => {
    process.env.DATABASE_URL = dbUrl;
    await resetDemo(NOW);
    const { loadPatientQueue } = await import("../agent/queue.server");
    const queue = await loadPatientQueue(NOW);
    expect(queue.length).toBeGreaterThanOrEqual(2);
    for (const slot of queue) {
      expect(slot.startsAt).toBeGreaterThan(NOW);
      expect(slot.candidates.length).toBeGreaterThan(0);
      // Everybody offered a slot can be called.
      expect(slot.candidates.every((c) => c.phone.trim() !== "")).toBe(true);
    }
    const kinds = queue.flatMap((s) => s.candidates.map((c) => c.kind));
    expect(kinds).toContain("same_doctor");
    // A waiting-list patient, where one fits a slot, is offered it before anybody else.
    for (const slot of queue) {
      const first = slot.candidates.findIndex((c) => c.kind === "waitlist");
      if (first > 0)
        expect(slot.candidates.slice(0, first).every((c) => c.kind === "waitlist")).toBe(true);
    }
    // The seeded cancellations start no automation: they are history, not news.
    const cancelledRuns = await getDb()
      .select()
      .from(automationRuns)
      .where(eq(automationRuns.automationId, "demo-auto-cancel"));
    expect(cancelledRuns.every((r) => (r.startedAt ?? 0) <= NOW)).toBe(true);
  });
});

describe("the earlier-slot queue in the demo", () => {
  test("is on from the first minute, with consents, a history — and patients who answer", async () => {
    process.env.DATABASE_URL = dbUrl;
    await resetDemo(NOW);
    const { getSlotQueueSettings, runSlotQueue } = await import("../slots/engine.server");
    const { loadQueueReport, loadSlotPanel } = await import("../slots/panel.server");
    const { answerQueueMessages, OFFER_FATES } = await import("./slot-queue.server");
    const { hashUnit } = await import("./synthetic");
    const { slotOffers, slotReleases } = await import("../db/schema");
    const db = getDb();
    const calls = fetchCalls;

    const settings = await getSlotQueueSettings();
    expect(settings.enabled).toBe(true);
    expect(settings.askConsentBySms).toBe(true);

    // The report has three weeks behind it: filled, lost for each reason, both channels.
    const before = await loadQueueReport(30, NOW);
    expect(before.totals.released).toBe(16);
    expect(before.totals.filledByQueue).toBe(9);
    expect(before.totals.filledOutside).toBe(1);
    expect(before.totals.lostByReason).toEqual({
      late_cancel: 3,
      no_candidates: 1,
      no_acceptance: 2,
    });
    expect(before.channels.sms.accepted).toBe(7);
    expect(before.channels.staff_call.accepted).toBe(2);
    expect(before.totals.medianDaysEarlier).toBeGreaterThan(5);
    expect(before.totals.valueRecoveredGrosze).toBeGreaterThan(0);

    // Consents sit on visits: most upcoming ones have the first, fewer the second,
    // none the second without the first — and nobody is waiting to be asked.
    const visits = await db.select().from(contactVisits);
    const upcoming = visits.filter(
      (v) => (v.startsAt ?? 0) > NOW && v.systemStatus !== "cancelled",
    );
    const earlier = upcoming.filter((v) => v.earlierSlotOptIn === 1);
    expect(earlier.length).toBeGreaterThan(upcoming.length * 0.4);
    expect(earlier.length).toBeLessThan(upcoming.length);
    expect(upcoming.some((v) => v.sameDayCallOptIn === 1)).toBe(true);
    expect(upcoming.every((v) => v.sameDayCallOptIn === 0 || v.earlierSlotOptIn === 1)).toBe(true);
    expect(
      visits.every((v) => v.consentDialog !== "earlier" && v.consentDialog !== "same_day"),
    ).toBe(true);

    // The first pass of the queue: the seeded cancellations become freed slots on offer.
    const first = await runSlotQueue(NOW);
    expect(first.enabled).toBe(true);
    expect(first.released).toBeGreaterThanOrEqual(2);
    const panel = await loadSlotPanel(NOW);
    const live = panel.releases.filter((r) => r.status === "open");
    expect(live.length).toBeGreaterThanOrEqual(2);
    expect(live.flatMap((r) => r.offers).length).toBeGreaterThan(0);
    // Nobody without the consent was offered anything.
    const consenting = new Set(earlier.map((v) => v.id));
    for (const o of await db.select().from(slotOffers)) {
      if (o.id.startsWith("demo-offer-")) continue;
      expect(consenting.has(o.visitId)).toBe(true);
    }

    // Three hours of the patients' side and the queue's clock, ten minutes a step.
    let replies = 0;
    for (let i = 1; i <= 18; i++) {
      const at = NOW + i * 10 * 60 * 1000;
      const step = await answerQueueMessages(at);
      replies += step.offerReplies;
      await runSlotQueue(at);
    }

    const offers = (await db.select().from(slotOffers)).filter((o) => !o.id.startsWith("demo-"));
    const releases = (await db.select().from(slotReleases)).filter(
      (r) => !r.id.startsWith("demo-"),
    );
    // Every answer is the one the offer's own fate fixes — never a random one.
    const answered = offers.filter((o) => o.channel === "sms" && o.rawResponse !== "");
    expect(answered.length).toBeLessThanOrEqual(replies);
    for (const o of answered) {
      const fate = hashUnit(`offer:${o.id}`);
      expect(fate).toBeLessThan(OFFER_FATES.accept + OFFER_FATES.decline + OFFER_FATES.unclear);
      if (o.status === "declined") {
        expect(fate).toBeGreaterThanOrEqual(OFFER_FATES.accept);
        expect(fate).toBeLessThan(OFFER_FATES.accept + OFFER_FATES.decline);
      }
    }
    // A slot is never given twice, and whoever got it has the visit moved.
    const after = await db.select().from(contactVisits);
    for (const r of releases) {
      const accepted = offers.filter((o) => o.releaseId === r.id && o.status === "accepted");
      expect(accepted.length).toBeLessThanOrEqual(1);
      if (r.status !== "filled" || accepted.length === 0) continue;
      const won = accepted[0];
      const old = after.find((v) => v.id === won.visitId);
      expect(old?.systemStatus).toBe("cancelled");
      const moved = after.filter(
        (v) =>
          v.contactId === won.contactId &&
          v.startsAt === r.startsAt &&
          v.systemStatus !== "cancelled",
      );
      expect(moved.length).toBe(1);
      // The visit the winner left is itself a freed slot now — the chain.
      expect(releases.some((x) => x.visitId === won.visitId)).toBe(true);
    }
    // Every message went to the demo outbox; nothing reached the network.
    expect(fetchCalls).toBe(calls);
    const outbox = await listDemoOutbox(500);
    expect(outbox.length).toBeGreaterThan(0);
  });
});
