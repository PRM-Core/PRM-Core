import { createServerFn } from "@tanstack/react-start";
import { allowReporter, requireUser } from "./require-user";
import type { DemoLeadInput } from "../demo/lead-form";
import { t } from "@/lib/i18n";

/**
 * Demo mode for the interface: whether the banner shows, and what the demo
 * outbox holds — the messages the system would have sent. Read-only, so the
 * preview role (the usual account for demo visitors) may see both.
 */

export interface DemoStatus {
  demo: boolean;
  /** Seconds between simulator steps. */
  tickSeconds: number;
  /** Warsaw hour of the nightly reset. */
  resetHour: number;
  /** "off" without a model; "demo-claude" when the demo's AI runs on Claude. */
  aiMode: "local" | "off" | "demo-claude";
  /** For a demo visitor: their model calls, used and allowed. Null for staff. */
  visitorAi: { used: number; limit: number } | null;
}

export const getDemoStatus = createServerFn({ method: "GET" })
  .middleware([allowReporter])
  .handler(async ({ context }): Promise<DemoStatus> => {
    const { isDemoMode, demoTickMs, demoResetHour } = await import("../demo/mode.server");
    const { aiMode } = await import("../ai/boundary.server");
    const { visitorBudget } = await import("../demo/visitor-context.server");
    const budget = context.user.role === "demo" ? visitorBudget(context.user.id) : null;
    return {
      demo: isDemoMode(),
      tickSeconds: demoTickMs() / 1000,
      resetHour: demoResetHour(),
      aiMode: aiMode(),
      visitorAi: budget ? { used: budget.used, limit: budget.limit } : null,
    };
  });

export interface DemoOutboxView {
  id: string;
  channel: string;
  to: string;
  from: string;
  subject: string;
  body: string;
  createdAt: number;
}

export const getDemoOutbox = createServerFn({ method: "GET" })
  .middleware([allowReporter])
  .handler(async (): Promise<{ demo: boolean; items: DemoOutboxView[] }> => {
    const { isDemoMode } = await import("../demo/mode.server");
    // Outside demo mode the table does not exist and nothing is ever recorded.
    if (!isDemoMode()) return { demo: false, items: [] };
    const { listDemoOutbox, previewSafeHtml } = await import("../demo/outbox.server");
    const rows = await listDemoOutbox(100);
    return {
      demo: true,
      items: rows.map((r) => (r.channel === "email" ? { ...r, body: previewSafeHtml(r.body) } : r)),
    };
  });

// ── the public demo's entry form ────────────────────────────────────────────

export interface DemoEntryConfig {
  /** True only with `PRM_DEMO=1` — otherwise /login is the plain sign-in. */
  demo: boolean;
  controller: string;
  privacyUrl: string;
  consent: string;
  marketing: string;
  resetHour: number;
}

/** What the entry form shows: whether it exists at all, and its consent texts from `.env`. */
export const getDemoEntry = createServerFn({ method: "GET" }).handler(
  async (): Promise<DemoEntryConfig> => {
    const { isDemoMode, demoResetHour } = await import("../demo/mode.server");
    if (!isDemoMode())
      return {
        demo: false,
        controller: "",
        privacyUrl: "",
        consent: "",
        marketing: "",
        resetHour: 0,
      };
    const { demoConsentWording } = await import("../demo/leads.server");
    return { demo: true, ...demoConsentWording(), resetHour: demoResetHour() };
  },
);

export type DemoLeadResult =
  { ok: true; firstName: string } | { ok: false; error: string; fields?: Record<string, string> };

/**
 * The entry form's submit: validate, store the lead, create a visitor account
 * and sign the visitor in — no password. Public, so it guards itself: demo
 * mode only, a per-address limit (the sign-in throttle's), a honeypot.
 */
export const submitDemoLead = createServerFn({ method: "POST" })
  .inputValidator(
    (data: unknown) => (data && typeof data === "object" ? data : {}) as DemoLeadInput,
  )
  .handler(async ({ data }): Promise<DemoLeadResult> => {
    const { isDemoMode } = await import("../demo/mode.server");
    if (!isDemoMode())
      return { ok: false, error: t("Ta instalacja nie jest wersją demonstracyjną.") };
    const { currentClientIp } = await import("../auth/throttle.server");
    const { acceptDemoEntry, visitorHours } = await import("../demo/leads.server");
    const { currentLocale } = await import("@/lib/i18n");
    const result = await acceptDemoEntry(data, { ip: currentClientIp(), locale: currentLocale() });
    if (!result.ok) return result;
    if (result.userId) {
      const { createSession } = await import("../auth/session.server");
      await createSession(result.userId, visitorHours() * 3_600_000);
    }
    return { ok: true, firstName: result.firstName };
  });

export interface DemoLeadView {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  position: string;
  facility: string;
  country: string;
  marketingConsent: boolean;
  visits: number;
  createdAt: number;
  lastSeenAt: number;
}

async function requireDemoAdmin(user: { role: string }): Promise<void> {
  // Visitors never reach this (visitor-policy.ts closes both functions); the
  // role check keeps the list to administrators among the staff, too.
  if (user.role !== "admin") throw new Error(t("Listę leadów z demo widzi administrator."));
}

/** The demo's leads, newest visit first — for the operator's administrator. */
export const listDemoLeads = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }): Promise<{ demo: boolean; leads: DemoLeadView[] }> => {
    await requireDemoAdmin(context.user);
    const { isDemoMode } = await import("../demo/mode.server");
    if (!isDemoMode()) return { demo: false, leads: [] };
    const { listDemoLeads: list } = await import("../demo/leads.server");
    const rows = await list();
    return {
      demo: true,
      leads: rows.map((r) => ({
        id: r.id,
        firstName: r.firstName,
        lastName: r.lastName,
        email: r.email,
        phone: r.phone,
        position: r.position,
        facility: r.facility,
        country: r.country,
        marketingConsent: r.marketingConsent === 1,
        visits: r.visits,
        createdAt: r.createdAt,
        lastSeenAt: r.lastSeenAt,
      })),
    };
  });

/** The same leads as a CSV file, consent texts included. */
export const exportDemoLeadsCsv = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }): Promise<{ filename: string; csv: string }> => {
    await requireDemoAdmin(context.user);
    const { listDemoLeads: list, demoLeadsCsv } = await import("../demo/leads.server");
    const { recordAudit } = await import("../audit/audit.server");
    const rows = await list(100_000);
    // Personal data leaving the system leaves a trace, like the contact export.
    await recordAudit({ action: "demo_leads.exported", target: String(rows.length) });
    return {
      filename: `demo-leads-${new Date().toISOString().slice(0, 10)}.csv`,
      csv: demoLeadsCsv(rows),
    };
  });
