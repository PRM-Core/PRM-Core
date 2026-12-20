import { sendSms } from "../sms/twilio.server";
import { resolveReplySmsSender } from "../sms/senders.server";
import { sendEmail } from "../email/sendgrid.server";
import { resolveEmailSender } from "../email/senders.server";
import { t } from "@/lib/i18n";

/**
 * How the cases reach patients and doctors. One seam, so the SMS provider in
 * production can differ from the demo's, and so the sender's number is a
 * parameter — today the clinic's one number (variant B), tomorrow a number
 * from a pool per conversation (variant A).
 *
 * Inbound messages come through the existing webhooks (`api.webhooks.inbound-*`),
 * which hand them to `routeInbound` first.
 */
export interface CaseTransport {
  id: string;
  sendSms(input: { to: string; body: string; from?: string | null }): Promise<SendResult>;
  sendEmail(input: {
    to: string;
    subject: string;
    body: string;
    replyTo?: string;
  }): Promise<SendResult>;
}

export interface SendResult {
  providerMessageId: string | null;
  /** The address the message went from, as the provider was asked. */
  from: string;
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The installation's own providers: Twilio (or the demo outbox) and the e-mail sender. */
export const defaultCaseTransport: CaseTransport = {
  id: "default",
  async sendSms({ to, body, from }) {
    const sender = from || (await resolveReplySmsSender())?.value || "";
    if (!sender) throw new Error(t("Brak numeru nadawcy SMS — ustaw go w Integracje → SMS."));
    await sendSms({ to, fromNumber: sender, body });
    return { providerMessageId: null, from: sender };
  },
  async sendEmail({ to, subject, body, replyTo }) {
    const sender = await resolveEmailSender("");
    if (!sender.fromEmail) throw new Error(t("Brak adresu nadawcy e-mail."));
    await sendEmail({
      to,
      fromEmail: sender.fromEmail,
      fromName: sender.fromName,
      subject,
      html: escapeHtml(body).replace(/\n/g, "<br>"),
      ...(replyTo ? { replyTo } : {}),
    });
    return { providerMessageId: null, from: sender.fromEmail };
  },
};

let active: CaseTransport = defaultCaseTransport;

export function caseTransport(): CaseTransport {
  return active;
}

/** For tests, and for an installation with another provider. */
export function registerCaseTransport(transport: CaseTransport | null): void {
  active = transport ?? defaultCaseTransport;
}

/** `sprawa+<token>@domain` — where a doctor's e-mail reply comes back to. */
export async function replyToAddress(token: string): Promise<string> {
  const sender = await resolveEmailSender("");
  const domain = sender.fromEmail.split("@")[1] ?? "";
  return domain ? `sprawa+${token}@${domain}` : "";
}

/** The token from a `sprawa+<token>@…` address, or null. */
export function tokenFromAddress(address: string): string | null {
  const m = /(?:^|[<\s,])sprawa\+([A-Za-z0-9_-]{6,})@/i.exec(address);
  return m ? m[1] : null;
}
