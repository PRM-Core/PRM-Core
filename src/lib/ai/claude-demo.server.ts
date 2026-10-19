import process from "node:process";
import {
  AiProviderError,
  type AiCompleteInput,
  type AiCompletion,
  type AiMessage,
  type AiProvider,
  type AiToolCall,
} from "./provider.server";
import { t } from "@/lib/i18n";

/**
 * Claude, for the public demo only (`PRM_AI_MODE=demo-claude`, honoured only
 * with `PRM_DEMO=1` — see `boundary.ts`). A clinic's installation never
 * reaches this file: the mode resolves to `off` there.
 *
 * The Anthropic Messages API over `fetch`, as the local adapter talks to its
 * server, with no SDK dependency for a provider only a demo uses. The key is
 * `ANTHROPIC_API_KEY` from the environment, read per call; it never goes into
 * a message, a log line or a response. Every request has already passed the
 * pseudonymisation layer (`withRedaction`) — synthetic data or not.
 *
 * Mapped to the provider contract:
 * - tools natively; `requireTool` as `tool_choice: auto` plus an instruction,
 *   because current models (Claude Sonnet 5.5, Opus 5.5) reject a forced
 *   tool choice with a 400 — the callers already check a call was made;
 * - `responseSchema` as structured output (`output_config.format`), retried
 *   once without it if the API does not take the schema;
 * - images as base64 blocks — the Design Studio can read designs again;
 * - thinking off where the model allows it (callers ask short, bounded
 *   questions with small token caps), and the server-side refusal fallback on
 *   the models that support it.
 */

const API_URL = "https://api.anthropic.com/v1/messages";
const API_VERSION = "2023-06-01";
/** Server-side fallback when a safety classifier declines (`fallbacks: "default"`). */
const FALLBACK_BETA = "server-side-fallback-2026-07-01";

const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

type Block = Record<string, unknown>;

interface ApiResponse {
  model?: string;
  content?: Block[];
  stop_reason?: string;
  usage?: { input_tokens?: number; output_tokens?: number };
  error?: { type?: string; message?: string };
}

function apiKey(): string {
  const key = (process.env.ANTHROPIC_API_KEY ?? "").trim();
  if (!key)
    throw new AiProviderError(
      t("Brak klucza ANTHROPIC_API_KEY w .env — demo nie może zapytać Claude."),
      "demo-claude",
    );
  return key;
}

/** Per-model request settings: how to keep thinking off, and whether the refusal fallback exists. */
function modelSettings(model: string): { thinking?: Block; effort?: string; fallback: boolean } {
  if (model.startsWith("claude-sonnet-5-5"))
    // `disabled` is a 400 on Sonnet 5.5; `between_tools` is its thinking-off switch.
    return { thinking: { type: "between_tools" }, fallback: true };
  if (model.startsWith("claude-haiku-5-5"))
    return { thinking: { type: "disabled" }, fallback: false };
  if (model.startsWith("claude-opus-5-5"))
    // Thinking cannot be switched off on Opus 5.5 — keep it shallow instead.
    return { effort: "low", fallback: true };
  return { fallback: false };
}

/** Maps the contract's turns to Messages API content; reports when an image could not go. */
export function toApiMessages(messages: AiMessage[]): {
  messages: Block[];
  imagesDropped: boolean;
} {
  let imagesDropped = false;
  const out = messages.map((message) => {
    // The model's own blocks go back untouched: tool_use ids, server-tool
    // blocks and thinking blocks must match what the API produced.
    if (message.raw && message.role === "assistant")
      return { role: "assistant", content: message.raw };
    const content: Block[] = [];
    // Tool results lead the user turn — the API rejects them after text.
    for (const r of message.toolResults ?? [])
      content.push({
        type: "tool_result",
        tool_use_id: r.toolUseId,
        content: r.content,
        ...(r.isError ? { is_error: true } : {}),
      });
    // What to look at before what to do with it.
    for (const image of message.images ?? []) {
      if (!IMAGE_TYPES.has(image.mimeType)) {
        imagesDropped = true;
        continue;
      }
      content.push({
        type: "image",
        source: { type: "base64", media_type: image.mimeType, data: image.dataBase64 },
      });
    }
    if (message.text) content.push({ type: "text", text: message.text });
    for (const call of message.toolCalls ?? [])
      content.push({ type: "tool_use", id: call.id, name: call.name, input: call.input });
    return { role: message.role, content };
  });
  return { messages: out, imagesDropped };
}

/** The request body for one completion — exported for the tests. */
export function buildRequest(
  input: AiCompleteInput,
  withSchema = true,
): { body: Block; beta: string[]; imagesDropped: boolean } {
  const settings = modelSettings(input.model);
  const { messages, imagesDropped } = toApiMessages(input.messages);
  const tools: Block[] = input.tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    input_schema: tool.inputSchema,
  }));
  if (input.webSearch) tools.push({ type: "web_search_20260209", name: "web_search", max_uses: 5 });

  let system = input.system;
  if (input.requireTool && input.tools.length > 0) {
    // A forced tool choice is a 400 on current models: ask for the call instead.
    system += `\n\n${t(
      "Odpowiedz wyłącznie wywołaniem narzędzia ({names}) — bez zwykłego tekstu.",
      {
        names: input.tools.map((tool) => tool.name).join(", "),
      },
    )}`;
  }

  const outputConfig: Block = {};
  if (settings.effort) outputConfig.effort = settings.effort;
  if (withSchema && input.responseSchema && input.tools.length === 0)
    outputConfig.format = { type: "json_schema", schema: input.responseSchema };

  const body: Block = {
    model: input.model,
    max_tokens: input.maxTokens,
    system,
    messages,
    ...(tools.length > 0 ? { tools, tool_choice: { type: "auto" } } : {}),
    ...(settings.thinking ? { thinking: settings.thinking } : {}),
    ...(Object.keys(outputConfig).length > 0 ? { output_config: outputConfig } : {}),
    ...(settings.fallback ? { fallbacks: "default" } : {}),
  };
  return { body, beta: settings.fallback ? [FALLBACK_BETA] : [], imagesDropped };
}

/** A long answer (the creative coder asks for 32k tokens) needs a long wait. */
function timeoutFor(maxTokens: number): number {
  return maxTokens > 8192 ? 600_000 : 120_000;
}

async function post(
  body: Block,
  beta: string[],
  timeoutMs: number,
): Promise<{ status: number; json: ApiResponse }> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "x-api-key": apiKey(),
    "anthropic-version": API_VERSION,
  };
  if (beta.length > 0) headers["anthropic-beta"] = beta.join(",");
  let response: Response;
  try {
    response = await fetch(API_URL, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw new AiProviderError(
      t("Brak połączenia z {label}: {detail}", {
        label: "Claude API",
        detail: err instanceof Error ? err.message : String(err),
      }),
      "demo-claude",
    );
  }
  let json: ApiResponse = {};
  try {
    json = (await response.json()) as ApiResponse;
  } catch {
    // An empty or broken body: the status says enough.
  }
  return { status: response.status, json };
}

function httpError(status: number, json: ApiResponse): AiProviderError {
  const detail = json.error?.message ?? `HTTP ${status}`;
  if (status === 401 || status === 403)
    return new AiProviderError(
      t("Claude API nie przyjęło klucza (ANTHROPIC_API_KEY) — sprawdź go w .env."),
      "demo-claude",
    );
  if (status === 429 || status === 529)
    return new AiProviderError(
      t("{label} odrzucił zapytanie: {detail}", {
        label: "Claude API",
        detail: t("chwilowy limit obciążenia"),
      }),
      "demo-claude",
    );
  return new AiProviderError(
    t("{label} odrzucił zapytanie: {detail}", { label: "Claude API", detail }),
    "demo-claude",
  );
}

/** The API did not take the output schema — worth one retry without it. */
const SCHEMA_REJECTED = /output_config|json_schema|schema/i;

export const claudeDemoProvider: AiProvider = {
  id: "demo-claude",
  supportsWebSearch: true,

  async complete(input: AiCompleteInput): Promise<AiCompletion> {
    let request = buildRequest(input);
    let { status, json } = await post(request.body, request.beta, timeoutFor(input.maxTokens));
    if (status === 400 && input.responseSchema && SCHEMA_REJECTED.test(json.error?.message ?? "")) {
      request = buildRequest(input, false);
      ({ status, json } = await post(request.body, request.beta, timeoutFor(input.maxTokens)));
    }
    if (status < 200 || status >= 300) throw httpError(status, json);

    // A safety classifier can decline with a normal 200 — before any content is read.
    if (json.stop_reason === "refusal")
      throw new AiProviderError(
        t("Claude odmówił odpowiedzi na to zapytanie. Spróbuj sformułować je inaczej."),
        "demo-claude",
      );

    const content = json.content ?? [];
    const toolCalls: AiToolCall[] = [];
    let text = "";
    for (const block of content) {
      if (block.type === "text") text += String(block.text ?? "");
      else if (block.type === "tool_use")
        toolCalls.push({
          id: String(block.id),
          name: String(block.name),
          input: (block.input ?? {}) as Record<string, unknown>,
        });
    }
    return {
      text,
      toolCalls,
      wantsTools: json.stop_reason === "tool_use",
      paused: json.stop_reason === "pause_turn",
      // Echoed back on the next turn; a fallback marker is not ours to replay.
      raw: content.filter((b) => b.type !== "fallback"),
      usage: {
        inputTokens: json.usage?.input_tokens ?? 0,
        outputTokens: json.usage?.output_tokens ?? 0,
      },
      ...(request.imagesDropped ? { imagesDropped: true } : {}),
    };
  },
};
