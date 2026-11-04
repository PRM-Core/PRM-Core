import process from "node:process";
import { leadNoticeConfig, notifyDemoLead } from "../src/lib/demo/lead-notify.server";
import { isDemoMode } from "../src/lib/demo/mode.server";

/**
 * Próbne „New Lead - Demo PRM” — sprawdzenie skrzynki SMTP demo po
 * wpisaniu `PRM_DEMO_SMTP_*` i `PRM_DEMO_LEAD_NOTIFY_TO` do `.env`.
 *
 *   bun scripts/demo-powiadomienie-test.ts
 *
 * Wysyła jedną wiadomość z jawnie zmyślonym leadem na adres z
 * `PRM_DEMO_LEAD_NOTIFY_TO`. Niczego nie zapisuje w bazie. Hasła nie wypisuje.
 */
async function main() {
  if (!isDemoMode()) {
    console.error("To nie jest instalacja demo (PRM_DEMO=1) — powiadomień nie ma.");
    process.exit(1);
  }
  const cfg = leadNoticeConfig();
  if (!cfg) {
    console.error(
      "Brak ustawień: PRM_DEMO_LEAD_NOTIFY_TO, PRM_DEMO_SMTP_HOST, PRM_DEMO_SMTP_USER, PRM_DEMO_SMTP_PASSWORD.",
    );
    process.exit(1);
  }
  console.log(
    `Serwer: ${cfg.smtp.host}:${cfg.smtp.port} (${cfg.smtp.security}), nadawca: ${cfg.from}, odbiorca: ${cfg.to}`,
  );
  const result = await notifyDemoLead(
    {
      firstName: "Test",
      lastName: "Przykładowy",
      email: "test.lead@example.test",
      phoneCountry: "PL",
      phoneNumber: "000000000",
      position: "Test — wiadomość próbna",
      facility: "Przychodnia Przykładowa",
      country: "PL",
      consent: true,
      marketing: false,
      website: "",
    },
    { returning: false, visits: 1, locale: "pl", at: Date.now() },
  );
  if (result === "sent") {
    console.log(`Wysłane — sprawdź skrzynkę ${cfg.to} (także folder spam).`);
    process.exit(0);
  }
  console.error("Nie wyszło — powód jest w dzienniku silnika (Automatyzacje → PRM Engine).");
  process.exit(1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
