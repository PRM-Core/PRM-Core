/** The earlier-slot queue: the reception's "Freed slots" view, its settings and report, and the SMS it sends. */
export const slotQueue: Record<string, string> = {
  // ── SMS to the patient ──
  "Zwolnił się wcześniejszy termin: {doctor}, {when} (Twoja wizyta: {own}). Odpisz TAK, aby przenieść wizytę. Oferta ważna do {until}.":
    "An earlier slot has opened: {doctor}, {when} (your visit: {own}). Reply YES to move your visit. Offer valid until {until}.",
  "Termin został już zajęty, Twoja wizyta {own} bez zmian.":
    "The slot has already been taken; your visit on {own} stays as it is.",
  "Ta oferta jest już nieaktualna, Twoja wizyta {own} bez zmian.":
    "This offer is no longer valid; your visit on {own} stays as it is.",
  "Potwierdzamy: wizyta przeniesiona na {when}, {doctor}{place}. Poprzedni termin ({own}) został zwolniony.":
    "Confirmed: your visit is moved to {when}, {doctor}{place}. The previous date ({own}) has been released.",
  "Dziękujemy. Rejestracja potwierdzi SMS-em przeniesienie wizyty na {when}. Do tego czasu obowiązuje termin {own}.":
    "Thank you. The front desk will confirm by SMS that your visit is moved to {when}. Until then your visit on {own} stands.",
  "Niestety nie udało się przenieść wizyty. Twój termin {own} pozostaje bez zmian.":
    "Unfortunately the visit could not be moved. Your visit on {own} stays as it is.",
  "Rozumiemy. Twoja wizyta {own} pozostaje bez zmian.":
    "Understood. Your visit on {own} stays as it is.",
  "Nie mamy pewności, czy chcesz przenieść wizytę. Odpisz TAK, aby przenieść ją na {when}, albo NIE, aby zostać przy terminie {own}.":
    "We are not sure whether you want to move your visit. Reply YES to move it to {when}, or NO to keep {own}.",
  "Nie będziemy już wysyłać ofert wcześniejszych terminów. Twoje wizyty pozostają bez zmian.":
    "We will not send earlier-slot offers any more. Your visits stay as they are.",
  "Potwierdzamy wizytę: {title}, {when}. Czy poinformować Cię, jeśli zwolni się wcześniejszy termin? Odpisz TAK lub NIE.":
    "Your visit is confirmed: {title}, {when}. Shall we let you know if an earlier slot opens? Reply YES or NO.",
  "Dziękujemy, damy znać. Czy możemy także zadzwonić w dniu wizyty, jeśli termin zwolni się tego samego dnia? Odpisz TAK lub NIE.":
    "Thank you, we will. May we also call you on the day of the visit if a slot opens that same day? Reply YES or NO.",
  "Dziękujemy, zapisane. Zgodę można wycofać, odpisując STOP OFERTY.":
    "Thank you, noted. You can withdraw at any time by replying STOP OFFERS.",
  "Dziękujemy, nie będziemy wysyłać ofert wcześniejszych terminów.":
    "Thank you, we will not send earlier-slot offers.",

  // ── the questions the reception reads out ──
  "Czy poinformować Panią/Pana, jeśli zwolni się wcześniejszy termin?":
    "Shall we let you know if an earlier slot opens?",
  "Czy możemy zadzwonić także w dniu wizyty?": "May we also call you on the day of the visit?",

  // ── engine log ──
  "Kolejka terminów: błąd przy terminie {id}: {err}": "Slot queue: error at slot {id}: {err}",
  "Kolejka terminów: nie udało się wysłać SMS-a: {err}":
    "Slot queue: the SMS could not be sent: {err}",
  "Kolejka terminów: nie udało się zapisać przeniesienia wizyty w grafiku ({err}) — zadanie dla rejestracji.":
    "Slot queue: the move could not be written to the schedule ({err}) — a task for the front desk.",
  "Kolejka terminów: połączenie automatu nie doszło do skutku: {err}":
    "Slot queue: the voice machine's call did not go through: {err}",
  "Kolejka terminów: termin {doctor}, {when} przepadł — {reason}.":
    "Slot queue: the slot {doctor}, {when} was lost — {reason}.",
  "[PRM Engine] kolejka terminów nie powiodła się": "[PRM Engine] the slot queue failed",
  "nikt nie przyjął oferty": "nobody accepted the offer",
  "brak kandydatów": "no candidates",
  "Ustawienia kolejki terminów zmienia administrator.":
    "The slot queue's settings are changed by an administrator.",
  "Termin musi być w przyszłości.": "The slot has to be in the future.",

  // ── booking webhook, test mode ──
  "(nie przysłano — pacjent może zostać zapytany SMS-em)":
    "(not sent — the patient may be asked by SMS)",
  "udzielona, także telefon w dniu wizyty": "given, including a call on the day of the visit",

  // ── the view ──
  "Zwolnione terminy": "Freed slots",
  "Kogo jeszcze można zapytać telefonicznie": "Who else can be asked by phone",
  "Odwołane wizyty z najbliższych 14 dni, których termin jest nadal wolny — i pacjenci, którym warto go zaproponować, także ci bez zgody na oferty SMS. To podpowiedź dla rejestracji: nikt nie dostaje stąd wiadomości.":
    "Cancelled visits in the next 14 days whose slot is still free — and the patients worth offering it to, including those without the consent to SMS offers. A hint for the front desk: nobody is sent a message from here.",
  "Gdy pacjent odwołuje wizytę, zwolniony termin dostają w ofercie pacjenci, którzy mają późniejszą wizytę tego samego typu i zgodzili się na wcześniejszy termin. Wygrywa pierwsza osoba, która potwierdzi. Oferty wychodzą automatycznie — wyłącznie do pacjentów, którzy się na nie zgodzili.":
    "When a patient cancels, the freed slot is offered to patients who have a later visit of the same kind and agreed to an earlier slot. The first one to confirm gets it. Offers go out automatically — only to patients who agreed to them.",
  "Kolejka włączona": "Queue on",
  "Kolejka wyłączona": "Queue off",
  "Przeniesienie zatwierdza rejestracja": "The front desk approves every move",
  "Wizyty przenoszą się same": "Visits move by themselves",
  "Wizytę przenosi rejestracja w systemie rezerwacji":
    "The front desk moves the visit in the booking system",
  "Terminy na dziś: automat głosowy i rejestracja": "Same-day slots: voice machine and front desk",
  "Terminy na dziś: telefon z rejestracji": "Same-day slots: a call from the front desk",
  "Ustawienia kolejki": "Queue settings",
  "Żaden zwolniony termin nie czeka teraz na pacjenta.":
    "No freed slot is waiting for a patient now.",
  "Kolejka jest wyłączona — zwolnione terminy nie są nikomu oferowane. Włącza ją administrator w ustawieniach kolejki.":
    "The queue is off — freed slots are offered to nobody. An administrator turns it on in the queue settings.",
  "Ostatnie 7 dni": "Last 7 days",
  Termin: "Slot",
  Wynik: "Outcome",
  "Kto przyjął": "Taken by",
  Oferty: "Offers",
  "termin minął": "slot passed",
  "za {n} min": "in {n} min",
  "za {n} godz.": "in {n} h",
  "za {n} dni": "in {n} days",
  "Okno A — SMS w falach": "Window A — SMS in waves",
  "Okno B — telefon dziś": "Window B — a call today",
  "Okno C — za późno": "Window C — too late",
  "Automat zatrzymany": "Automation stopped",
  "W ofercie": "On offer",
  "Przyjęty — do przeniesienia": "Accepted — to be moved",
  "Zajęty poza kolejką": "Booked past the queue",
  "Zajęty ręcznie": "Taken by hand",
  Zapełniony: "Filled",
  Stracony: "Lost",
  Wygasł: "Ran out",
  "odwołany za późno": "cancelled too late",
  "pacjent przeszedł na wcześniejszy termin": "the patient moved to an earlier slot",
  "dodany przez rejestrację": "added by the front desk",
  "wizyta odwołana": "visit cancelled",
  "Automat głosowy": "Voice machine",
  "Telefon z rejestracji": "Call from the front desk",
  "Do zadzwonienia": "To call",
  "Dzwoni…": "Calling…",
  "Wysłana, ważna do {time}": "Sent, valid until {time}",
  Przyjęta: "Accepted",
  Odmowa: "Declined",
  "Bez odpowiedzi": "No answer",
  "Termin wziął ktoś inny": "Somebody else took the slot",
  "Nie odebrano": "Not answered",
  "65 lat lub więcej": "65 or older",
  "pierwsza wizyta": "first visit",
  "usługa priorytetowa lub droga": "priority or expensive service",
  "wcześniej rozłączył się z automatem": "hung up on the machine before",
  "poprosił o rozmowę z rejestracją": "asked to talk to the front desk",
  "placówka nie ma automatu głosowego": "the clinic has no voice machine",
  "Nie udało się wykonać czynności": "The action failed",
  "{name} przyjął(-ęła) ten termin. Zatwierdź przeniesienie wizyty z {own} — pacjent dostanie SMS z potwierdzeniem.":
    "{name} accepted this slot. Approve moving the visit from {own} — the patient gets a confirmation SMS.",
  "{name} przyjął(-ęła) ten termin. Przenieś wizytę z {own} w systemie rezerwacji, a potem potwierdź tutaj — pacjent dostanie SMS.":
    "{name} accepted this slot. Move the visit from {own} in the booking system, then confirm here — the patient gets an SMS.",
  "Wizyta przeniesiona": "Visit moved",
  "Wizyta przeniesiona, pacjent dostał potwierdzenie.":
    "Visit moved, the patient got a confirmation.",
  "Nie udało się przenieść": "Could not be moved",
  "Termin wrócił do oferty, pacjent został poinformowany.":
    "The slot is on offer again, the patient was told.",
  Zadzwoń: "Call",
  "Dlaczego rejestracja": "Why the front desk",
  "Jak się skończyło": "How it ended",
  "Ma wizytę {own} — byłaby wcześniej o {n} dni":
    "Has a visit on {own} — it would be {n} days sooner",
  "Zgodził się": "Agreed",
  Odmówił: "Declined",
  "Nie odebrał": "No answer",
  "Zapisane — pacjent dostanie SMS z potwierdzeniem.":
    "Saved — the patient gets a confirmation SMS.",
  "Zapisane.": "Saved.",
  "Kto dostał ofertę": "Who got the offer",
  Kanał: "Channel",
  Fala: "Wave",
  Stan: "State",
  "Ma wizytę {own}": "Has a visit on {own}",
  "Nikt nie dostał jeszcze oferty: nie ma teraz pacjenta ze zgodą i późniejszą wizytą tego typu albo trwa przerwa w wysyłce (godziny SMS i telefonów).":
    "Nobody has been offered this slot yet: there is no patient with the consent and a later visit of this kind right now, or sending is paused (SMS and call hours).",
  "Następni w kolejce:": "Next in line:",
  "wizyta {own}, wcześniej o {n} dni": "visit on {own}, {n} days sooner",
  "Wyślij ofertę teraz": "Send the offer now",
  "Oferta nie wyszła.": "The offer was not sent.",
  "Oferta SMS wysłana.": "SMS offer sent.",
  "Automat wznowiony.": "Automation resumed.",
  "Automat zatrzymany dla tego terminu.": "Automation stopped for this slot.",
  "Wznów automat": "Resume automation",
  "Zatrzymaj automat": "Stop automation",
  "Termin oznaczony jako zajęty ręcznie.": "The slot is marked as taken by hand.",
  "Termin zajęty ręcznie": "Slot taken by hand",
  "{channel}, wizyta wcześniej o {n} dni": "{channel}, visit {n} days sooner",

  // ── the report ──
  "Raport kolejki — ostatnie 30 dni": "Queue report — last 30 days",
  "w toku: {n}": "in progress: {n}",
  "Zapełnione przez kolejkę": "Filled by the queue",
  "okno A: {a}, okno B: {b}": "window A: {a}, window B: {b}",
  Stracone: "Lost",
  "za późno: {a}, bez kandydatów: {b}, nikt nie przyjął: {c}":
    "too late: {a}, no candidates: {b}, nobody accepted: {c}",
  "Wartość odzyskana / stracona": "Value recovered / lost",
  "Czas do zapełnienia (mediana)": "Time to fill (median)",
  "{n} min": "{n} min",
  "Przyspieszenie wizyty (mediana)": "Visit brought forward (median)",
  "{n} dni": "{n} days",
  "Fast Pass (Epic): ok. {a}–{b} dni": "Fast Pass (Epic): about {a}–{b} days",
  "Przyjęte oferty SMS": "SMS offers accepted",
  "Fast Pass (UCSF): {p} ofert przyjętych": "Fast Pass (UCSF): {p} of offers accepted",
  "Telefony rejestracji": "Front-desk calls",
  "przyjęte: {p}": "accepted: {p}",
  Zwolnione: "Freed",
  "Odzyskana wartość": "Value recovered",

  // ── the settings ──
  "Ustawienia kolejki zapisane.": "Queue settings saved.",
  "Po włączeniu pacjenci ze zgodą dostają SMS-y z ofertą zwolnionych terminów.":
    "Once on, patients with the consent get SMS offers of freed slots.",
  "Pytaj o zgodę SMS-em": "Ask for the consent by SMS",
  "Pacjent zapisany kanałem, który nie pyta o zgodę (portal, import), dostaje pytanie w SMS-ie z potwierdzeniem wizyty.":
    "A patient booked through a channel that does not ask (a portal, an import) gets the question in the SMS confirming the visit.",
  "Rejestracja zatwierdza przeniesienie": "The front desk approves the move",
  "Wyłączone: wizyta przenosi się sama po odpowiedzi TAK.":
    "Off: the visit moves by itself once the patient replies YES.",
  "Od razu informuj pozostałych, że termin zajęty":
    "Tell the others at once that the slot is taken",
  "Wyłączone: SMS „termin zajęty” dostaje tylko ten, kto odpisze po czasie.":
    "Off: only a patient who replies afterwards gets the “slot taken” SMS.",
  "Próg „za późno” (min przed wizytą)": "“Too late” threshold (min before the visit)",
  "Osób w jednej fali SMS": "Patients in one SMS wave",
  "Czas na odpowiedź, 2 dni i więcej (min)": "Time to answer, 2 days or more (min)",
  "Czas na odpowiedź, 24–48 h (min)": "Time to answer, 24–48 h (min)",
  "Czas na odpowiedź, termin jutro (min)": "Time to answer, a slot tomorrow (min)",
  "Ofert bez reakcji do wygaśnięcia zgody": "Unanswered offers until the consent ends",
  "SMS-y w godzinach": "SMS hours",
  "Telefony w godzinach rejestracji": "Calls in the front desk's hours",
  "Kogo dopasować do zwolnionego terminu": "Who to match to a freed slot",
  "Ten sam lekarz": "Same doctor",
  "Ta sama usługa": "Same service",
  "Ten sam lekarz i usługa": "Same doctor and service",
  "Do kogo dzwoni rejestracja zamiast automatu (termin na dziś)":
    "Who the front desk calls instead of the machine (same-day slot)",
  "Pierwsza wizyta": "First visit",
  "Zapisz ustawienia": "Save settings",

  // ── the patient's card ──
  "Wcześniejszy termin": "Earlier slot",
  "Zgoda dotyczy konkretnej wizyty i obsługi tej wizyty, nie marketingu. Wygasa, gdy wizyta się odbędzie albo pacjent przyjmie wcześniejszy termin.":
    "The consent is for one visit and about handling that visit, not marketing. It ends when the visit takes place or the patient accepts an earlier slot.",
  "Zapytany SMS-em, czeka": "Asked by SMS, waiting",
  "Poinformować, jeśli zwolni się wcześniejszy termin": "Tell me if an earlier slot opens",
  "Pytanie do pacjenta: „Czy poinformować Panią/Pana, jeśli zwolni się wcześniejszy termin?”":
    "Ask the patient: “Shall we let you know if an earlier slot opens?”",
  "Można zadzwonić także w dniu wizyty": "A call on the day of the visit is fine too",
  "Pytanie do pacjenta: „Czy możemy zadzwonić także w dniu wizyty?”":
    "Ask the patient: “May we also call you on the day of the visit?”",
  "Źródło: {source}": "Source: {source}",
  "oferty bez reakcji: {n}": "offers without a reaction: {n}",
  "z formularza rezerwacji": "from the booking form",
  "zapisane przez rejestrację (telefon)": "recorded by the front desk (phone)",
  "odpowiedź SMS-em": "answered by SMS",
  "zmienione przez rejestrację": "changed by the front desk",
  "pacjenta jeszcze nie zapytano": "the patient has not been asked yet",
  "Nie udało się zapisać zgody": "The consent could not be saved",
};
