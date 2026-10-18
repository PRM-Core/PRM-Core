/**
 * The public demo's entry form — what a prospective client leaves before
 * entering. One schema for the browser (instant feedback) and the server
 * (the only check that counts). Pure, client-safe.
 */
import { z } from "zod";
import { t } from "@/lib/i18n";
import { dialCodeOf, isKnownCountry } from "./countries";

/**
 * The honeypot: a field hidden from people (off-screen, `tabIndex=-1`,
 * `autocomplete=off`) that form-filling bots fill in. Named like something a
 * bot wants to fill. A submission with anything in it is treated as a bot —
 * answered like a success, so the bot learns nothing, and stored nowhere.
 */
export const HONEYPOT_FIELD = "website";

const text = (max: number, required: string) =>
  z
    .string()
    .trim()
    .min(1, required)
    .max(max, t("Najwyżej {n} znaków.", { n: max }));

export const demoLeadSchema = () =>
  z.object({
    firstName: text(60, t("Podaj imię.")),
    lastName: text(80, t("Podaj nazwisko.")),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .max(160, t("Najwyżej {n} znaków.", { n: 160 }))
      .email(t("Nieprawidłowy adres e-mail.")),
    phoneCountry: z.string().refine(isKnownCountry, t("Wybierz kierunkowy z listy.")),
    /** The number without the dial code — spaces and dashes allowed, stripped on the server. */
    phoneNumber: z
      .string()
      .trim()
      .transform((v) => v.replace(/[\s\-().]/g, ""))
      .refine(
        (v) => /^\d{4,14}$/.test(v),
        t("Podaj numer telefonu (same cyfry, bez kierunkowego)."),
      ),
    position: text(100, t("Podaj stanowisko.")),
    facility: text(140, t("Podaj nazwę placówki.")),
    country: z.string().refine(isKnownCountry, t("Wybierz kraj z listy.")),
    consent: z.literal(true, {
      errorMap: () => ({ message: t("Bez tej zgody nie możemy udostępnić demo.") }),
    }),
    marketing: z.boolean().default(false),
    [HONEYPOT_FIELD]: z.string().max(500).optional().default(""),
  });

export type DemoLeadInput = z.input<ReturnType<typeof demoLeadSchema>>;
export type DemoLead = z.output<ReturnType<typeof demoLeadSchema>>;

/** `+48 000111222` — the dial code and the digits, as stored and exported. */
export function fullPhone(lead: Pick<DemoLead, "phoneCountry" | "phoneNumber">): string {
  // Digits as typed: a leading zero is a trunk prefix in some countries and
  // part of the number in others (Italy), so it is not ours to drop.
  return `+${dialCodeOf(lead.phoneCountry)} ${lead.phoneNumber.replace(/\D/g, "")}`;
}

/** Is this submission a bot's: the honeypot has something in it. */
export function isBotSubmission(input: { [HONEYPOT_FIELD]?: unknown }): boolean {
  const v = input[HONEYPOT_FIELD];
  return typeof v === "string" && v.trim().length > 0;
}

export interface ConsentWording {
  controller: string;
  privacyUrl: string;
  /** The processing consent, as the visitor reads it next to the checkbox. */
  consent: string;
  /** The separate, unchecked marketing consent. */
  marketing: string;
}

/**
 * The consent texts. The controller's name and the privacy policy's address
 * come from the installation's `.env` (`PRM_DEMO_CONTROLLER`,
 * `PRM_DEMO_PRIVACY_URL`) — the product names no company. Without them the
 * text speaks of "the operator of this demo", and the docs tell the
 * installation to set both.
 */
export function consentWording(controllerRaw: string, privacyUrlRaw: string): ConsentWording {
  const controller = controllerRaw.trim() || t("operator tej wersji demonstracyjnej");
  const privacyUrl = /^https?:\/\//i.test(privacyUrlRaw.trim()) ? privacyUrlRaw.trim() : "";
  const policy = privacyUrl
    ? t("Zasady przetwarzania: {url}.", { url: privacyUrl })
    : t("Zasady przetwarzania poda administrator danych na prośbę.");
  return {
    controller,
    privacyUrl,
    consent: t(
      "Wyrażam zgodę na przetwarzanie moich danych podanych w formularzu przez {controller} (administrator danych) w celu udostępnienia mi wersji demonstracyjnej PRM Core i kontaktu w sprawie tej prezentacji. Zgodę mogę wycofać w każdej chwili. {policy}",
      { controller, policy },
    ),
    marketing: t(
      "Chcę otrzymywać od {controller} informacje handlowe o PRM Core e-mailem i telefonicznie. Zgoda jest dobrowolna i mogę ją wycofać w każdej chwili.",
      { controller },
    ),
  };
}
