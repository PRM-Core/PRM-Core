import process from "node:process";
import { and, eq, gte, like, sql } from "drizzle-orm";
import { getDb } from "../db/client.server";
import { agentDirections, aiSettings, automations, engineLog } from "../db/schema";
import type { AiProviderId } from "../db/schema";
import { localProvider } from "./local.server";
import { aiMode, localEndpoint } from "./boundary.server";
import type { AiMode } from "./boundary";
import { redactText } from "./redact";
import {
  AiProviderError,
  PROVIDER_ENV_VARS,
  type AiCompleteInput,
  type AiProvider,
} from "./provider.server";
import { t } from "@/lib/i18n";

// Resolves the provider PRM_Agent runs on and enforces the data boundary
// (PRM_AI_MODE). There is one provider: a model endpoint inside the clinic's
// perimeter. Since 2.0.0 the product has no adapter for a cloud provider, so
// nothing here can be configured to send text outside — the only choice left
// is whether a local model is used at all.
//
// The daily spend ceiling stays as a shape: a local model costs nothing per
// token, so it never trips, and every caller keeps one code path.

/** What stands in for a model when `PRM_AI_MODE=off`: every call fails with the reason. */
function disabledProvider(id: AiProviderId): AiProvider {
  return {
    id,
    supportsWebSearch: false,
    async complete() {
      throw new AiProviderError(
        t(
          "Model językowy jest wyłączony (PRM_AI_MODE=off). Wskaż serwer modelu w sieci placówki (PRM_AI_LOCAL_URL, PRM_AI_LOCAL_MODEL), żeby włączyć funkcje językowe; reszta agenta działa bez modelu.",
        ),
        id,
      );
    },
  };
}

/**
 * The pseudonymisation boundary. Every provider the rest of the code gets is
 * wrapped here, so no prompt builder can send a request that skips it: the
 * known identifiers of the request plus everything recognisable by shape are
 * replaced in the system prompt, every message, every tool result. The model
 * runs inside the perimeter, and still never learns who the patient is.
 */
export function withRedaction(provider: AiProvider): AiProvider {
  return {
    id: provider.id,
    supportsWebSearch: provider.supportsWebSearch,
    complete: (input: AiCompleteInput) => provider.complete(redactRequest(input)),
  };
}

export function redactRequest(input: AiCompleteInput): AiCompleteInput {
  const known = input.identifiers ?? {};
  return {
    ...input,
    system: redactText(input.system, known),
    messages: input.messages.map((m) => {
      // The model's own turns are echoed back as they came — they were
      // produced from redacted input, so there is nothing of ours in them.
      // What we add is redacted: the user turns and every tool result.
      if (m.role !== "user") return m;
      return {
        ...m,
        text: m.text === undefined ? undefined : redactText(m.text, known),
        toolResults: m.toolResults?.map((tr) => ({
          ...tr,
          content: redactText(tr.content, known),
        })),
      };
    }),
  };
}

async function getOrCreateRow() {
  const db = getDb();
  const existing = await db.select().from(aiSettings).get();
  if (existing) return existing;

  const now = new Date().toISOString();
  await db.insert(aiSettings).values({
    provider: "local",
    model: "",
    dailyLimitUsd: 5,
    updatedAt: now,
  });
  return db.select().from(aiSettings).get();
}

export interface ResolvedAiConfig {
  provider: AiProvider;
  providerId: AiProviderId;
  model: string;
  dailyLimitUsd: number;
  mode: AiMode;
}

/**
 * The model name in force: the base model, or the same model with this
 * installation's adapter when one is registered and the administrator
 * enabled the "tuned model" direction (after the evaluation gate). Read
 * straight from the table — the direction module sits above this one.
 */
export async function activeLocalModel(): Promise<{ model: string; tuned: boolean }> {
  const e = localEndpoint();
  if (!e.adapterModel) return { model: e.model, tuned: false };
  const row = await getDb()
    .select({ status: agentDirections.status })
    .from(agentDirections)
    .where(eq(agentDirections.key, "tuned_model"))
    .get();
  return row?.status === "enabled"
    ? { model: e.adapterModel, tuned: true }
    : { model: e.model, tuned: false };
}

/**
 * The provider in force: the local adapter in `local`, the explaining stub in
 * `off`, and — only on the public demo — Claude in `demo-claude`. Whatever
 * the provider, every request passes the pseudonymisation layer, the
 * visitor's budget and the one model queue; Claude also passes the demo's
 * daily dollar cap.
 */
export async function getAiConfig(): Promise<ResolvedAiConfig> {
  const row = await getOrCreateRow();
  const mode = aiMode();
  const dailyLimitUsd = row?.dailyLimitUsd ?? 5;
  if (mode === "demo-claude") {
    const { demoClaudeModel } = await import("./boundary.server");
    const { claudeDemoProvider } = await import("./claude-demo.server");
    const { withSpendCap } = await import("../demo/spend-cap.server");
    const model = demoClaudeModel();
    return {
      provider: await withQueue(
        await withVisitorBudget(withSpendCap(withRedaction(claudeDemoProvider), model)),
      ),
      providerId: "demo-claude",
      model,
      dailyLimitUsd,
      mode,
    };
  }
  const { model } = await activeLocalModel();
  if (mode === "local")
    return {
      provider: await withQueue(await withVisitorBudget(withRedaction(localProvider))),
      providerId: "local",
      model,
      dailyLimitUsd,
      mode,
    };
  return { provider: disabledProvider("local"), providerId: "local", model, dailyLimitUsd, mode };
}

/**
 * In a public demo, a visitor's request counts every completion against the
 * visitor's budget (`demo/visitor-context.server.ts`) and is refused once it
 * is spent. Outside a visitor's request — every engine step, the summaries
 * written ahead of a visit — the provider is returned as it is.
 */
async function withVisitorBudget(provider: AiProvider): Promise<AiProvider> {
  const { currentVisitor, takeVisitorModelCall } = await import("../demo/visitor-context.server");
  const visitor = currentVisitor();
  if (!visitor) return provider;
  return {
    id: provider.id,
    supportsWebSearch: provider.supportsWebSearch,
    complete: (input: AiCompleteInput) => {
      const budget = takeVisitorModelCall(visitor.userId);
      if (budget.over) return Promise.reject(new AiProviderError(budget.reason, provider.id));
      return provider.complete(input);
    },
  };
}

/**
 * Every completion waits for its turn in the one model queue
 * (`model-queue.server.ts`): a person's request ahead of the engine's own
 * work, a few at a time, never forever. On a public demo a model that does
 * not answer is said so politely — the visitor needs to know the agent is
 * away, not which socket refused.
 */
async function withQueue(provider: AiProvider): Promise<AiProvider> {
  const { withModelSlot } = await import("./model-queue.server");
  const { currentRequester } = await import("../demo/visitor-context.server");
  const { isDemoMode } = await import("../demo/mode.server");
  const who = currentRequester();
  return {
    id: provider.id,
    supportsWebSearch: provider.supportsWebSearch,
    complete: (input: AiCompleteInput) =>
      withModelSlot({ userId: who?.userId ?? null, live: !!who }, () =>
        provider.complete(input),
      ).catch((err: unknown) => {
        if (isDemoMode() && err instanceof AiProviderError && UNREACHABLE.test(err.message)) {
          console.error("[ai] model unreachable:", err.message);
          throw new AiProviderError(
            t(
              "PRM_Agent jest chwilowo niedostępny — model językowy nie odpowiada. Spróbuj ponownie za chwilę; reszta demo działa bez przerwy.",
            ),
            provider.id,
          );
        }
        if (err instanceof Error && err.name === "ModelBusyError")
          throw new AiProviderError(err.message, provider.id);
        throw err;
      }),
  };
}

/** The transport's own words for "no answer" — connection refused, timed out, aborted, dropped. */
const UNREACHABLE =
  /Brak połączenia|No connection|ECONNREFUSED|timed? ?out|aborted|socket|fetch failed|odrzucił zapytanie|rejected the request|nie odpowiedział|did not answer/i;

/**
 * Whether the provider is usable. In `off` mode it reports true: nothing is
 * missing on the configuration side, and the call itself explains the mode.
 */
export async function getKeyStatus(): Promise<Record<AiProviderId, boolean>> {
  const endpoint = localEndpoint();
  const local = !!endpoint.url && !!endpoint.model && endpoint.hostClass !== "public";
  return {
    local: aiMode() === "off" ? true : local,
    "demo-claude": !!(process.env.ANTHROPIC_API_KEY ?? "").trim(),
  };
}

export function envVarFor(provider: AiProviderId): string {
  return PROVIDER_ENV_VARS[provider];
}

/** Local midnight — the day the limits count. */
function midnight(): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** USD spent on AI steps since local midnight, summed from the engine log. Zero with a local model. */
export async function getSpendToday(): Promise<number> {
  const db = getDb();
  const rows = await db
    .select({ costUsd: engineLog.costUsd })
    .from(engineLog)
    .where(and(eq(engineLog.kind, "ai"), gte(engineLog.createdAt, midnight())));
  return rows.reduce((sum, row) => sum + (row.costUsd ?? 0), 0);
}

/** Model runs since local midnight — every "ai" entry of the engine log, or one automation's. */
export async function getCallsToday(automationId?: string): Promise<number> {
  const db = getDb();
  const conditions = [eq(engineLog.kind, "ai"), gte(engineLog.createdAt, midnight())];
  if (automationId) conditions.push(eq(engineLog.automationId, automationId));
  const row = await db
    .select({ n: sql<number>`count(*)` })
    .from(engineLog)
    .where(and(...conditions))
    .get();
  return row?.n ?? 0;
}

export interface LimitState {
  over: boolean;
  used: number;
  limit: number;
  /** A sentence for whoever reads why a step did not use the model. */
  reason: string;
}

/** The installation's daily model runs against its limit. */
export async function isOverDailyLimit(): Promise<LimitState> {
  // A demo visitor whose own budget is spent hears that first: every feature
  // already checks this before calling the model and says why it did not.
  const { currentVisitor, visitorBudget } = await import("../demo/visitor-context.server");
  const visitor = currentVisitor();
  if (visitor) {
    const own = visitorBudget(visitor.userId);
    if (own.over) return own;
  }
  // A public demo on Claude pays per answer: its dollar cap for the day.
  if (aiMode() === "demo-claude") {
    const { spendCapState } = await import("../demo/spend-cap.server");
    const cap = await spendCapState();
    if (cap.over)
      return {
        over: true,
        used: Math.round(cap.usd * 100),
        limit: Math.round(cap.cap * 100),
        reason: cap.reason,
      };
  }
  const row = await getOrCreateRow();
  const limit = row?.dailyCallLimit ?? 2000;
  const used = await getCallsToday();
  return {
    over: used >= limit,
    used,
    limit,
    reason: t(
      "Dzienny limit uruchomień modelu wyczerpany ({used} / {limit}) — do północy kroki z modelem są pomijane. Limit ustawia administrator w Ustawienia → PRM_Agent.",
      { used, limit },
    ),
  };
}

/** One automation's daily model runs against its own limit. */
export async function automationOverLimit(automationId: string): Promise<LimitState> {
  const db = getDb();
  const auto = await db
    .select({ name: automations.name, limit: automations.aiCallsPerDay })
    .from(automations)
    .where(eq(automations.id, automationId))
    .get();
  const limit = auto?.limit ?? 100;
  const used = await getCallsToday(automationId);
  const over = used >= limit;
  const reason =
    limit === 0
      ? t("Automatyzacja „{name}” nie korzysta z modelu (limit 0).", { name: auto?.name ?? "" })
      : t(
          "Automatyzacja „{name}” wykorzystała dzienny limit uruchomień modelu ({used} / {limit}).",
          { name: auto?.name ?? "", used, limit },
        );
  // Said once a day in the log, not on every patient that passes the node.
  if (over && limit > 0) {
    const already = await db
      .select({ id: engineLog.id })
      .from(engineLog)
      .where(
        and(
          eq(engineLog.automationId, automationId),
          gte(engineLog.createdAt, midnight()),
          like(engineLog.detail, '%"source":"agent-budget"%'),
        ),
      )
      .limit(1)
      .get();
    if (!already) {
      const { logStep } = await import("../engine/log.server");
      await logStep({
        automationId,
        kind: "agent",
        message: t("{reason} Do północy jej węzły agenta idą pierwszą ścieżką.", { reason }),
        detail: { source: "agent-budget", used: String(used), limit: String(limit) },
      });
    }
  }
  return { over, used, limit, reason };
}

export async function saveDailyCallLimit(limit: number): Promise<void> {
  const db = getDb();
  const row = await getOrCreateRow();
  if (!row) return;
  await db
    .update(aiSettings)
    .set({ dailyCallLimit: Math.max(0, Math.round(limit)), updatedAt: new Date().toISOString() })
    .where(eq(aiSettings.id, row.id));
}
