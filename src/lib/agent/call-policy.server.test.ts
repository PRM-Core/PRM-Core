/**
 * A call-list policy on the nightly run: its decisions are stored once and
 * kept, the visits' outcomes are written back, the "high risk" list becomes
 * the policy's list, and without a policy the 30% rule stays. Own temp
 * database, no network; the policy here is a stand-in registered from code.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { CallListPolicy, PolicyInput } from "./call-policy";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prm-call-policy-"));
const dbUrl = `file:${path.join(dir, "test.db")}`;
process.env.DATABASE_URL = dbUrl;

const {
  activeCallListPolicy,
  callPolicyReport,
  registerCallListPolicy,
  runCallListPolicy,
  unregisterCallListPolicy,
} = await import("./call-policy.server");
const { agentList } = await import("./drafts.server");
const { getDb } = await import("../db/client.server");
const { agentAssignments, agentScores, contacts, contactVisits, engineLog } =
  await import("../db/schema");
const { eq } = await import("drizzle-orm");

const NOW = Date.parse("2026-12-18T10:00:00Z");
const DAY = 24 * 60 * 60 * 1000;

const person = (id: string) => ({
  id,
  prmId: `PRM-${id}`,
  firstName: "Anna",
  lastName: "Testowa",
  email: `${id}@example.invalid`,
  phone: "+48000100200",
  segments: [] as string[],
  tags: [] as string[],
  source: "test",
  medium: "",
  campaign: "",
  createdAt: "2025-01-01",
  status: "patient",
  customFields: {},
});
const visit = (id: string, contactId: string, daysFromNow: number, priceGrosze: number | null) => ({
  id,
  contactId,
  externalId: id,
  title: "Konsultacja",
  doctor: "lek. Jan Kowalski",
  specialization: "Internista",
  location: "",
  startsAt: NOW + daysFromNow * DAY,
  source: "testsys",
  systemStatus: "booked",
  createdAt: NOW - 10 * DAY,
  priceGrosze,
  systemVisitId: null,
  stateEventSent: "",
});
const score = (visitId: string, contactId: string, value: number) => ({
  id: `no-show:${visitId}`,
  kind: "no-show",
  contactId,
  visitId,
  score: value,
  factors: [{ feature: "firstVisit", contribution: 0.4 }],
  computedAt: NOW,
});

let seen: PolicyInput[] = [];
let on = true;
/** Calls every visit at 20% or more, holds the rest; a call is worth risk × price. */
const standIn: CallListPolicy = {
  id: "stand-in",
  enabled: () => on,
  decide(input) {
    seen.push(input);
    return input.visits.map((v) => {
      const call = v.probability >= 0.2;
      return {
        visitId: v.visitId,
        arm: call ? "call" : "hold",
        onCallList: call,
        valueGrosze: Math.round(v.probability * (v.priceGrosze ?? 10_000)),
        reason: call ? "worth a call" : "held",
        detail: { drawn: v.visitId },
      };
    });
  },
  report: ({ history }) => ({
    title: "Stand-in",
    summary: `${history.length} resolved`,
    metrics: [{ label: "resolved", value: String(history.length) }],
  }),
};

beforeAll(() => {
  const r = spawnSync(process.execPath, ["scripts/migrate.mjs"], {
    env: { ...process.env, DATABASE_URL: dbUrl, MIGRATIONS_DIR: "./src/lib/db/migrations" },
    encoding: "utf8",
  });
  if (r.status !== 0) throw new Error(r.stderr);
});
beforeEach(async () => {
  process.env.DATABASE_URL = dbUrl;
  const db = getDb();
  for (const table of [agentAssignments, agentScores, contactVisits, contacts, engineLog])
    await db.delete(table);
  await db.insert(contacts).values(["a", "b", "c"].map(person));
  await db
    .insert(contactVisits)
    .values([
      visit("v-a", "a", 3, 30_000),
      visit("v-b", "b", 2, 10_000),
      visit("v-c", "c", 4, null),
    ]);
  await db
    .insert(agentScores)
    .values([score("v-a", "a", 0.25), score("v-b", "b", 0.4), score("v-c", "c", 0.1)]);
  seen = [];
  on = true;
  registerCallListPolicy(standIn);
});
afterEach(() => unregisterCallListPolicy("stand-in"));

describe("without a policy", () => {
  test("nothing runs and the list is the 30% rule", async () => {
    unregisterCallListPolicy("stand-in");
    expect(activeCallListPolicy()).toBeNull();
    expect(await runCallListPolicy(NOW)).toBeNull();
    const list = await agentList("high_risk", NOW);
    expect(list.map((r) => r.contactId)).toEqual(["b"]);
    expect(list[0].valueGrosze).toBeUndefined();
    expect(await callPolicyReport(NOW)).toBeNull();
  });

  test("a policy that is switched off counts as none", async () => {
    on = false;
    expect(await runCallListPolicy(NOW)).toBeNull();
    expect(await getDb().select().from(agentAssignments)).toHaveLength(0);
  });
});

describe("with a policy", () => {
  test("decisions are stored and the list is the policy's, most valuable call first", async () => {
    const run = await runCallListPolicy(NOW);
    expect(run).toEqual({ policy: "stand-in", resolved: 0, assigned: 3, onCallList: 2 });
    // The policy sees the visit and its score — no name, phone or e-mail.
    expect(Object.keys(seen[0].visits[0]).sort()).toEqual(
      [
        "contactId",
        "factors",
        "hasPhone",
        "priceGrosze",
        "probability",
        "startsAt",
        "visitId",
      ].sort(),
    );
    expect(seen[0].visits.every((v) => v.hasPhone === true)).toBe(true);
    const list = await agentList("high_risk", NOW);
    // a: 25% × 300 zł = 75 zł; b: 40% × 100 zł = 40 zł; c is held.
    expect(list.map((r) => [r.contactId, r.valueGrosze, r.policyReason])).toEqual([
      ["a", 7500, "worth a call"],
      ["b", 4000, "worth a call"],
    ]);
    expect(list[0].probability).toBe(0.25);
  });

  test("an arm is drawn once: the next night's score does not move it", async () => {
    await runCallListPolicy(NOW);
    await getDb().update(agentScores).set({ score: 0.9 }).where(eq(agentScores.visitId, "v-c"));
    const second = await runCallListPolicy(NOW + DAY);
    expect(second?.assigned).toBe(0);
    expect(seen[1].visits).toHaveLength(0);
    const held = await getDb()
      .select()
      .from(agentAssignments)
      .where(eq(agentAssignments.visitId, "v-c"))
      .get();
    expect(held?.arm).toBe("hold");
    expect(held?.probability).toBe(0.1);
  });

  test("outcomes are written back and handed to the policy as history", async () => {
    await runCallListPolicy(NOW);
    const db = getDb();
    await db
      .update(contactVisits)
      .set({ systemStatus: "completed" })
      .where(eq(contactVisits.id, "v-a"));
    await db
      .update(contactVisits)
      .set({ systemStatus: "cancelled" })
      .where(eq(contactVisits.id, "v-c"));
    // v-b stays "booked" past its start and the grace period: a no-show.
    const later = NOW + 5 * DAY;
    const run = await runCallListPolicy(later);
    expect(run?.resolved).toBe(3);
    const history = seen[seen.length - 1].history;
    expect(history.map((h) => [h.visitId, h.arm, h.outcome]).sort()).toEqual([
      ["v-a", "call", "attended"],
      ["v-b", "call", "no_show"],
      ["v-c", "hold", "cancelled"],
    ]);
    expect(history[0].detail).toEqual({ drawn: history[0].visitId });
    // Visits that are over leave the call list.
    expect(await agentList("high_risk", later)).toHaveLength(0);
    expect((await callPolicyReport(later))?.summary).toBe("3 resolved");
  });

  test("a visit deleted from the booking system is closed as gone", async () => {
    await runCallListPolicy(NOW);
    await getDb().delete(contactVisits).where(eq(contactVisits.id, "v-a"));
    await runCallListPolicy(NOW + DAY);
    const row = await getDb()
      .select()
      .from(agentAssignments)
      .where(eq(agentAssignments.visitId, "v-a"))
      .get();
    expect(row?.outcome).toBe("gone");
  });

  test("a policy that throws is logged and nothing is stored", async () => {
    unregisterCallListPolicy("stand-in");
    registerCallListPolicy({
      id: "broken",
      enabled: () => true,
      decide: () => {
        throw new Error("boom");
      },
    });
    expect(await runCallListPolicy(NOW)).toBeNull();
    unregisterCallListPolicy("broken");
    expect(await getDb().select().from(agentAssignments)).toHaveLength(0);
    const logs = await getDb().select().from(engineLog);
    expect(logs.some((l) => l.kind === "error" && l.message.includes("boom"))).toBe(true);
  });
});
