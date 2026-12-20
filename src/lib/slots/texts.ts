/**
 * What the queue writes to a patient. Short on purpose — these are SMS — and
 * every message that asks for something says exactly what to answer.
 *
 * The voice machine's texts are not here: they are prepared separately and
 * need a lawyer's approval (see `voice.ts`).
 */
import { intlLocale, t } from "../i18n";

const TZ = "Europe/Warsaw";

/** "wt. 14.01, 10:30" — weekday, day and hour as the patient reads them in Poland. */
export function slotWhen(ms: number): string {
  const d = new Date(ms);
  const weekday = d.toLocaleDateString(intlLocale(), { timeZone: TZ, weekday: "short" });
  return `${weekday} ${dayOf(ms)}, ${hourOf(ms)}`;
}

/** "28.01" */
export function dayOf(ms: number): string {
  return new Date(ms).toLocaleDateString("pl-PL", {
    timeZone: TZ,
    day: "2-digit",
    month: "2-digit",
  });
}

/** "10:30" */
export function hourOf(ms: number): string {
  return new Date(ms).toLocaleTimeString("pl-PL", {
    timeZone: TZ,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export interface OfferFacts {
  doctor: string;
  slotStartsAt: number;
  ownVisitAt: number;
  expiresAt: number;
  location?: string;
}

export function offerText(f: OfferFacts): string {
  return t(
    "Zwolnił się wcześniejszy termin: {doctor}, {when} (Twoja wizyta: {own}). Odpisz TAK, aby przenieść wizytę. Oferta ważna do {until}.",
    {
      doctor: f.doctor,
      when: slotWhen(f.slotStartsAt),
      own: dayOf(f.ownVisitAt),
      until: hourOf(f.expiresAt),
    },
  );
}

export function takenText(ownVisitAt: number): string {
  return t("Termin został już zajęty, Twoja wizyta {own} bez zmian.", { own: dayOf(ownVisitAt) });
}

export function expiredText(ownVisitAt: number): string {
  return t("Ta oferta jest już nieaktualna, Twoja wizyta {own} bez zmian.", {
    own: dayOf(ownVisitAt),
  });
}

export function confirmedText(f: OfferFacts): string {
  const place = f.location ? `, ${f.location}` : "";
  return t(
    "Potwierdzamy: wizyta przeniesiona na {when}, {doctor}{place}. Poprzedni termin ({own}) został zwolniony.",
    { when: slotWhen(f.slotStartsAt), doctor: f.doctor, place, own: dayOf(f.ownVisitAt) },
  );
}

export function pendingMoveText(f: OfferFacts): string {
  return t(
    "Dziękujemy. Rejestracja potwierdzi SMS-em przeniesienie wizyty na {when}. Do tego czasu obowiązuje termin {own}.",
    { when: slotWhen(f.slotStartsAt), own: dayOf(f.ownVisitAt) },
  );
}

export function moveFailedText(ownVisitAt: number): string {
  return t("Niestety nie udało się przenieść wizyty. Twój termin {own} pozostaje bez zmian.", {
    own: dayOf(ownVisitAt),
  });
}

export function declinedText(ownVisitAt: number): string {
  return t("Rozumiemy. Twoja wizyta {own} pozostaje bez zmian.", { own: dayOf(ownVisitAt) });
}

export function clarifyText(f: OfferFacts): string {
  return t(
    "Nie mamy pewności, czy chcesz przenieść wizytę. Odpisz TAK, aby przenieść ją na {when}, albo NIE, aby zostać przy terminie {own}.",
    { when: slotWhen(f.slotStartsAt), own: dayOf(f.ownVisitAt) },
  );
}

export function withdrawnText(): string {
  return t(
    "Nie będziemy już wysyłać ofert wcześniejszych terminów. Twoje wizyty pozostają bez zmian.",
  );
}

/** The first question, sent with the confirmation of a visit booked through a foreign channel. */
export function consentQuestionText(title: string, startsAt: number): string {
  return t(
    "Potwierdzamy wizytę: {title}, {when}. Czy poinformować Cię, jeśli zwolni się wcześniejszy termin? Odpisz TAK lub NIE.",
    { title, when: slotWhen(startsAt) },
  );
}

export function sameDayQuestionText(): string {
  return t(
    "Dziękujemy, damy znać. Czy możemy także zadzwonić w dniu wizyty, jeśli termin zwolni się tego samego dnia? Odpisz TAK lub NIE.",
  );
}

export function consentSavedText(): string {
  return t("Dziękujemy, zapisane. Zgodę można wycofać, odpisując STOP OFERTY.");
}

export function consentRefusedText(): string {
  return t("Dziękujemy, nie będziemy wysyłać ofert wcześniejszych terminów.");
}

/** The two questions the reception reads out on the phone — shown next to the fields. */
export const RECEPTION_QUESTIONS = {
  earlier: () => t("Czy poinformować Panią/Pana, jeśli zwolni się wcześniejszy termin?"),
  sameDay: () => t("Czy możemy zadzwonić także w dniu wizyty?"),
};
