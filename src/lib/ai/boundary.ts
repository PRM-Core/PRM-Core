/**
 * The data boundary of PRM_Agent — pure rules, no environment, no network.
 *
 * `PRM_AI_MODE` decides where text may be sent to a language model:
 *
 * - `off`    — no model calls at all. Everything that needs no model
 *              (rules, signals, predictions, templated briefs) keeps working.
 * - `local`  — calls go only to an endpoint **inside the perimeter**: a
 *              loopback, a private-network address, or a host the
 *              administrator listed explicitly. Refused in code, not by
 *              convention.
 *
 * - `demo-claude` — **the public demo only** (`PRM_DEMO=1`, synthetic data):
 *              calls go to Claude through the Anthropic API. On any other
 *              installation the value is refused and read as `off` — the
 *              promise to clinics stands: a clinic's PRM_Agent has no
 *              external provider. `demoClaudeRefusal` says why.
 *
 * Since 2.0.0 the product has no cloud adapter for a clinic: a value of
 * `hosted` left in an older `.env` is read as `off`, and the settings screen
 * says so.
 *
 * The server-side half (`boundary.server.ts`) reads the environment and
 * hands the values to these functions, so the rules can be tested without one.
 */

export type AiMode = "off" | "local" | "demo-claude";

export const AI_MODES: AiMode[] = ["off", "local", "demo-claude"];

export interface AiEnv {
  PRM_AI_MODE?: string;
  /** The public demo switch — the only place `demo-claude` is accepted. */
  PRM_DEMO?: string;
  PRM_AI_LOCAL_URL?: string;
  PRM_AI_LOCAL_MODEL?: string;
  PRM_AI_EGRESS_ALLOW?: string;
}

/**
 * The mode in force. Unset means the safe answer: `local` when a local
 * endpoint is configured, otherwise `off`. Anything else — including the
 * `hosted` of releases before 2.0.0 — is `off`.
 */
export function resolveMode(env: AiEnv): AiMode {
  const raw = (env.PRM_AI_MODE ?? "").trim().toLowerCase();
  if (raw === "off" || raw === "local") return raw;
  if (raw === DEMO_CLAUDE) return isDemoEnv(env) ? DEMO_CLAUDE : "off";
  if (raw) return "off";
  return (env.PRM_AI_LOCAL_URL ?? "").trim() ? "local" : "off";
}

const DEMO_CLAUDE = "demo-claude";

/** `PRM_DEMO` as `demo/mode.server.ts` reads it — kept here so the rule stays pure. */
function isDemoEnv(env: AiEnv): boolean {
  const v = (env.PRM_DEMO ?? "").trim().toLowerCase();
  return v === "1" || v === "true" || v === "yes";
}

/**
 * Why `PRM_AI_MODE=demo-claude` was not honoured, or null when it was (or was
 * not asked for). The model on Claude is for the public demo on synthetic
 * data; anywhere else it would send a clinic's text out of its network.
 */
export function demoClaudeRefusal(env: AiEnv): string | null {
  const raw = (env.PRM_AI_MODE ?? "").trim().toLowerCase();
  if (raw !== DEMO_CLAUDE || isDemoEnv(env)) return null;
  return "PRM_AI_MODE=demo-claude is accepted only on the public demo (PRM_DEMO=1, synthetic data). This installation runs with the language model off.";
}

/** True when `.env` still carries a mode or a key the product no longer uses — worth a line in the security report. */
export function hasStaleHostedConfig(env: AiEnv & Record<string, string | undefined>): string[] {
  const stale: string[] = [];
  const raw = (env.PRM_AI_MODE ?? "").trim().toLowerCase();
  if (raw === "hosted") stale.push("PRM_AI_MODE=hosted");
  if (demoClaudeRefusal(env)) stale.push("PRM_AI_MODE=demo-claude");
  // The public demo on Claude needs its key; everywhere else a key is a leftover.
  const claudeDemo = resolveMode(env) === DEMO_CLAUDE;
  for (const k of ["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "GOOGLE_API_KEY"])
    if ((env[k] ?? "").trim() && !(claudeDemo && k === "ANTHROPIC_API_KEY")) stale.push(k);
  return stale;
}

export type HostClass = "loopback" | "private" | "allowlisted" | "public";

const PRIVATE_V4 = [
  /^10\.\d+\.\d+\.\d+$/,
  /^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/,
  /^192\.168\.\d+\.\d+$/,
  /^169\.254\.\d+\.\d+$/,
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+$/,
];

/**
 * Where a host lives, from its name alone. Only what can be decided without a
 * DNS lookup counts: an address, a loopback name, a name on the allowlist.
 * A name that resolves to a private address but is not listed is `public` —
 * the administrator lists it, and the listing is the decision.
 */
export function hostClass(hostname: string, allowlist: string[] = []): HostClass {
  const host = hostname
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "");
  if (!host) return "public";
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host === "::1" ||
    host === "0:0:0:0:0:0:0:1"
  )
    return "loopback";
  if (/^127\.\d+\.\d+\.\d+$/.test(host)) return "loopback";
  if (PRIVATE_V4.some((re) => re.test(host))) return "private";
  // IPv6: unique local (fc00::/7) and link local (fe80::/10).
  if (/^f[cd][0-9a-f]{2}:/.test(host) || /^fe[89ab][0-9a-f]:/.test(host)) return "private";
  if (allowlist.some((a) => a.trim().toLowerCase() === host)) return "allowlisted";
  return "public";
}

export function parseAllowlist(value: string | undefined): string[] {
  return (value ?? "")
    .split(/[,\s]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/** `true` when a model endpoint at this URL may be called in `local` mode. */
export function isInsidePerimeter(url: string, allowlist: string[] = []): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  return hostClass(parsed.hostname, allowlist) !== "public";
}
