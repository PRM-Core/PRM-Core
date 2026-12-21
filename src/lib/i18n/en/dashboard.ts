/** The dashboard (2.38.0), visit confirmation, doctors' substitutes and the emergency number setting. */
export const dashboard: Record<string, string> = {
  // ── dashboard ──
  "Potwierdzenia wizyt, kolejka terminów, pytania do lekarzy i praca agenta.":
    "Visit confirmations, the slot queue, questions for doctors and the agent's work.",
  "liczby z ostatnich {n} dni, chyba że napisano inaczej":
    "figures from the last {n} days unless stated otherwise",
  "Nie udało się wczytać pulpitu. Spróbuj odświeżyć stronę.":
    "The dashboard could not be loaded. Try refreshing the page.",
  "Kampanie, wysyłki i aktywność kontaktów:": "Campaigns, sends and contact activity:",
  "Raporty → Marketing": "Reports → Marketing",
  "sygnały i listy agenta:": "the agent's signals and lists:",
  Pacjenci: "Patients",
  "{u} z wizytą w kalendarzu · +{n} nowych": "{u} with a visit booked · +{n} new",
  "Potwierdzenia wizyt": "Visit confirmations",
  "Agent jeszcze nie pytał — pierwsze prośby 72 h przed wizytą.":
    "The agent has not asked yet — the first requests go 72 h before a visit.",
  "Włącz w Sprawy → Ustawienia → Potwierdzanie wizyt.":
    "Turn it on in Cases → Settings → Visit confirmation.",
  "{c} z {a} potwierdziło · {r} odpowiedziało": "{c} of {a} confirmed · {r} replied",
  "W kolejce teraz": "In the queue now",
  "{s} wolnych terminów · {o} ofert czeka na odpowiedź":
    "{s} free slots · {o} offers awaiting a reply",
  "Kolejka terminów wyłączona.": "The slot queue is off.",
  "Pytania do lekarzy": "Questions for doctors",
  "otwarte · {n} w ostatnich {d} dniach": "open · {n} in the last {d} days",
  "Agent odpowiedział sam": "Answered by the agent alone",
  "Brak wiadomości pacjentów w sprawach.": "No patient messages in cases.",
  "{p} z {n} wiadomości pacjentów, bez udziału człowieka":
    "{p} of {n} patient messages, with no person involved",
  "Dziś i jutro": "Today and tomorrow",
  Dziś: "Today",
  Jutro: "Tomorrow",
  wizyta: "visit",
  wizyt: "visits",
  "Potwierdzone: {p}": "Confirmed: {p}",
  potwierdzone: "confirmed",
  "czeka na odpowiedź": "awaiting a reply",
  "do działania": "to act on",
  "Brak odpowiedzi nie odwołuje wizyty — wizyta niepotwierdzona zostaje w grafiku. „Do działania”: prośba o zmianę lub odwołanie, spóźnienie albo SMS, który nie doszedł.":
    "No reply does not cancel a visit — an unconfirmed visit stays in the schedule. “To act on”: a request to change or cancel, a late notice, or an SMS that was not delivered.",
  "{n} min po terminie": "{n} min overdue",
  "{n} h po terminie": "{n} h overdue",
  "{d} po terminie": "{d} overdue",
  agent: "agent",
  "Wymaga działania": "Needs action",
  "Nic nie jest po terminie.": "Nothing is overdue.",
  "Odpowiedzi na potwierdzenie czekające na rejestrację: {n}":
    "Confirmation replies waiting for the front desk: {n}",
  "i {n} więcej po terminie": "and {n} more overdue",
  "bez odpowiedzi (wizyta zostaje)": "no reply (the visit stays)",
  "prośba o zmianę": "asked to change",
  "prośba o odwołanie": "asked to cancel",
  "spóźni się": "running late",
  "SMS nie doszedł — zadzwoń": "SMS not delivered — call",
  "Jak agent potwierdza wizyty": "How the agent confirms visits",
  "Agent jeszcze o nic nie pytał.": "The agent has not asked anything yet.",
  "Potwierdzanie jest wyłączone. Agent wysyła SMS 72 h przed wizytą (odpowiedź 1/2/3) i ponawia 24 h przed.":
    "Confirmation is off. The agent sends an SMS 72 h before a visit (reply 1/2/3) and repeats it 24 h before.",
  "Odpowiedzi pacjentów": "Patients' replies",
  "skuteczność: potwierdzone z doręczonych": "effectiveness: confirmed of delivered",
  "{n} h": "{n} h",
  "mediana czasu odpowiedzi": "median time to reply",
  "Kolejka terminów": "Slot queue",
  "Kolejka jest wyłączona. Zwolniony termin trafia do pacjentów, którzy zgodzili się na wcześniejszą wizytę.":
    "The queue is off. A freed slot goes to patients who agreed to an earlier visit.",
  "pacjentów czeka": "patients waiting",
  "wolne terminy": "free slots",
  "oferty w toku": "offers out",
  "zwolnione terminy": "slots freed",
  "zajęte przez kolejkę": "filled by the queue",
  "zajęte inaczej": "filled otherwise",
  przepadły: "lost",
  "skuteczność kolejki": "queue effectiveness",
  "dni zyskane przez pacjentów": "days gained by patients",
  "medyczne — do lekarza": "medical — for a doctor",
  organizacyjne: "organisational",
  "Pytania pacjentów": "Patients' questions",
  "Do których lekarzy": "To which doctors",
  "Brak pytań medycznych.": "No medical questions.",
  "{n} · {o} otwarte": "{n} · {o} open",
  // ── no-show risk: reasons, not a bare percentage ──
  "ryzyko wysokie": "high risk",
  "ryzyko podwyższone": "raised risk",
  "ryzyko typowe": "usual risk",
  "Dlaczego zadzwonić:": "Why call:",

  // ── visit confirmation ──
  "Przypominamy o wizycie: {visit}. Odpisz 1, aby potwierdzić, 2, aby zmienić termin, lub 3, aby odwołać. Możesz też napisać własnymi słowami.":
    "A reminder of your visit: {visit}. Reply 1 to confirm, 2 to change the time or 3 to cancel. You can also write in your own words.",
  "Jutro wizyta: {visit}. Prosimy o odpowiedź: 1 — potwierdzam, 2 — zmiana terminu, 3 — odwołuję.":
    "Your visit is tomorrow: {visit}. Please reply: 1 — confirm, 2 — change the time, 3 — cancel.",
  "Dziękujemy, wizyta potwierdzona: {visit}.": "Thank you, your visit is confirmed: {visit}.",
  "Dziękujemy. Rejestracja zaproponuje nowy termin. Do tego czasu wizyta {visit} pozostaje aktualna.":
    "Thank you. The front desk will offer a new time. Until then your visit {visit} still stands.",
  "Przyjęliśmy prośbę o odwołanie wizyty {visit}. Rejestracja potwierdzi odwołanie SMS-em.":
    "We have your request to cancel the visit {visit}. The front desk will confirm the cancellation by SMS.",
  "Dziękujemy za informację — przekazaliśmy ją rejestracji, która zdecyduje, czy zdążymy przyjąć.":
    "Thank you for letting us know — we have passed it to the front desk, who will decide whether we can still see you.",
  "Potwierdzamy odwołanie wizyty {visit}. Jeśli chcesz umówić nowy termin, odpisz na tę wiadomość.":
    "Your visit {visit} is cancelled. To book a new time, reply to this message.",
  "Prośba o zmianę terminu": "Request to change the time",
  "Prośba o odwołanie wizyty": "Request to cancel the visit",
  "Pacjent się spóźni": "The patient will be late",
  "Potwierdzenie wizyty: nie udało się wysłać SMS-a: {err}":
    "Visit confirmation: the SMS could not be sent: {err}",
  "Potwierdzenie wizyty: odpowiedź pacjenta — {status}.":
    "Visit confirmation: the patient's reply — {status}.",
  "Odpowiedź na potwierdzenie wizyty ({visit}). Pacjent dostał potwierdzenie przyjęcia prośby; wizyta pozostaje w grafiku, dopóki rejestracja jej nie zmieni.":
    "A reply to the visit confirmation ({visit}). The patient has been told the request was received; the visit stays in the schedule until the front desk changes it.",
  "nie pytano": "not asked",
  potwierdzona: "confirmed",
  "SMS nie doszedł": "SMS not delivered",
  "[PRM Engine] potwierdzanie wizyt nie powiodło się": "[PRM Engine] visit confirmation failed",
  "Potwierdzanie wizyt": "Visit confirmation",
  "Agent prosi o potwierdzenie wizyty": "The agent asks patients to confirm visits",
  "SMS: „Odpisz 1, aby potwierdzić, 2, aby zmienić termin, lub 3, aby odwołać”. Brak odpowiedzi nie odwołuje wizyty. Prośba o zmianę lub odwołanie trafia do rejestracji jako sprawa — wizyta zostaje w grafiku, dopóki rejestracja jej nie zmieni.":
    "SMS: “Reply 1 to confirm, 2 to change the time or 3 to cancel”. No reply does not cancel the visit. A request to change or cancel goes to the front desk as a case — the visit stays in the schedule until the desk changes it.",
  "Pierwsza prośba (h przed wizytą)": "First request (h before the visit)",
  "Ponowienie (h przed wizytą, 0 = bez)": "Repeat (h before the visit, 0 = none)",
  "Nie pytaj, gdy umówiono w ciągu (h)": "Don't ask if booked within (h)",
  "Wysyłka od": "Send from",
  "Wysyłka do": "Send until",
  "Ustawienia potwierdzeń zapisane.": "Confirmation settings saved.",
  "Ustawienia potwierdzeń zmienia administrator.":
    "Confirmation settings are changed by an administrator.",
  "Odwołaj wizytę w grafiku": "Cancel the visit in the schedule",
  "Wizyta odwołana, pacjent dostał potwierdzenie.": "Visit cancelled; the patient has been told.",
  "Sprawa nie dotyczy wizyty.": "This case is not about a visit.",
  "Nie znaleziono wizyty.": "Visit not found.",
  "Grafik prowadzi system rezerwacji — odwołaj wizytę tam; PRM Core zobaczy to przy synchronizacji.":
    "The schedule is kept by the booking system — cancel the visit there; PRM Core will see it at the next sync.",

  // ── doctors' substitutes and the emergency number ──
  Zastępca: "Substitute",
  "Bez zastępcy": "No substitute",
  "Zastępca: {name}": "Substitute: {name}",
  "Lekarz {doctor} niedostępny — pytanie idzie do zastępcy: {substitute}.":
    "{doctor} is unavailable — the question goes to the substitute: {substitute}.",
  "Lekarz ({doctor}) nie odpowiedział w terminie — pytanie idzie do zastępcy: {substitute}.":
    "The doctor ({doctor}) did not answer in time — the question goes to the substitute: {substitute}.",
  "Numer alarmowy w odpowiedzi na alarm": "Emergency number in the alarm reply",
  "domyślnie: 112 (PL) / 911 (USA)": "default: 112 (PL) / 911 (US)",
};
