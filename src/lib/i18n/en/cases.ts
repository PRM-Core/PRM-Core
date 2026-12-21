/** Cases: the front desk's "Cases" view, the patient card's cases, and the SMS to patients and doctors. */
export const cases: Record<string, string> = {
  // ── SMS and e-mail to the patient ──
  "Wiadomość automatyczna: {body}": "Automated message: {body}",
  "Rejestracja: {body}": "Front desk: {body}",
  "Odpowiedź lekarza ({doctor}): {body}": "Doctor's answer ({doctor}): {body}",
  "Jeśli to nagły stan zagrażający życiu lub zdrowiu, zadzwoń natychmiast pod numer alarmowy {number}. Twoją wiadomość przekazaliśmy personelowi.":
    "If this is an emergency that threatens life or health, call {number} now. We have passed your message to our staff.",
  "Dzień dobry, nie rozpoznajemy tego numeru. Aby odpowiedzieć, potrzebujemy imienia, nazwiska i daty urodzenia pacjenta. Prosimy nie przesyłać informacji o zdrowiu — rejestracja odezwie się po sprawdzeniu.":
    "Hello, we do not recognise this number. To answer we need the patient's first name, surname and date of birth. Please do not send health information — the front desk will get back to you once it has checked.",
  "Dzień dobry, ten numer jest zapisany przy kilku pacjentach. Kogo dotyczy wiadomość? {list}. Odpisz numerem.":
    "Hello, this number belongs to several patients. Who is the message about? {list}. Reply with the number.",
  "Przekazaliśmy pytanie (sprawa #{n}), odpowiemy do godz. {time}.":
    "We have passed your question on (case #{n}) and will answer by {time}.",
  "Twoja sprawa #{n} jest w toku — odpowiemy do godz. {time}.":
    "Your case #{n} is in progress — we will answer by {time}.",
  "Lekarz odpowiedział na Twoje pytanie (sprawa #{n}). Rejestracja przekaże odpowiedź bezpiecznym kanałem.":
    "The doctor has answered your question (case #{n}). The front desk will send you the answer through a secure channel.",
  "Potwierdzamy wizytę: {title}, {when}, {place}.":
    "Your visit is confirmed: {title}, {when}, {place}.",
  "Potwierdzamy wizytę: {title}, {when}.": "Your visit is confirmed: {title}, {when}.",
  "Zgodnie z zaleceniami lekarza ({date}): „{body}”.":
    "According to the doctor's recommendations ({date}): “{body}”.",
  "Zgodnie z zaleceniami lekarza ({doctor}, {date}): „{body}”.":
    "According to the doctor's recommendations ({doctor}, {date}): “{body}”.",
  "Dzień dobry, dziękujemy za wiadomość. Sprawdzimy to i odpiszemy najszybciej, jak to możliwe.":
    "Hello, thank you for your message. We will look into it and reply as soon as we can.",
  "PRM Core — sprawy": "PRM Core — cases",
  "Sprawa #{n}": "Case #{n}",
  "Sprawa #{n}: {title}": "Case #{n}: {title}",

  // ── SMS to the doctor ──
  "Sprawa #{n}: {title}. {patient}, wizyta {visit}. Odpisz: 1 = odpisuję, 2 = nie mój pacjent, 3 = do rejestracji.":
    "Case #{n}: {title}. {patient}, visit {visit}. Reply: 1 = I'll answer, 2 = not my patient, 3 = to the front desk.",
  "Sprawa #{n}: {title}. {patient}. Odpisz: 1 = odpisuję, 2 = nie mój pacjent, 3 = do rejestracji.":
    "Case #{n}: {title}. {patient}. Reply: 1 = I'll answer, 2 = not my patient, 3 = to the front desk.",
  "Sprawa #{n}. Pytanie: „{question}”. Proponowana odpowiedź: „{draft}”. Odpisz OK, aby wysłać, albo napisz własną odpowiedź.":
    "Case #{n}. Question: “{question}”. Suggested answer: “{draft}”. Reply OK to send it, or write your own answer.",
  "Sprawa #{n}. Pytanie: „{question}”. Napisz odpowiedź, a wyślemy ją pacjentowi.":
    "Case #{n}. Question: “{question}”. Write your answer and we will send it to the patient.",
  "Sprawa #{n}: {title}. {patient}{visit}. Pytanie: „{question}”.{draft} Odpisz OK, aby wysłać, albo własną odpowiedź; 2 = nie mój pacjent, 3 = do rejestracji.":
    "Case #{n}: {title}. {patient}{visit}. Question: “{question}”.{draft} Reply OK to send it, or your own answer; 2 = not my patient, 3 = to the front desk.",
  ", wizyta {visit}": ", visit {visit}",
  "Proponowana odpowiedź: „{draft}”.": "Suggested answer: “{draft}”.",
  "Czy na pewno do {patient} (sprawa #{n})? Odpowiedź wymienia: {terms}. Odpisz TAK.":
    "Is this really for {patient} (case #{n})? The answer mentions: {terms}. Reply YES.",
  "Masz kilka otwartych spraw: {list}. Zacznij odpowiedź od numeru sprawy, np. „{example} OK”.":
    "You have several open cases: {list}. Start your reply with the case number, e.g. “{example} OK”.",
  "Nie masz teraz otwartych spraw — wiadomość nie została przekazana.":
    "You have no open cases right now — the message was not passed on.",
  "Przypomnienie: sprawa #{n} czeka na odpowiedź. {waiting}":
    "Reminder: case #{n} is waiting for your answer. {waiting}",
  "Odpisz 1, 2 albo 3.": "Reply 1, 2 or 3.",
  "Odpisz OK albo własną odpowiedź.": "Reply OK or your own answer.",
  "Sprawa #{n} przekazana do rejestracji. Dziękujemy.":
    "Case #{n} passed to the front desk. Thank you.",
  "Wysłano odpowiedź do pacjenta (sprawa #{n}).":
    "Your answer has been sent to the patient (case #{n}).",
  "Sprawa #{n}: nie ma proponowanej odpowiedzi — napisz własną.":
    "Case #{n}: there is no suggested answer — please write your own.",
  "Sprawa #{n}: odpowiedź zawiera numer telefonu albo adres e-mail, więc nie wyszła do pacjenta. Przekazaliśmy ją rejestracji.":
    "Case #{n}: the answer contains a phone number or an e-mail address, so it was not sent to the patient. We have passed it to the front desk.",
  "Sprawa #{n}: wiadomość wygląda na stan nagły — pacjent dostał numer alarmowy {number}.":
    "Case #{n}: the message looks like an emergency — the patient has been told to call {number}.",

  // ── Topics and categories ──
  "Godziny otwarcia": "Opening hours",
  "Adres placówki": "Clinic address",
  "Dojazd i parking": "Directions and parking",
  "Przygotowanie do wizyty": "Preparing for the visit",
  Płatności: "Payments",
  "Potwierdzenie wizyty": "Visit confirmation",
  "Zmiana terminu": "Rescheduling",
  "Pilne — możliwy stan nagły": "Urgent — possible emergency",
  "godziny otwarcia": "opening hours",
  adres: "address",
  "dojazd i parking": "directions and parking",
  "przygotowanie do wizyty": "preparing for the visit",
  "potwierdzenie wizyty": "visit confirmation",
  "zmiana terminu": "rescheduling",
  Organizacyjna: "Organisational",
  "Z zaleceń lekarza": "From the doctor's recommendations",
  Medyczna: "Medical",
  Alarm: "Alarm",
  "Nierozpoznany nadawca": "Unrecognised sender",
  organizacyjna: "organisational",
  "z zaleceń lekarza": "from the doctor's recommendations",
  medyczna: "medical",
  alarm: "alarm",
  "nierozpoznany nadawca": "unrecognised sender",

  // ── Statuses ──
  Nowa: "New",
  "Odpowiedział agent": "Answered by the agent",
  "Czeka na rejestrację": "Waiting for the front desk",
  "U lekarza — czeka na 1/2/3": "With the doctor — waiting for 1/2/3",
  "Lekarz odpisuje": "Doctor is answering",
  Zamknięta: "Closed",

  // ── Notes in the case ──
  "Agent: {category} — słowa: {words}.": "Agent: {category} — words: {words}.",
  "Alarm: pacjent dostał numer alarmowy {number}. Skontaktuj się z nim.":
    "Alarm: the patient was told to call {number}. Get in touch with them.",
  "Baza wiedzy nie ma odpowiedzi — szkic do uzupełnienia i zatwierdzenia.":
    "The knowledge base has no answer — a draft to complete and approve.",
  "Brak reakcji w terminie — przekazano kolejnej osobie.":
    "No reaction in time — passed to the next person.",
  "Cytat z zaleceń lekarza — do zatwierdzenia.":
    "A quote from the doctor's recommendations — to approve.",
  "Kontrola przed wysyłką: odpowiedź wymienia {terms} — spoza karty sprawy. Lekarz musi potwierdzić.":
    "Check before sending: the answer mentions {terms} — not in the case. The doctor must confirm.",
  "Lekarz ({doctor}) nie odpowiedział w terminie — sprawa wraca do rejestracji.":
    "The doctor ({doctor}) did not answer in time — the case goes back to the front desk.",
  "Lekarz ({doctor}) przekazał sprawę rejestracji.":
    "The doctor ({doctor}) passed the case to the front desk.",
  "Lekarz nie ma numeru ani adresu do spraw — przekazano rejestracji.":
    "The doctor has no number or address for cases — passed to the front desk.",
  "Odpowiedź lekarza gotowa — przekaż ją pacjentowi bezpiecznym kanałem (zaszyfrowany e-mail), potem zamknij sprawę.":
    "The doctor's answer is ready — send it to the patient through a secure channel (encrypted e-mail), then close the case.",
  "Odpowiedź lekarza zawiera dane kontaktowe — nie wyszła. Przekaż ją po poprawce.":
    "The doctor's answer contains contact details — it was not sent. Send it once corrected.",
  "Odpowiedź napisana przez lekarza.": "Answer written by the doctor.",
  "Pacjent dopisał wiadomość — lekarz zobaczy ją w pytaniu.":
    "The patient added a message — the doctor will see it in the question.",
  "Pytanie medyczne do: {doctor} — brak kontaktu do lekarza albo odmówił. Wybierz lekarza.":
    "Medical question for: {doctor} — no contact for the doctor, or they declined. Choose a doctor.",
  "Pytanie medyczne, ale pacjent nie ma wizyty u żadnego lekarza — wybierz lekarza.":
    "A medical question, but the patient has no visit with any doctor — choose a doctor.",
  "Pytanie medyczne, niska pewność wyboru lekarza ({doctor}) — potwierdź albo wybierz innego.":
    "A medical question, low confidence in the doctor chosen ({doctor}) — confirm or choose another.",
  "Pytanie o zalecenia lekarza: agent przygotował cytat do zatwierdzenia.":
    "A question about the doctor's recommendations: the agent prepared a quote to approve.",
  "Pytanie złożone albo spoza tematów, na które agent odpowiada sam — szkic do zatwierdzenia.":
    "A complex question, or one outside the topics the agent answers itself — a draft to approve.",
  "Nadawca spoza bazy — sprawdź, kto to, i przypisz sprawę do pacjenta.":
    "A sender not in the database — check who it is and assign the case to a patient.",
  "Szkic agenta dla lekarza — z zaleceń po wizycie.":
    "The agent's draft for the doctor — from the post-visit recommendations.",
  "Szkic agenta zatwierdzony przez lekarza („OK”).":
    "The agent's draft approved by the doctor (“OK”).",
  "Szkic poprawiony przez: {name}.": "Draft corrected by: {name}.",
  "Zatrzymane: treść zawiera dane kontaktowe lekarza.":
    "Stopped: the text contains the doctor's contact details.",
  "Zatrzymano wiadomość do lekarza: zawierała dane kontaktowe pacjenta.":
    "A message to the doctor was stopped: it contained the patient's contact details.",
  "Wiadomość nie wyszła — szczegóły w sprawie.": "The message was not sent — details in the case.",

  // ── Errors ──
  "Brak adresu nadawcy e-mail.": "No sender e-mail address.",
  "Brak nazwiska lekarza.": "No doctor's name.",
  "Brak numeru i adresu pacjenta.": "No patient phone number or address.",
  "Brak numeru nadawcy SMS — ustaw go w Integracje → SMS.":
    "No SMS sender number — set it in Integrations → SMS.",
  "Brak treści do wysłania.": "Nothing to send.",
  "Najpierw przypisz sprawę do pacjenta.": "Assign the case to a patient first.",
  "Nie udało się wysłać wiadomości do lekarza: {err}":
    "Could not send the message to the doctor: {err}",
  "Nie udało się wysłać: {err}": "Could not send: {err}",
  "Nie znaleziono lekarza.": "Doctor not found.",
  "Nie znaleziono sprawy.": "Case not found.",
  "Pacjent nie zgadza się na kontakt tym kanałem.":
    "The patient does not agree to contact through this channel.",
  "Zalecenie nie może być puste.": "A recommendation cannot be empty.",
  "Ustawienia spraw zmienia administrator.": "Case settings are changed by an administrator.",
  "Kontakty lekarzy zmienia administrator.": "Doctors' contacts are changed by an administrator.",
  "[PRM Engine] obsługa spraw nie powiodła się": "[PRM Engine] case handling failed",

  // ── The Cases view ──
  Sprawy: "Cases",
  "Sprawy — PRM Core": "Cases — PRM Core",
  "Każda wiadomość pacjenta to sprawa. Agent odpowiada sam na proste pytania organizacyjne z bazy wiedzy, na resztę przygotowuje szkic dla rejestracji, a pytania medyczne przekazuje lekarzowi SMS-em lub e-mailem. Pacjent i lekarz nie widzą swoich numerów ani adresów.":
    "Every patient message is a case. The agent answers simple organisational questions from the knowledge base itself, drafts the rest for the front desk, and passes medical questions to the doctor by SMS or e-mail. Patient and doctor never see each other's numbers or addresses.",
  "Sprawy są wyłączone — włącza je administrator.":
    "Cases are off — an administrator turns them on.",
  "Ustawienia spraw": "Case settings",
  "Otwarte sprawy": "Open cases",
  "Każda osoba": "Anyone",
  "Każda kategoria": "Any category",
  "Tylko odpowiedzi agenta": "Agent's answers only",
  "Brak spraw w tym widoku.": "No cases in this view.",
  "Wybierz sprawę z listy.": "Choose a case from the list.",
  "nadawca nierozpoznany": "unrecognised sender",
  eskalowana: "escalated",
  "po terminie {n} min": "{n} min overdue",
  "{n} min do terminu": "{n} min left",
  "{n} godz. do terminu": "{n} h left",
  "Lekarz: {name}": "Doctor: {name}",
  "Rejestracja: {name}": "Front desk: {name}",
  "od: {party}": "from: {party}",
  "do: {party}": "to: {party}",
  pacjent: "patient",
  zastąpiony: "replaced",
  "nie wysłano": "not sent",
  "zatwierdził(a): {name}": "approved by: {name}",
  "Agent wyłączony w tej sprawie": "Agent off in this case",
  "Nadawca: {address}": "Sender: {address}",
  "wizyta {when}, {doctor}": "visit {when}, {doctor}",
  "lekarz: {doctor} (pewność {p}%)": "doctor: {doctor} ({p}% confidence)",
  "Zalecenia lekarza w karcie ({n})": "Doctor's recommendations on file ({n})",
  "Ten numer ma kilku pacjentów. Kogo dotyczy sprawa?":
    "This number has several patients. Who is the case about?",
  "Sprawa przypisana.": "Case assigned.",
  "Odpowiedź lekarza do przekazania": "Doctor's answer to pass on",
  "Szkic do zatwierdzenia": "Draft to approve",
  "Odpowiedź do pacjenta": "Answer to the patient",
  "SMS: {n} części{u}": "SMS: {n} part(s){u}",
  "polskie znaki": "special characters",
  "Wysłano do pacjenta.": "Sent to the patient.",
  Popraw: "Correct",
  "Wybierz lekarza": "Choose a doctor",
  "Przekazano lekarzowi.": "Passed to the doctor.",
  "Przekaż lekarzowi": "Pass to a doctor",
  "Rozmowa przejęta — agent nie pisze w tej sprawie.":
    "Conversation taken over — the agent no longer writes in this case.",
  "Przejmij rozmowę": "Take over",
  "Sprawa zamknięta.": "Case closed.",
  "Zamknij sprawę": "Close case",
  "Agent odpowiedział z bazy wiedzy. Sprawa zamknie się sama po dobie ciszy.":
    "The agent answered from the knowledge base. The case closes itself after a quiet day.",
  "Nadawca spoza bazy. Sprawdź tożsamość (imię, nazwisko, data urodzenia) i przypisz sprawę do pacjenta.":
    "A sender not in the database. Check their identity (name, surname, date of birth) and assign the case to a patient.",
  "Szukaj pacjenta…": "Search for a patient…",
  "Ustawienia spraw zapisane.": "Case settings saved.",
  "Sprawy włączone": "Cases on",
  "Wiadomości pacjentów (SMS, e-mail) obsługuje agent spraw. Automatyzacje „Wiadomość od pacjenta” wtedy nie startują.":
    "Patient messages (SMS, e-mail) are handled by the cases agent. “Patient message” automations do not start then.",
  "Odpowiedź lekarza nie SMS-em": "Doctor's answer not by SMS",
  "Treść medyczna nie idzie SMS-em: pacjent dostaje informację, a rejestracja przekazuje odpowiedź bezpiecznym kanałem. Wyłącz tylko na danych testowych.":
    "Medical content does not go by SMS: the patient gets a notice, and the front desk sends the answer through a secure channel. Turn off only with test data.",
  "Lekarz widzi datę wizyty": "Doctor sees the visit date",
  "Nagłówek do lekarza: imię, inicjał nazwiska, tytuł sprawy — i data wizyty, jeśli włączone.":
    "The header to the doctor: first name, surname initial, case title — and the visit date, if on.",
  "Przy wysokiej pewności od razu pytanie": "Straight to the question when confident",
  "Nagłówek i pytanie w jednej wiadomości, gdy pewność wyboru lekarza jest co najmniej 90%. Odpowiedź „2” nadal działa.":
    "Header and question in one message when the confidence in the doctor is at least 90%. Replying “2” still works.",
  "Na co agent odpowiada sam (z bazy wiedzy)":
    "What the agent answers itself (from the knowledge base)",
  "Rejestracja ma (min)": "Front desk has (min)",
  "Lekarz ma (min)": "Doctor has (min)",
  "Ciąg dalszy rozmowy (min)": "Conversation continues (min)",
  "Najdłuższa odpowiedź agenta (znaki)": "Longest agent answer (characters)",
  "Kontakty lekarzy do spraw": "Doctors' contacts for cases",
  "Numer i adres lekarza nigdy nie trafiają do pacjenta. Lekarz bez kontaktu nie dostaje spraw — trafiają do rejestracji.":
    "A doctor's number and address never reach the patient. A doctor without a contact gets no cases — they go to the front desk.",
  aktywny: "active",
  "Zapisano kontakt lekarza.": "Doctor's contact saved.",

  // ── The patient card ──
  "Sprawy i zalecenia": "Cases and recommendations",
  "Każda wiadomość pacjenta to sprawa: kto odpowiedział (agent, rejestracja, lekarz) i kiedy. Zalecenia lekarza wpisane tutaj agent cytuje w szkicach — sam nie udziela porad.":
    "Every patient message is a case: who answered (agent, front desk, doctor) and when. The agent quotes the doctor's recommendations entered here in its drafts — it gives no advice of its own.",
  "Pacjent nie ma jeszcze spraw.": "The patient has no cases yet.",
  "Zalecenia lekarza": "Doctor's recommendations",
  "Brak wpisanych zaleceń.": "No recommendations entered.",
  "Np. Opatrunek zmieniać co 2 dni, po 5 dniach można go zdjąć.":
    "E.g. Change the dressing every 2 days; it can come off after 5 days.",
  "Lekarz (opcjonalnie)": "Doctor (optional)",
  "Dodaj zalecenie": "Add recommendation",
  "Zalecenie zapisane.": "Recommendation saved.",

  // ── Audit trail ──
  "nowa sprawa": "new case",
  "zmiana stanu sprawy": "case status change",
  "zatwierdzenie szkicu w sprawie": "case draft approved",
  "poprawienie szkicu w sprawie": "case draft corrected",
  "przekazanie sprawy lekarzowi": "case passed to a doctor",
  "przejęcie rozmowy w sprawie": "case conversation taken over",
  "wysyłka w sprawie": "case message sent",
  "ujawnienie danych pacjenta lekarzowi": "patient data disclosed to a doctor",
  "zatrzymanie wiadomości z danymi kontaktowymi": "message with contact details stopped",
  "eskalacja sprawy": "case escalated",
  "przypisanie sprawy do pacjenta": "case assigned to a patient",
  "zamknięcie sprawy": "case closed",
};
