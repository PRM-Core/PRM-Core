import { AsyncLocalStorage } from "node:async_hooks";
import process from "node:process";
import { t } from "@/lib/i18n";

/**
 * Which signed-in user — and whether a public demo's visitor — the current
 * request runs for, and how many model calls each visitor has made.
 *
 * Visitors of a public demo are anonymous, and each click on "summarise",
 * "suggest a reply" or a Copilot question runs a model on hardware the demo's
 * operator pays for. So every visitor gets a budget of model calls, on top of
 * the installation's daily limit (`isOverDailyLimit`). The gate in
 * `require-user.ts` runs a visitor's server function inside `runAsVisitor`;
 * `getAiConfig` (ai/settings.server.ts) reads `currentVisitor()` and counts
 * every completion against the budget, so no feature can call the model
 * around it. Background work — the engine, the summaries written ahead of a
 * visit — runs outside any visitor and costs no visitor anything.
 *
 * The counter lives in the process, like the sign-in throttle: a restart
 * forgets it, which is acceptable for a demo, and keeps a click from being a
 * database write.
 */

interface RequesterStore {
  userId: string;
  /** A visitor of the public demo (role `demo`), with a model budget. */
  visitor: boolean;
}

const KEY = Symbol.for("prm.demo.visitor");

interface State {
  als: AsyncLocalStorage<RequesterStore>;
  calls: Map<string, number>;
}

function state(): State {
  const g = globalThis as unknown as Record<symbol, State | undefined>;
  g[KEY] ??= { als: new AsyncLocalStorage<RequesterStore>(), calls: new Map() };
  return g[KEY]!;
}

/**
 * Runs a server function as the signed-in user it serves — set by both gates
 * in `require-user.ts` for everybody. The model queue (`ai/model-queue.server.ts`)
 * puts such calls, a person waiting on a screen, ahead of the engine's own.
 */
export function runAsRequester<T>(userId: string, visitor: boolean, fn: () => T): T {
  return state().als.run({ userId, visitor }, fn);
}

export function runAsVisitor<T>(userId: string, fn: () => T): T {
  return runAsRequester(userId, true, fn);
}

/** The signed-in user this request serves; undefined for the engine's own work. */
export function currentRequester(): RequesterStore | undefined {
  return state().als.getStore();
}

/** The public demo's visitor this request serves, if it is one. */
export function currentVisitor(): RequesterStore | undefined {
  const store = state().als.getStore();
  return store?.visitor ? store : undefined;
}

/** Model calls a visitor may make; `PRM_DEMO_AI_CALLS_PER_VISITOR`, 20 by default (0 = none). */
export function visitorModelBudget(): number {
  const raw = (process.env.PRM_DEMO_AI_CALLS_PER_VISITOR ?? "").trim();
  const n = Number(raw);
  return raw !== "" && Number.isInteger(n) && n >= 0 && n <= 10_000 ? n : 20;
}

export function visitorModelCalls(userId: string): number {
  return state().calls.get(userId) ?? 0;
}

export interface VisitorBudget {
  over: boolean;
  used: number;
  limit: number;
  reason: string;
}

export function visitorBudget(userId: string): VisitorBudget {
  const used = visitorModelCalls(userId);
  const limit = visitorModelBudget();
  return {
    over: used >= limit,
    used,
    limit,
    reason: t(
      "W publicznym demo każdy odwiedzający ma {limit} wywołań modelu językowego na wizytę — ten limit już wykorzystano. Reszta systemu działa dalej, a podsumowania pacjentów przygotowane wcześniej są nadal widoczne.",
      { limit },
    ),
  };
}

/** Counts one model call; refuses (returns the budget's state) when none is left. */
export function takeVisitorModelCall(userId: string): VisitorBudget {
  const budget = visitorBudget(userId);
  if (budget.over) return budget;
  state().calls.set(userId, budget.used + 1);
  return { ...budget, used: budget.used + 1 };
}

/** For tests. */
export function resetVisitorModelCalls(): void {
  state().calls.clear();
}
