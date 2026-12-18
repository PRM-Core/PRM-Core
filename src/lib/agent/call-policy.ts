/**
 * A call-list policy — the place where an installation decides which upcoming
 * visits deserve a phone call from the front desk, and why.
 *
 * Without a policy the product keeps its own rule: every visit whose no-show
 * risk is at least 30% is on the list (`HIGH_RISK` in `drafts.server.ts`).
 * A policy replaces that rule. It sees each scored upcoming visit once and
 * answers with an **assignment**: an arm ("call", "hold", …), whether the
 * visit goes on the call list, what the call is worth and a sentence the
 * front desk reads. The product stores the assignment, keeps the arm for the
 * life of the visit, records how the visit ended, and shows the policy's own
 * report — so a policy can learn from what happened after its decisions.
 *
 * Pure types: the storage and the nightly run are in `call-policy.server.ts`.
 * Policies live in `src/lib/agent/policies/*.policy.ts` (found at build time)
 * or are registered from code; the product itself ships none.
 */

/**
 * One scored upcoming visit, as a policy sees it. No name, phone number or
 * e-mail — only whether there is a number to call at all.
 */
export interface PolicyVisit {
  visitId: string;
  contactId: string;
  startsAt: number;
  /** The contact has a phone number: without one a call cannot be made. */
  hasPhone: boolean;
  /** The visit's price in grosze, when the booking system gave one. */
  priceGrosze: number | null;
  /** No-show probability from the installation's model, 0–1. */
  probability: number;
  /** The factors that moved the score most, signed: + raises the risk. */
  factors: { feature: string; contribution: number }[];
}

/** How a visit with an assignment ended. */
export type AssignmentOutcome = "attended" | "no_show" | "cancelled" | "gone";

/** A past assignment with its outcome — what a policy learns from. */
export interface ResolvedAssignment {
  visitId: string;
  arm: string;
  onCallList: boolean;
  probability: number;
  priceGrosze: number | null;
  valueGrosze: number | null;
  detail: Record<string, unknown>;
  assignedAt: number;
  outcome: AssignmentOutcome;
  resolvedAt: number;
}

/** A policy's answer for one visit. A visit it leaves out gets no assignment. */
export interface PolicyDecision {
  visitId: string;
  /** The policy's own name for what it chose: "call", "hold", … */
  arm: string;
  onCallList: boolean;
  /** What the call is expected to be worth, in grosze; orders the list. */
  valueGrosze: number | null;
  /** One sentence for the front desk, in the installation's language. */
  reason: string;
  /** Whatever the policy wants back when the visit is resolved. */
  detail?: Record<string, unknown>;
}

export interface PolicyReport {
  title: string;
  /** One or two sentences, plain language. */
  summary: string;
  metrics: { label: string; value: string; note?: string }[];
}

export interface PolicyInput {
  now: number;
  /** Scored upcoming visits that have no assignment yet. */
  visits: PolicyVisit[];
  /** Every resolved assignment of this policy, oldest first. */
  history: ResolvedAssignment[];
}

export interface CallListPolicy {
  /** Stable id, stored with every assignment. */
  id: string;
  /** Off (false) leaves the product's own rule in force. Read on every run. */
  enabled(): boolean;
  decide(input: PolicyInput): PolicyDecision[] | Promise<PolicyDecision[]>;
  /** The policy's own account of its results; null when it has nothing to say. */
  report?(input: { now: number; history: ResolvedAssignment[] }): PolicyReport | null;
}

/** A module in `policies/*.policy.ts`. */
export interface CallListPolicyModule {
  policy: CallListPolicy;
}
