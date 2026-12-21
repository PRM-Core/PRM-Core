import { t } from "@/lib/i18n";

/**
 * Every text the cases send — to patients and to doctors. Kept together so a
 * lawyer can read them in one place. None names a phone number or an address.
 */

/** How the patient sees who wrote. The agent says it is a machine. */
export const agentLabel = (body: string) => t("Wiadomość automatyczna: {body}", { body });
export const staffLabel = (body: string) => t("Rejestracja: {body}", { body });
export const doctorLabel = (doctor: string, body: string) =>
  t("Odpowiedź lekarza ({doctor}): {body}", { doctor, body });

export const alarmText = (number: string) =>
  t(
    "Jeśli to nagły stan zagrażający życiu lub zdrowiu, zadzwoń natychmiast pod numer alarmowy {number}. Twoją wiadomość przekazaliśmy personelowi.",
    { number },
  );
export const unknownSenderText = () =>
  t(
    "Dzień dobry, nie rozpoznajemy tego numeru. Aby odpowiedzieć, potrzebujemy imienia, nazwiska i daty urodzenia pacjenta. Prosimy nie przesyłać informacji o zdrowiu — rejestracja odezwie się po sprawdzeniu.",
  );
export const whoIsItText = (list: string) =>
  t(
    "Dzień dobry, ten numer jest zapisany przy kilku pacjentach. Kogo dotyczy wiadomość? {list}. Odpisz numerem.",
    { list },
  );
export const promiseText = (n: number, time: string) =>
  t("Przekazaliśmy pytanie (sprawa #{n}), odpowiemy do godz. {time}.", { n, time });
export const inProgressText = (n: number, time: string) =>
  t("Twoja sprawa #{n} jest w toku — odpowiemy do godz. {time}.", { n, time });
export const secureDeliveryText = (n: number) =>
  t(
    "Lekarz odpowiedział na Twoje pytanie (sprawa #{n}). Rejestracja przekaże odpowiedź bezpiecznym kanałem.",
    { n },
  );
export const confirmVisitText = (title: string, when: string, place: string) =>
  place
    ? t("Potwierdzamy wizytę: {title}, {when}, {place}.", { title, when, place })
    : t("Potwierdzamy wizytę: {title}, {when}.", { title, when });
export const recommendationDraft = (doctor: string, date: string, body: string) =>
  doctor
    ? t("Zgodnie z zaleceniami lekarza ({doctor}, {date}): „{body}”.", { doctor, date, body })
    : t("Zgodnie z zaleceniami lekarza ({date}): „{body}”.", { date, body });
export const holdingDraft = () =>
  t("Dzień dobry, dziękujemy za wiadomość. Sprawdzimy to i odpiszemy najszybciej, jak to możliwe.");

// ── to the doctor ──

/**
 * A title is often the patient's own question, or cut short with "…"; the
 * sentence's full stop after it would read "?." or "….".
 */
const tidy = (text: string) => text.replace(/([…?!])\./g, "$1");

export const doctorHeader = (n: number, title: string, patient: string, visit: string) =>
  tidy(headerText(n, title, patient, visit));
const headerText = (n: number, title: string, patient: string, visit: string) =>
  visit
    ? t(
        "Sprawa #{n}: {title}. {patient}, wizyta {visit}. Odpisz: 1 = odpisuję, 2 = nie mój pacjent, 3 = do rejestracji.",
        { n, title, patient, visit },
      )
    : t(
        "Sprawa #{n}: {title}. {patient}. Odpisz: 1 = odpisuję, 2 = nie mój pacjent, 3 = do rejestracji.",
        { n, title, patient },
      );
export const doctorQuestion = (n: number, question: string, draft: string) =>
  draft
    ? t(
        "Sprawa #{n}. Pytanie: „{question}”. Proponowana odpowiedź: „{draft}”. Odpisz OK, aby wysłać, albo napisz własną odpowiedź.",
        { n, question, draft },
      )
    : t("Sprawa #{n}. Pytanie: „{question}”. Napisz odpowiedź, a wyślemy ją pacjentowi.", {
        n,
        question,
      });
export const doctorCombined = (
  n: number,
  title: string,
  patient: string,
  visit: string,
  question: string,
  draft: string,
) =>
  tidy(
    t(
      "Sprawa #{n}: {title}. {patient}{visit}. Pytanie: „{question}”.{draft} Odpisz OK, aby wysłać, albo własną odpowiedź; 2 = nie mój pacjent, 3 = do rejestracji.",
      {
        n,
        title,
        patient,
        visit: visit ? t(", wizyta {visit}", { visit }) : "",
        question,
        draft: draft ? ` ${t("Proponowana odpowiedź: „{draft}”.", { draft })}` : "",
      },
    ),
  );
export const doctorConfirm = (patient: string, n: number, terms: string) =>
  t("Czy na pewno do {patient} (sprawa #{n})? Odpowiedź wymienia: {terms}. Odpisz TAK.", {
    patient,
    n,
    terms,
  });
export const doctorPickCase = (list: string, example: number) =>
  t("Masz kilka otwartych spraw: {list}. Zacznij odpowiedź od numeru sprawy, np. „{example} OK”.", {
    list,
    example,
  });
export const doctorNoCases = () =>
  t("Nie masz teraz otwartych spraw — wiadomość nie została przekazana.");
export const doctorReminder = (n: number, waiting: string) =>
  t("Przypomnienie: sprawa #{n} czeka na odpowiedź. {waiting}", { n, waiting });
export const doctorReminderDecision = () => t("Odpisz 1, 2 albo 3.");
export const doctorReminderAnswer = () => t("Odpisz OK albo własną odpowiedź.");
export const doctorToDesk = (n: number) =>
  t("Sprawa #{n} przekazana do rejestracji. Dziękujemy.", { n });
export const doctorSent = (n: number) => t("Wysłano odpowiedź do pacjenta (sprawa #{n}).", { n });
export const doctorNeedText = (n: number) =>
  t("Sprawa #{n}: nie ma proponowanej odpowiedzi — napisz własną.", { n });
export const doctorBlocked = (n: number) =>
  t(
    "Sprawa #{n}: odpowiedź zawiera numer telefonu albo adres e-mail, więc nie wyszła do pacjenta. Przekazaliśmy ją rejestracji.",
    { n },
  );
