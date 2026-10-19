import process from "node:process";
import { eq } from "drizzle-orm";
import { getDb } from "../db/client.server";
import { appSettings } from "../db/schema";
import {
  AiProviderError,
  priceCall,
  type AiCompleteInput,
  type AiProvider,
} from "../ai/provider.server";
import { warsawDay } from "../visits/warsaw-time";
import { t } from "@/lib/i18n";

/**
 * A hard daily ceiling in US dollars for a public demo on Claude
 * (`PRM_AI_MODE=demo-claude`). A public page now costs money per click, so
 * on top of the per-visitor budget and the installation's daily run limit,
 * the day's spend — priced from each answer's real token usage at Claude's
 * list prices (`priceCall`) — stops new model calls once it reaches
 * `PRM_DEMO_AI_DAILY_USD` (10 by default). The day is Warsaw's.
 *
 * The ledger is one `app_settings` row per day, kept in memory and written
 * through after each answer: a restart does not reset the day's spend, and
 * calls running in parallel add up in one place.
 */

const KEY_PREFIX = "ai.demo.spend.";

/** `PRM_DEMO_AI_DAILY_USD`, 10 by default; 0 stops every call. */
export function demoDailyUsdCap(): number {
  const raw = (process.env.PRM_DEMO_AI_DAILY_USD ?? "").trim();
  const n = Number(raw);
  return raw !== "" && Number.isFinite(n) && n >= 0 && n <= 100_000 ? n : 10;
}

interface Ledger {
  day: string;
  usd: number;
}

const STATE = Symbol.for("prm.demo.spend");

function memory(): { ledger: Ledger | null } {
  const g = globalThis as unknown as Record<symbol, { ledger: Ledger | null } | undefined>;
  g[STATE] ??= { ledger: null };
  return g[STATE]!;
}

async function ledger(now: number): Promise<Ledger> {
  const m = memory();
  const day = warsawDay(now);
  if (m.ledger?.day === day) return m.ledger;
  const row = await getDb()
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, KEY_PREFIX + day))
    .get();
  m.ledger = { day, usd: Number(row?.value) || 0 };
  return m.ledger;
}

export async function spentToday(now = Date.now()): Promise<number> {
  return (await ledger(now)).usd;
}

export async function addSpend(usd: number, now = Date.now()): Promise<void> {
  if (!(usd > 0)) return;
  const l = await ledger(now);
  l.usd += usd;
  const value = l.usd.toFixed(6);
  await getDb()
    .insert(appSettings)
    .values({ key: KEY_PREFIX + l.day, value })
    .onConflictDoUpdate({ target: appSettings.key, set: { value } });
}

export interface SpendCapState {
  over: boolean;
  usd: number;
  cap: number;
  reason: string;
}

export async function spendCapState(now = Date.now()): Promise<SpendCapState> {
  const usd = await spentToday(now);
  const cap = demoDailyUsdCap();
  return {
    over: usd >= cap,
    usd,
    cap,
    reason: t(
      "Limit AI na dziś w tym demo został wykorzystany. Funkcje AI wrócą jutro — reszta systemu działa bez przerwy.",
    ),
  };
}

/** Refuses a call once the day's cap is spent, and books what each answer cost. */
export function withSpendCap(provider: AiProvider, model: string): AiProvider {
  return {
    id: provider.id,
    supportsWebSearch: provider.supportsWebSearch,
    async complete(input: AiCompleteInput) {
      const state = await spendCapState();
      if (state.over) throw new AiProviderError(state.reason, provider.id);
      const completion = await provider.complete(input);
      await addSpend(priceCall(provider.id, model, completion.usage));
      return completion;
    },
  };
}

/** For tests. */
export function resetSpendMemory(): void {
  memory().ledger = null;
}
