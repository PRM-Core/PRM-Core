import { randomBytes, randomUUID } from "node:crypto";
import process from "node:process";
import { desc, eq, sql } from "drizzle-orm";
import { getDb } from "../db/client.server";
import { demoLeads, users } from "../db/schema";
import { hashPassword } from "../auth/password.server";
import {
  consentWording,
  demoLeadSchema,
  fullPhone,
  isBotSubmission,
  type ConsentWording,
  type DemoLead,
} from "./lead-form";
import { checkLoginAllowed, recordLoginFailure } from "../auth/throttle.server";
import { countryName } from "./countries";
import { notifyDemoLead } from "./lead-notify.server";
import { t } from "@/lib/i18n";

/**
 * The public demo's visitors: the lead each one leaves, and the account they
 * enter with.
 *
 * **The lead is the visitor's real data; the account is not.** A visitor
 * account carries a made-up name and an address on `demo.invalid`, because
 * the demo is shared: whatever an account's name touches — "edited by" on a
 * segment, an inbox assignee, the engine log — every other visitor sees. The
 * person behind it is written only to `demo_leads`, which no visitor can
 * read and the nightly reset never empties.
 */

const HOUR = 3_600_000;

/** How long a visitor account and its session last; `PRM_DEMO_VISITOR_HOURS`, 8 by default (1–72). */
export function visitorHours(): number {
  const raw = (process.env.PRM_DEMO_VISITOR_HOURS ?? "").trim();
  const n = Number(raw);
  return raw !== "" && Number.isFinite(n) && n >= 1 && n <= 72 ? n : 8;
}

/** The consent texts in force — from `.env`, as the entry form shows them. */
export function demoConsentWording(): ConsentWording {
  return consentWording(
    process.env.PRM_DEMO_CONTROLLER ?? "",
    process.env.PRM_DEMO_PRIVACY_URL ?? "",
  );
}

/** The domain of visitor accounts — `.invalid` (RFC 2606) never resolves, so nothing can be sent there. */
export const VISITOR_EMAIL_DOMAIN = "demo.invalid";

/**
 * A fresh visitor account: role `demo`, a synthetic identity, an unusable
 * password (a hash of 32 random bytes nobody ever sees) and an expiry, after
 * which the engine deletes it with its sessions (`purgeExpiredAccounts`).
 */
export async function createVisitorAccount(now = Date.now()): Promise<string> {
  const id = randomUUID();
  const tag = randomBytes(3).toString("hex");
  await getDb()
    .insert(users)
    .values({
      id,
      email: `gosc-${tag}-${id.slice(0, 8)}@${VISITOR_EMAIL_DOMAIN}`,
      passwordHash: await hashPassword(randomBytes(32).toString("hex")),
      firstName: t("Gość"),
      lastName: `Demo ${tag.slice(0, 4).toUpperCase()}`,
      phone: "",
      company: "",
      role: "demo",
      createdAt: new Date(now).toISOString(),
      expiresAt: now + visitorHours() * HOUR,
    });
  return id;
}

/**
 * Stores a validated lead. One row per address: a returning visitor updates
 * their details and consents (as worded today) and counts one more visit.
 */
export async function storeDemoLead(
  lead: DemoLead,
  ctx: { userId: string | null; locale: string; now?: number },
): Promise<{ id: string; returning: boolean; visits: number }> {
  const db = getDb();
  const now = ctx.now ?? Date.now();
  const wording = demoConsentWording();
  const fields = {
    firstName: lead.firstName,
    lastName: lead.lastName,
    phone: fullPhone(lead),
    phoneCountry: lead.phoneCountry,
    position: lead.position,
    facility: lead.facility,
    country: lead.country,
    consentText: wording.consent,
    marketingConsent: lead.marketing ? 1 : 0,
    marketingText: wording.marketing,
    locale: ctx.locale,
    lastUserId: ctx.userId,
    lastSeenAt: now,
  };
  const existing = await db
    .select({ id: demoLeads.id, visits: demoLeads.visits })
    .from(demoLeads)
    .where(eq(demoLeads.email, lead.email))
    .get();
  if (existing) {
    await db
      .update(demoLeads)
      .set({ ...fields, visits: sql`${demoLeads.visits} + 1` })
      .where(eq(demoLeads.id, existing.id));
    return { id: existing.id, returning: true, visits: existing.visits + 1 };
  }
  const id = randomUUID();
  await db
    .insert(demoLeads)
    .values({ id, email: lead.email, ...fields, visits: 1, createdAt: now });
  return { id, returning: false, visits: 1 };
}

export type DemoLeadRow = typeof demoLeads.$inferSelect;

export async function listDemoLeads(limit = 1000): Promise<DemoLeadRow[]> {
  return getDb().select().from(demoLeads).orderBy(desc(demoLeads.lastSeenAt)).limit(limit);
}

/** One CSV field: quoted, quotes doubled, and a formula-looking start defused for spreadsheets. */
function csvField(value: string | number): string {
  let s = String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

/** The leads as CSV (`;`-separated, as spreadsheets in Polish locale open it), with a BOM for Excel. */
export function demoLeadsCsv(rows: DemoLeadRow[]): string {
  const iso = (ms: number) => new Date(ms).toISOString();
  const header = [
    t("Imię"),
    t("Nazwisko"),
    "E-mail",
    t("Telefon"),
    t("Stanowisko"),
    t("Placówka"),
    t("Kraj"),
    t("Zgoda marketingowa"),
    t("Wizyty w demo"),
    t("Pierwsza wizyta"),
    t("Ostatnia wizyta"),
    t("Treść zgody"),
  ];
  const lines = rows.map((r) =>
    [
      r.firstName,
      r.lastName,
      r.email,
      r.phone,
      r.position,
      r.facility,
      countryName(r.country),
      r.marketingConsent ? t("tak") : t("nie"),
      r.visits,
      iso(r.createdAt),
      iso(r.lastSeenAt),
      r.consentText,
    ]
      .map(csvField)
      .join(";"),
  );
  return `\uFEFF${[header.map(csvField).join(";"), ...lines].join("\r\n")}\r\n`;
}

/** The key the entry form is throttled under, next to the sign-in's per-address keys. */
export const DEMO_ENTRY_THROTTLE_KEY = "demo-entry-form";

export type DemoEntryResult =
  | { ok: true; firstName: string; userId: string | null }
  | { ok: false; error: string; fields?: Record<string, string> };

/**
 * One submission of the entry form, everything but the cookie: the throttle,
 * the honeypot, validation, the lead, the visitor account. `userId` is null
 * for a bot — answered like a success, given nothing.
 *
 * The throttle is the sign-in's, keyed by the client address alone, and every
 * submission counts — valid, invalid or a bot's: a handful of entries per
 * address in fifteen minutes is enough for a team trying the demo together,
 * not for a script filling the lead list.
 */
export async function acceptDemoEntry(
  data: unknown,
  ctx: { ip: string; locale: string; now?: number },
): Promise<DemoEntryResult> {
  const now = ctx.now ?? Date.now();
  const verdict = checkLoginAllowed(DEMO_ENTRY_THROTTLE_KEY, ctx.ip, now);
  if (!verdict.allowed)
    return {
      ok: false,
      error: t("Za dużo zgłoszeń z tego adresu. Spróbuj ponownie za {minutes} min.", {
        minutes: Math.max(1, Math.ceil(verdict.retryInSeconds / 60)),
      }),
    };
  recordLoginFailure(DEMO_ENTRY_THROTTLE_KEY, ctx.ip, now);

  const input = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  if (isBotSubmission(input)) return { ok: true, firstName: "", userId: null };
  const parsed = demoLeadSchema().safeParse(input);
  if (!parsed.success) {
    const fields: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "");
      if (key && !fields[key]) fields[key] = issue.message;
    }
    return { ok: false, error: t("Sprawdź zaznaczone pola."), fields };
  }
  const userId = await createVisitorAccount(now);
  const stored = await storeDemoLead(parsed.data, { userId, locale: ctx.locale, now });
  // Not awaited: the visitor enters at once, the operator's e-mail follows.
  void notifyDemoLead(parsed.data, { ...stored, locale: ctx.locale, at: now });
  return { ok: true, firstName: parsed.data.firstName, userId };
}
