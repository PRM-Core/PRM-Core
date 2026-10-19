import process from "node:process";
import { aiMode } from "./boundary.server";
import { t } from "@/lib/i18n";

/**
 * One queue in front of the model, for every caller.
 *
 * A local model serves a few requests at a time (Ollama's
 * `OLLAMA_NUM_PARALLEL`, often 1). Without a queue of our own, ten people
 * clicking at once would all wait on the model server's queue, invisibly,
 * until a timeout — and the engine's background work (triage, summaries
 * written ahead of a visit, agent nodes) would compete with them on equal
 * terms. So:
 *
 * - at most `PRM_AI_PARALLEL` completions run at once (1 by default — set it
 *   to the model server's own parallelism);
 * - a person's request goes ahead of background work: a waiting live call is
 *   always served before a waiting background one, first come first served
 *   within each;
 * - nobody waits forever: after `PRM_AI_QUEUE_WAIT_SECONDS` (180 by
 *   default) a person's call gives up with a message saying the agent is
 *   busy; the engine's own calls give way after 15 s and use their rules;
 * - `queueStatus` tells a waiting person where they stand, so the screen can
 *   say "queued, second in line" instead of spinning in silence.
 *
 * In the process, like the sign-in throttle: one application process serves
 * the installation.
 */

export interface QueueWho {
  /** The signed-in user the call is for; null for the engine's own work. */
  userId: string | null;
  /** A person waits for the answer on a screen. */
  live: boolean;
}

interface Waiter extends QueueWho {
  start: () => void;
}

interface State {
  running: QueueWho[];
  waiting: Waiter[];
}

const KEY = Symbol.for("prm.ai.model-queue");

function state(): State {
  const g = globalThis as unknown as Record<symbol, State | undefined>;
  g[KEY] ??= { running: [], waiting: [] };
  return g[KEY]!;
}

function intEnv(name: string, fallback: number, min: number, max: number): number {
  const raw = (process.env[name] ?? "").trim();
  const n = Number(raw);
  return raw !== "" && Number.isInteger(n) && n >= min && n <= max ? n : fallback;
}

/**
 * Completions at once; `PRM_AI_PARALLEL`, 1 by default (1–16) — a local
 * model serves one at a time. Claude on a public demo serves many: 4 there,
 * unless set.
 */
export function modelParallel(): number {
  return intEnv("PRM_AI_PARALLEL", aiMode() === "demo-claude" ? 4 : 1, 1, 16);
}

/** How long a call may wait for its turn; `PRM_AI_QUEUE_WAIT_SECONDS`, 180 by default (10–1800). */
export function queueWaitMs(): number {
  return intEnv("PRM_AI_QUEUE_WAIT_SECONDS", 180, 10, 1800) * 1000;
}

/**
 * The engine's own calls (triage, agent nodes) are awaited by its tick, and
 * each has a rule to fall back on: behind people they wait briefly, then give
 * way, so automations do not stall while visitors ask questions.
 */
const BACKGROUND_WAIT_MS = 15_000;

function waitLimit(who: QueueWho): number {
  return who.live ? queueWaitMs() : Math.min(BACKGROUND_WAIT_MS, queueWaitMs());
}

export class ModelBusyError extends Error {
  constructor() {
    super(
      t(
        "PRM_Agent ma teraz dużo pytań naraz i Twoje nie doczekało się kolejki. Spróbuj ponownie za minutę — reszta systemu działa bez przerwy.",
      ),
    );
    this.name = "ModelBusyError";
  }
}

function next(): void {
  const s = state();
  while (s.running.length < modelParallel() && s.waiting.length > 0) {
    const i = s.waiting.findIndex((w) => w.live);
    const [w] = s.waiting.splice(i >= 0 ? i : 0, 1);
    w.start();
  }
}

/** Runs `fn` when a slot is free; throws `ModelBusyError` when the wait runs out. */
export async function withModelSlot<T>(who: QueueWho, fn: () => Promise<T>): Promise<T> {
  const s = state();
  const slot: QueueWho = { userId: who.userId, live: who.live };
  if (s.running.length >= modelParallel() || s.waiting.length > 0) {
    await new Promise<void>((resolve, reject) => {
      const waiter: Waiter = {
        ...slot,
        start: () => {
          clearTimeout(timer);
          resolve();
        },
      };
      const timer = setTimeout(() => {
        const i = s.waiting.indexOf(waiter);
        if (i >= 0) s.waiting.splice(i, 1);
        reject(new ModelBusyError());
      }, waitLimit(who));
      s.waiting.push(waiter);
      // A free slot and an empty queue ahead: start at once.
      next();
    });
  }
  s.running.push(slot);
  try {
    return await fn();
  } finally {
    const i = s.running.indexOf(slot);
    if (i >= 0) s.running.splice(i, 1);
    next();
  }
}

export interface QueueStatus {
  /** Completions running now, anybody's. */
  running: number;
  /** Calls waiting for a slot, anybody's. */
  waiting: number;
  /** This user's place among the waiting live calls (1 = next); null when not waiting. */
  position: number | null;
  /** This user has a completion running now. */
  answering: boolean;
}

export function queueStatus(userId: string | null): QueueStatus {
  const s = state();
  // Live calls are served first, so a person's place counts live waiters only.
  const live = s.waiting.filter((w) => w.live);
  const i = userId ? live.findIndex((w) => w.userId === userId) : -1;
  return {
    running: s.running.length,
    waiting: s.waiting.length,
    position: i >= 0 ? i + 1 : null,
    answering: !!userId && s.running.some((r) => r.userId === userId),
  };
}

/** For tests. */
export function resetModelQueue(): void {
  const s = state();
  s.running = [];
  s.waiting = [];
}
