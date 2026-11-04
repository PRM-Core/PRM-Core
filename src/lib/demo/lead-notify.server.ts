import process from "node:process";
import { logStep } from "../engine/log.server";
import { sendSmtpMail, type SmtpConfig } from "../email/smtp.server";
import { countryName } from "./countries";
import { fullPhone, type DemoLead } from "./lead-form";
import { isDemoMode } from "./mode.server";
import { t } from "@/lib/i18n";

/**
 * "New Lead - Demo PRM" — an e-mail to the demo's operator for every
 * submission of the entry form.
 *
 * **The one message the demo really sends**, and only to the operator: the
 * recipient is `PRM_DEMO_LEAD_NOTIFY_TO` from `.env`, never an address a
 * visitor typed (the visitor's address goes in Reply-To, so answering the
 * notice answers the lead). It goes from the operator's own mailbox over
 * SMTP — the demo has no SendGrid key, and its transports keep sending
 * nothing else. Without every `PRM_DEMO_SMTP_*` setting, or outside
 * `PRM_DEMO=1`, there is no notice.
 *
 * **It never holds up the visitor.** Sent after the lead is stored and not
 * awaited; a failure lands in the engine log without the lead's data (the
 * log is visible to visitors), and the lead stays in /demo-leads either way.
 */

export const LEAD_NOTICE_SUBJECT = "New Lead - Demo PRM";

export interface LeadNoticeConfig {
  to: string;
  from: string;
  smtp: SmtpConfig;
}

/** The settings from `.env`, or null when the notice is off. */
export function leadNoticeConfig(env: NodeJS.ProcessEnv = process.env): LeadNoticeConfig | null {
  const v = (key: string) => (env[key] ?? "").trim();
  const to = v("PRM_DEMO_LEAD_NOTIFY_TO");
  const host = v("PRM_DEMO_SMTP_HOST");
  const user = v("PRM_DEMO_SMTP_USER");
  const password = env.PRM_DEMO_SMTP_PASSWORD ?? "";
  if (!to || !host || !user || !password) return null;
  const port = Number(v("PRM_DEMO_SMTP_PORT")) || 465;
  return {
    to,
    from: v("PRM_DEMO_SMTP_FROM") || user,
    smtp: { host, port, security: port === 465 ? "tls" : "starttls", user, password },
  };
}

/** The notice's text — plain, in English, as the subject is. */
export function leadNoticeText(
  lead: DemoLead,
  meta: { returning: boolean; visits: number; locale: string; at: number; baseUrl: string },
): string {
  const when = new Date(meta.at).toLocaleString("en-GB", { timeZone: "Europe/Warsaw" });
  const lines = [
    meta.returning
      ? `A returning visitor entered the demo (visit ${meta.visits}).`
      : "Somebody new entered the demo.",
    "",
    `First name:  ${lead.firstName}`,
    `Last name:   ${lead.lastName}`,
    `E-mail:      ${lead.email}`,
    `Phone:       ${fullPhone(lead)}`,
    `Position:    ${lead.position}`,
    `Facility:    ${lead.facility}`,
    `Country:     ${countryName(lead.country)}`,
    `Marketing:   ${lead.marketing ? "yes — agreed to commercial information" : "no"}`,
    `Language:    ${meta.locale}`,
    `When:        ${when} (Warsaw)`,
  ];
  if (meta.baseUrl) lines.push("", `All leads: ${meta.baseUrl.replace(/\/+$/, "")}/demo-leads`);
  lines.push("", "Reply to this e-mail to answer the lead.");
  return lines.join("\n");
}

/** Sends the notice; resolves either way. `send` is replaceable for the tests. */
export async function notifyDemoLead(
  lead: DemoLead,
  meta: { returning: boolean; visits: number; locale: string; at: number },
  send: typeof sendSmtpMail = sendSmtpMail,
): Promise<"sent" | "off" | "failed"> {
  const cfg = leadNoticeConfig();
  if (!isDemoMode() || !cfg) return "off";
  try {
    await send(cfg.smtp, {
      from: cfg.from,
      to: cfg.to,
      replyTo: lead.email,
      subject: LEAD_NOTICE_SUBJECT,
      text: leadNoticeText(lead, { ...meta, baseUrl: process.env.APP_BASE_URL ?? "" }),
    });
    return "sent";
  } catch (err) {
    await logStep({
      kind: "error",
      message: t("Demo: powiadomienie o nowym leadzie nie wyszło: {err}", {
        err: err instanceof Error ? err.message : String(err),
      }),
      detail: { source: "demo-lead-notify" },
    }).catch(() => {});
    return "failed";
  }
}
