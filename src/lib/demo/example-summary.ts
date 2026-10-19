/**
 * A prepared example of PRM_Agent's patient summary, for a public demo's
 * first screen — composed from the patient's stored data by rules, with no
 * model. Same four sections as the real summary (`SUMMARY_PROMPT` in
 * ai/contact-agent.server.ts), so a visitor sees what the card holds before
 * the model has run; the card labels it as an example (source `example`),
 * and "Podsumuj ponownie" asks the model for real. Pure, client-safe.
 */
import { t } from "@/lib/i18n";

export interface ExampleVisit {
  title: string;
  startsAt: number;
  /** "completed" | "no_show" | "cancelled" | "booked" */
  state: string;
}

export interface ExampleFacts {
  firstName: string;
  /** YYYY-MM-DD */
  createdAt: string;
  status: string;
  source: string;
  visits: ExampleVisit[];
  tags: string[];
  consentEmail: boolean;
  consentSms: boolean;
  hasPhone: boolean;
  /** NPS score 0–10 as stored, or empty. */
  nps: string;
  /** A message from the patient still waiting for an answer. */
  unanswered: boolean;
}

const DAY = 86_400_000;

function day(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function exampleSummary(f: ExampleFacts, now: number): string {
  const past = f.visits.filter((v) => v.startsAt <= now).sort((a, b) => b.startsAt - a.startsAt);
  const completed = past.filter((v) => v.state === "completed");
  const noShows = past.filter((v) => v.state === "no_show");
  const next = f.visits
    .filter((v) => v.startsAt > now && v.state === "booked")
    .sort((a, b) => a.startsAt - b.startsAt)[0];

  const who =
    f.status === "lead"
      ? t("{name} — lead z „{source}” od {since}, jeszcze bez wizyty.", {
          name: f.firstName,
          source: f.source || "—",
          since: f.createdAt,
        })
      : t("{name} — pacjent od {since}, {n} odbytych wizyt.", {
          name: f.firstName,
          since: f.createdAt,
          n: completed.length,
        });

  const history: string[] = [];
  if (completed[0])
    history.push(
      t("Ostatnio: {title} ({date}).", {
        title: completed[0].title,
        date: day(completed[0].startsAt),
      }),
    );
  if (noShows.length > 0)
    history.push(
      t("Nieobecności: {n}, ostatnia {date}.", {
        n: noShows.length,
        date: day(noShows[0].startsAt),
      }),
    );
  if (next)
    history.push(t("Umówiony: {title}, {date}.", { title: next.title, date: day(next.startsAt) }));
  if (f.nps) history.push(t("Ocena NPS po wizycie: {score}.", { score: f.nps }));
  if (history.length === 0) history.push(t("Mało danych — brak wizyt i wiadomości w historii."));

  const watch: string[] = [];
  if (!f.consentSms) watch.push(t("brak zgody na SMS (przypomnienie tylko e-mailem)"));
  if (!f.consentEmail) watch.push(t("brak zgody na e-mail"));
  if (!f.hasPhone) watch.push(t("brak numeru telefonu"));
  if (noShows.length > 0 && next) watch.push(t("wcześniejsza nieobecność przy umówionej wizycie"));
  if (f.nps && Number(f.nps) <= 6) watch.push(t("niska ocena wizyty"));
  if (f.unanswered) watch.push(t("czeka na odpowiedź w skrzynce"));

  let step: string;
  if (f.unanswered) step = t("Odpowiedzieć na wiadomość w skrzynce jeszcze dziś.");
  else if (f.nps && Number(f.nps) <= 6)
    step = t("Telefon od kierownika placówki: zapytać, co poprawić.");
  else if (next && noShows.length > 0)
    step = f.hasPhone
      ? t("Zadzwonić dzień przed wizytą i potwierdzić termin.")
      : t("Potwierdzić termin e-mailem dzień przed wizytą.");
  else if (f.status === "lead")
    step = t("Zaproponować pierwszą konsultację — telefon albo e-mail z linkiem.");
  else if (!next && completed[0] && now - completed[0].startsAt > 300 * DAY)
    step = t("Zaprosić na wizytę kontrolną — minął prawie rok.");
  else if (next) step = t("Nic pilnego — przypomnienie wyjdzie automatycznie przed wizytą.");
  else step = t("Zaproponować kolejną wizytę przy najbliższym kontakcie.");

  return [
    `**${t("Kim jest")}** ${who}`,
    `**${t("Historia")}** ${history.join(" ")}`,
    `**${t("Na co uważać")}** ${watch.length > 0 ? `${watch.join("; ")}.` : t("Nic szczególnego.")}`,
    `**${t("Proponowany następny krok")}** ${step}`,
  ].join("\n\n");
}
