import { and, asc, eq, inArray } from "drizzle-orm";
import { getDb } from "../db/client.server";
import { agentAssignments, agentScores, contacts, contactVisits } from "../db/schema";
import { logStep } from "../engine/log.server";
import type {
  AssignmentOutcome,
  CallListPolicy,
  CallListPolicyModule,
  PolicyReport,
  PolicyVisit,
  ResolvedAssignment,
} from "./call-policy";
import { outcome } from "./signals.server";
import { t } from "@/lib/i18n";

/**
 * The storage and the nightly run of a call-list policy (see `call-policy.ts`).
 *
 * Each night, after the no-show scores: visits that are over get their
 * outcome written to their assignment; the policy then decides for every
 * scored upcoming visit that has no assignment yet. An assignment is written
 * once — the arm never changes, whatever the next night's score is — so a
 * policy that draws at random compares like with like.
 */

/**
 * Policies found at build time in `policies/*.policy.ts`. Vite rewrites the
 * glob; outside Vite (unit tests, scripts) there are none and a policy is
 * registered from code.
 */
const POLICIES: CallListPolicy[] = (() => {
  try {
    return Object.values(
      import.meta.glob<CallListPolicyModule>("./policies/*.policy.ts", { eager: true }),
    )
      .map((m) => m?.policy)
      .filter((p): p is CallListPolicy => !!p);
  } catch {
    return [];
  }
})();

/** Register a policy from code — for tests and for modules outside `policies/`. */
export function registerCallListPolicy(policy: CallListPolicy): void {
  if (!POLICIES.some((p) => p.id === policy.id)) POLICIES.push(policy);
}

/** Forget a registered policy — for tests. */
export function unregisterCallListPolicy(id: string): void {
  const i = POLICIES.findIndex((p) => p.id === id);
  if (i >= 0) POLICIES.splice(i, 1);
}

/** The policy in force: the first one that is switched on, or null. */
export function activeCallListPolicy(): CallListPolicy | null {
  return POLICIES.find((p) => p.enabled()) ?? null;
}

async function history(policyId: string): Promise<ResolvedAssignment[]> {
  const rows = await getDb()
    .select()
    .from(agentAssignments)
    .where(eq(agentAssignments.policy, policyId))
    .orderBy(asc(agentAssignments.assignedAt));
  return rows
    .filter((r) => r.outcome !== "" && r.resolvedAt !== null)
    .map((r) => ({
      visitId: r.visitId,
      arm: r.arm,
      onCallList: r.onCallList === 1,
      probability: r.probability,
      priceGrosze: r.priceGrosze,
      valueGrosze: r.valueGrosze,
      detail: r.detail,
      assignedAt: r.assignedAt,
      outcome: r.outcome as AssignmentOutcome,
      resolvedAt: r.resolvedAt as number,
    }));
}

/** Writes the outcome of every assigned visit that is over. Returns how many. */
async function resolveOutcomes(policyId: string, now: number): Promise<number> {
  const db = getDb();
  const open = await db
    .select()
    .from(agentAssignments)
    .where(and(eq(agentAssignments.policy, policyId), eq(agentAssignments.outcome, "")));
  if (open.length === 0) return 0;
  const visits = new Map<string, typeof contactVisits.$inferSelect>();
  const ids = open.map((a) => a.visitId);
  for (let i = 0; i < ids.length; i += 400)
    for (const v of await db
      .select()
      .from(contactVisits)
      .where(inArray(contactVisits.id, ids.slice(i, i + 400))))
      visits.set(v.id, v);
  let resolved = 0;
  for (const a of open) {
    const v = visits.get(a.visitId);
    let result: AssignmentOutcome | null = null;
    if (!v) result = "gone";
    else if (v.systemStatus === "cancelled") result = "cancelled";
    else {
      // The same reading the model is trained on: a no-show only once the
      // grace period after the start has passed.
      const o = outcome(v, now);
      if (o === 1) result = "no_show";
      else if (o === 0 && (v.startsAt ?? now) <= now) result = "attended";
    }
    if (!result) continue;
    await db
      .update(agentAssignments)
      .set({ outcome: result, resolvedAt: now })
      .where(eq(agentAssignments.id, a.id));
    resolved++;
  }
  return resolved;
}

export interface CallPolicyRun {
  policy: string;
  resolved: number;
  assigned: number;
  onCallList: number;
}

/**
 * One nightly pass of the policy in force; null when there is none. Never
 * throws: a policy's failure is logged and the product's own rule stays
 * visible on the list for visits it did not reach.
 */
export async function runCallListPolicy(now = Date.now()): Promise<CallPolicyRun | null> {
  const policy = activeCallListPolicy();
  if (!policy) return null;
  const db = getDb();
  try {
    const resolved = await resolveOutcomes(policy.id, now);
    const scores = await db.select().from(agentScores).where(eq(agentScores.kind, "no-show"));
    const assigned = new Set(
      (
        await db
          .select({ visitId: agentAssignments.visitId })
          .from(agentAssignments)
          .where(eq(agentAssignments.policy, policy.id))
      ).map((r) => r.visitId),
    );
    const fresh = scores.filter((s) => s.visitId && !assigned.has(s.visitId));
    const visits = new Map<string, typeof contactVisits.$inferSelect>();
    const ids = fresh.map((s) => s.visitId as string);
    for (let i = 0; i < ids.length; i += 400)
      for (const v of await db
        .select()
        .from(contactVisits)
        .where(inArray(contactVisits.id, ids.slice(i, i + 400))))
        visits.set(v.id, v);
    // Only whether a number exists reaches the policy, never the number.
    const withPhone = new Set<string>();
    const contactIds = [...new Set(fresh.map((s) => s.contactId))];
    for (let i = 0; i < contactIds.length; i += 400)
      for (const c of await db
        .select({ id: contacts.id, phone: contacts.phone })
        .from(contacts)
        .where(inArray(contacts.id, contactIds.slice(i, i + 400))))
        if ((c.phone ?? "").trim() !== "") withPhone.add(c.id);
    const input: PolicyVisit[] = [];
    for (const s of fresh) {
      const v = visits.get(s.visitId as string);
      if (!v || v.startsAt === null) continue;
      input.push({
        visitId: v.id,
        contactId: s.contactId,
        startsAt: v.startsAt,
        hasPhone: withPhone.has(s.contactId),
        priceGrosze: v.priceGrosze ?? null,
        probability: s.score,
        factors: s.factors,
      });
    }
    const known = new Map(input.map((v) => [v.visitId, v]));
    const decisions = await policy.decide({
      now,
      visits: input,
      history: await history(policy.id),
    });
    const rows = decisions
      .filter((d) => known.has(d.visitId))
      .map((d) => {
        const v = known.get(d.visitId) as PolicyVisit;
        return {
          id: `${policy.id}:${d.visitId}`,
          policy: policy.id,
          visitId: d.visitId,
          contactId: v.contactId,
          arm: d.arm,
          onCallList: d.onCallList ? 1 : 0,
          valueGrosze: d.valueGrosze === null ? null : Math.round(d.valueGrosze),
          probability: v.probability,
          priceGrosze: v.priceGrosze,
          reason: d.reason,
          detail: d.detail ?? {},
          startsAt: v.startsAt,
          assignedAt: now,
        };
      });
    for (let i = 0; i < rows.length; i += 200)
      await db
        .insert(agentAssignments)
        .values(rows.slice(i, i + 200))
        .onConflictDoNothing();
    return {
      policy: policy.id,
      resolved,
      assigned: rows.length,
      onCallList: rows.filter((r) => r.onCallList === 1).length,
    };
  } catch (err) {
    await logStep({
      kind: "error",
      message: t("PRM_Agent: polityka listy telefonów „{policy}” nie zadziałała: {err}", {
        policy: policy.id,
        err: err instanceof Error ? err.message : String(err),
      }),
      detail: { source: "call-policy", policy: policy.id },
    });
    return null;
  }
}

/** The call list as the policy in force made it: open assignments, most valuable first. */
export async function policyCallList(
  now = Date.now(),
): Promise<(typeof agentAssignments.$inferSelect)[] | null> {
  const policy = activeCallListPolicy();
  if (!policy) return null;
  const rows = await getDb()
    .select()
    .from(agentAssignments)
    .where(
      and(
        eq(agentAssignments.policy, policy.id),
        eq(agentAssignments.outcome, ""),
        eq(agentAssignments.onCallList, 1),
      ),
    );
  return rows
    .filter((r) => r.startsAt > now)
    .sort((a, b) => (b.valueGrosze ?? 0) - (a.valueGrosze ?? 0) || a.startsAt - b.startsAt)
    .slice(0, 200);
}

/** The report of the policy in force, or null. */
export async function callPolicyReport(now = Date.now()): Promise<PolicyReport | null> {
  const policy = activeCallListPolicy();
  if (!policy?.report) return null;
  return policy.report({ now, history: await history(policy.id) });
}
