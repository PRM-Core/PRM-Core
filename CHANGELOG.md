# Changelog

Format oparty na [Keep a Changelog](https://keepachangelog.com/pl/1.1.0/),
wersjonowanie wg [SemVer](https://semver.org/lang/pl/).

**Zasada nadrzędna dla każdego wydania:** aktualizacja nigdy nie kasuje
kontaktów, ich historii ani automatyzacji. Migracje są wyłącznie dodające, a te,
które usuwają kolumnę, najpierw przenoszą z niej dane. Wydanie, które
wymagałoby wyczyszczenia bazy, dostaje numer główny i osobną instrukcję.

## [2.38.1] — Wykres aktywności i ostatnie zdarzenia z powrotem na pulpicie

- **Pulpit:** pod kartami potwierdzeń, kolejki i pytań wraca wykres
  „Aktywność pacjentów” (zakres, filtr kontaktów, tydzień do tygodnia) oraz
  „Ostatnie zdarzenia” z linkiem do dziennika silnika. Wykres jest też
  nadal w Raporty → Marketing.
- **Menu:** „Sprawy” są zawsze widoczne, także gdy moduł jest wyłączony —
  na tej stronie włącza się sprawy i potwierdzanie wizyt, a pulpit tam
  odsyła. Wcześniej pozycja pojawiała się dopiero po włączeniu, więc
  w nowej instalacji nie dało się do niej dojść z menu.

## [2.38.0] — Nowy pulpit, potwierdzanie wizyt i zastępca lekarza

- **Nowy pulpit** odpowiada na pięć pytań kierownika placówki, liczonych
  z bazy (ostatnie 30 dni): jak agent potwierdza wizyty i z jaką
  skutecznością; ile osób jest teraz w kolejce terminów, ile wolnych
  terminów i ofert w toku, co kolejka zajęła i ile dni zyskali pacjenci;
  ile jest pytań pacjentów do lekarzy, do których lekarzy i jakiego rodzaju;
  ile wiadomości agent obsłużył sam, bez udziału człowieka; ilu jest
  pacjentów. Do tego, zgodnie z audytem, „Dziś i jutro” (wizyty,
  potwierdzone, czekające, do działania) i „Wymaga działania” (sprawy po
  terminie z właścicielem, odpowiedzi na potwierdzenie dla rejestracji).
  Kampanie, wysyłki i aktywność kontaktów przeszły do Raporty → Marketing,
  sygnały nocne agenta — na stronę PRM_Agent.
- **Menu:** Engage zaraz pod pulpitem, potem Workspace. Grupa Care znika
  z menu — plany leczenia są dostępne z karty pacjenta, gdzie się ich używa.
- **Potwierdzanie wizyt (domyślnie wyłączone, Sprawy → Ustawienia):** SMS
  72 h przed wizytą „Odpisz 1, aby potwierdzić, 2, aby zmienić termin, lub
  3, aby odwołać”, jedno ponowienie 24 h przed. Odpowiedzi także własnymi
  słowami („Tak, będę”, „później?”, „Odwołuję”, „Spóźnię się”).
  **Brak odpowiedzi nie odwołuje wizyty**, a SMS, który nie doszedł, jest
  oznaczony osobno („zadzwoń”), nie jako brak odpowiedzi. Prośba o zmianę,
  odwołanie lub spóźnienie trafia do rejestracji jako sprawa; wizyta
  zostaje w grafiku, dopóki rejestracja jej nie zmieni. Gdy grafik prowadzi
  PRM Core, rejestracja odwołuje wizytę jednym przyciskiem w sprawie,
  pacjent dostaje potwierdzenie, a zwolniony termin przejmuje kolejka.
- **Zastępca lekarza:** w kontaktach lekarzy można wskazać zastępcę. Gdy
  lekarz odpowie „2” albo nie odpowie po przypomnieniu, pytanie idzie do
  zastępcy, a dopiero potem do rejestracji.
- **Numer alarmowy według rynku:** odpowiedź na alarm podaje 112
  w instalacji polskiej i 911 w angielskiej (USA); placówka może wpisać
  własny numer (np. 999) w ustawieniach spraw. Wcześniej w obu wersjach
  było 112.
- **Ryzyko nieobecności bez gołego procentu:** lista wizyt zagrożonych
  pokazuje poziom (wysokie / podwyższone / typowe) i powody telefonu;
  procent zostaje w podpowiedzi.
- **Demo:** potwierdzanie włączone, 30 dni historii odpowiedzi, kilka próśb
  czekających na rejestrację, a symulowani pacjenci odpowiadają na nowe
  prośby (część milczy).
- Migracja 0094 jest wyłącznie dodająca (kolumny stanu potwierdzenia
  wizyty i zastępcy lekarza).

## [2.37.0] — Sprawy: każda wiadomość pacjenta ma właściciela, a pytanie medyczne trafia do lekarza

- **Nowa funkcja (domyślnie wyłączona, włącza administrator):** każdy SMS
  i e-mail pacjenta to **sprawa** z numerem (#1001…), kategorią, stanem
  i osobą odpowiedzialną — agent, rejestracja albo konkretny lekarz.
  Krótkie „dziękuję” albo dopowiedzenie łączy się z otwartą sprawą, nowy
  temat zakłada drugą.
- **Agent jest deterministyczny i nie udziela porad.** Kategorie: alarm
  (od razu SMS z 112 i sprawa na górze listy rejestracji), z zaleceń
  lekarza (cytat zaleceń wpisanych na karcie pacjenta — szkic do
  zatwierdzenia), medyczna (do lekarza), organizacyjna (sam odpowiada
  z bazy wiedzy na tematy wybrane w ustawieniach; resztę szkicuje dla
  rejestracji). Brak odpowiedzi w bazie wiedzy zapisuje lukę.
- **Lekarz SMS-em albo e-mailem, bez ujawniania kontaktów:** najpierw
  nagłówek (numer sprawy, tytuł, imię i inicjał pacjenta, data wizyty),
  lekarz odpisuje 1 = odpisuję, 2 = nie mój pacjent, 3 = do rejestracji;
  po „1” dostaje pytanie ze szkicem i odpowiada „OK” albo własnymi słowami.
  Wybór lekarza z pewnością (wskazany w treści, ostatnia, najbliższa,
  poprzednia wizyta); przy kilku otwartych sprawach lekarz zaczyna od
  numeru („1004 OK”). Przypomnienie po terminie, potem sprawa wraca do
  rejestracji, a pacjent dostaje „sprawa w toku, odpowiemy do …”.
- **Kontrole przed każdą wysyłką, w kodzie:** do pacjenta nie wyjdzie numer
  ani adres żadnego lekarza, do lekarza — numer ani adres pacjenta (także
  wpisany przez pacjenta w treść). Odpowiedź lekarza, która wymienia lek
  spoza sprawy albo imię innego pacjenta, czeka na „TAK” lekarza.
  Domyślnie odpowiedź medyczna nie idzie SMS-em: pacjent dostaje
  informację, a rejestracja przekazuje ją bezpiecznym kanałem.
- **Nieznany numer** dostaje prośbę o imię, nazwisko i datę urodzenia (bez
  treści medycznych), a rejestracja przypisuje sprawę do pacjenta. Numer
  wspólny dla kilku pacjentów — pytanie „kogo dotyczy wiadomość?”.
- **Ekran „Sprawy”** z licznikiem w menu: lista odświeżana co 10 s z
  filtrami, dźwięk przy nowej sprawie do rejestracji, wątek z autorami
  wiadomości, zatwierdź / popraw / przekaż lekarzowi / przejmij rozmowę /
  zamknij, ustawienia i kontakty lekarzy. Na karcie pacjenta (Wiadomości):
  jego sprawy i edytor zaleceń lekarza.
- **Dziennik audytu:** nowa sprawa, zmiana stanu, zatwierdzenie i poprawka
  szkicu (kto), przekazanie, przejęcie, wysyłka, ujawnienie danych
  lekarzowi, zatrzymanie wiadomości z kontaktami, eskalacja, przypisanie,
  zamknięcie.
- **Webhooki SMS i e-mail** najpierw pytają sprawy: odpowiedź lekarza
  (po numerze albo adresie `sprawa+<token>@` w odpowiedzi na e-mail),
  wspólny numer i nieznany nadawca są obsługiwane tam. Przy wyłączonych
  sprawach webhooki działają jak dotąd.
- **Demo:** sprawy włączone, lekarze pod syntetycznymi numerami, zalecenia
  na kartach, kilka dni historii i symulowani lekarze, którzy odpisują.
  Automatyzacja „Wiadomość od pacjenta — Agent AI odpowiada albo
  przekazuje” (2.35.0) jest w demo wstrzymana — przy włączonych sprawach
  i tak by nie startowała.
- **Migracja `0093_cases`** — wyłącznie dodająca: tabele `cases`,
  `case_messages`, `doctor_contacts`, `relay_bindings`,
  `patient_recommendations`.
- Nie zbudowano: raportów doręczeń, godzin pracy lekarzy w terminach
  (liczone w minutach bezwzględnych), osobnego numeru przekaźnika na
  sprawę i wysyłki zaszyfrowanych e-maili.
- Opis: `docs/AGENT.md`, rozdz. 18; demo: `docs/DEMO.md`.

## [2.36.0] — Kolejka wcześniejszych terminów: zwolniony termin dostaje pacjent ze zgodą

- **Nowa funkcja (domyślnie wyłączona, włącza administrator):** gdy wizyta
  zostaje odwołana, system sam proponuje zwolniony termin pacjentom, którzy
  mają już późniejszą wizytę tego samego typu i zgodzili się na wcześniejszy
  termin — i przenosi wizytę pierwszej osoby, która odpisze TAK. Nie ma
  osobnej listy oczekujących: zgoda jest przy wizycie.
- **Zgoda per wizyta**, dwustopniowa: „poinformuj o wcześniejszym terminie”
  i „można zadzwonić także w dniu wizyty”. Trzy źródła: webhook rezerwacji
  (`zgoda_wczesniejszy_termin`, `zgoda_telefon_w_dniu_wizyty` —
  `docs/WEBHOOK-BOOKING.md`), rejestracja na karcie pacjenta (z gotowymi
  pytaniami do odczytania) i — opcjonalnie — pytanie SMS-em, gdy kanał
  rezerwacji o zgodę nie pytał. Zgodę kończy wizyta, przeniesienie, odpowiedź
  „STOP OFERTY” albo 10 ofert bez reakcji.
- **Trzy okna** liczone od początku zwolnionego terminu: A (jutro i dalej) —
  SMS w falach po 5 osób z czasem na odpowiedź 120/45/30 min; B (dziś, co
  najmniej 3 h) — telefon, tylko do osób ze zgodą na dzień wizyty; C (mniej
  niż 3 h) — nikogo nie niepokoimy, termin zapisany jako stracony. Progi,
  wielkość fali, godziny SMS-ów i telefonów są w ustawieniach.
- **Pierwszy wygrywa**: przyjęcie jest jedną warunkową operacją, więc dwie
  odpowiedzi w tej samej sekundzie nie dadzą dwóch rezerwacji. Spóźniony
  dostaje „termin został już zajęty, Twoja wizyta bez zmian”. Termin, który
  zwolnił zwycięzca, sam wchodzi do kolejki (łańcuch).
- **Zapis do grafiku:** bez podłączonego systemu rezerwacji wizyta przenosi
  się sama (albo po zatwierdzeniu przez rejestrację — ustawienie). Z systemem
  rezerwacji PRM Core do niego nie pisze: termin czeka jako „przyjęty — do
  przeniesienia”, a rejestracja przenosi wizytę u siebie i potwierdza
  jednym kliknięciem.
- **Ekran „Zwolnione terminy”** (PRM_Agent): każdy zwolniony termin z oknem
  i czasem, kto dostał ofertę i co odpowiedział, kto następny; zatrzymanie
  automatu dla terminu, „zajęty ręcznie”, wysłanie oferty wskazanej osobie,
  zadania telefoniczne z wynikiem rozmowy. Dotychczasowa lista podpowiedzi
  do telefonu (2.33.0) zostaje pod spodem.
- **Raport:** terminy zwolnione, zapełnione przez kolejkę (ogółem i per okno),
  stracone z podziałem na przyczyny, wartość odzyskana i stracona, mediana
  czasu do zapełnienia i przyspieszenia wizyty, skuteczność SMS-ów i telefonów,
  per lekarz i usługa — obok dwie opublikowane liczby Fast Pass jako punkt
  odniesienia.
- **Czego nie ma, a jest na to miejsce:** produkt nie zawiera automatu
  głosowego (jest styk `VoiceCaller`; bez niego okno B to zadania dla
  rejestracji) ani połączenia z FHIR — `src/lib/slots/fhir/` to samo
  mapowanie operacji na zasoby FHIR R4, niepodłączone i **bez deklaracji
  zgodności** z jakimkolwiek profilem.
- Demo: kolejka włączona, zgody na wizytach, trzy tygodnie historii do
  raportu, a symulowani pacjenci odpowiadają na oferty.
- Migracja `0092_slot_queue` — wyłącznie dodająca (dwie tabele, kolumny zgód
  przy wizycie). Opis: `docs/AGENT.md`, rozdz. 17.

## [2.35.0] — Demo: agent sam odpowiada na wiadomość pacjenta

- Nowa automatyzacja w demo: **„Wiadomość od pacjenta — Agent AI odpowiada
  albo przekazuje”**. Gdy pacjent napisze SMS-em albo e-mailem, węzeł Agenta
  AI odpowiada na to, na co odpowiada baza wiedzy (godziny, płatności,
  przygotowanie do badania, potwierdzenie, spóźnienie), a resztę przekazuje:
  terminy i skargi rejestracji, sprawy medyczne lekarzowi. Odpowiedź widać
  w Skrzynce i w „Wysłane w demo”.
- To istniejące możliwości produktu (wyzwalacz „Wiadomość od pacjenta”
  i węzeł Agenta AI z prawem pisania wiadomości), teraz pokazane w demo
  i opisane w `docs/AGENT.md`, rozdz. 16. Każda wiadomość agenta przechodzi
  te same blokady co dotąd: fakt spoza bazy wiedzy, treść wyglądająca na
  poradę medyczną albo brak zgody zatrzymują wysyłkę.
- Automatyzacja ma własny limit 40 uruchomień modelu dziennie; bez modelu
  wszystko trafia do rejestracji.

## [2.34.0] — Sprawa lekarska trafia do konkretnego specjalisty

- Gdy triaż (reguły, model albo poprawka człowieka) uznaje wiadomość
  pacjenta za sprawę dla lekarza, agent wskazuje **którego**
  (`docs/AGENT.md`, rozdz. 15): lekarza wymienionego w wiadomości,
  lekarza z ostatniej wizyty z ostatnich 90 dni, z najbliższej wizyty albo
  z ostatniej wizyty w ogóle. Wybór opiera się na wizytach pacjenta, nie na
  treści medycznej wiadomości.
- W Skrzynce rozmowa ma plakietkę z nazwiskiem specjalisty i zdanie
  uzasadnienia, a listę można zawęzić do jednego specjalisty.
- Jeśli konto w systemie ma to samo imię i nazwisko co lekarz, a rozmowy
  nikt jeszcze nie podjął, zostaje do niego przypisana. Rozmowy, którą ktoś
  już prowadzi, agent nie zabiera.
- Migracja 0091: trzy kolumny w `inbox_threads`.

## [2.33.0] — Kolejka pacjentów: komu zaproponować zwolniony termin

- **Nowa zakładka „Wolne terminy” w PRM_Agent** (`docs/AGENT.md`, rozdz. 14):
  odwołane wizyty z najbliższych 14 dni, których termin jest nadal wolny,
  a przy każdej do pięciu pacjentów, którym warto ten termin zaproponować —
  z jednym zdaniem uzasadnienia i numerem telefonu.
- Kolejność: lista rezerwowa (tag `lista-rezerwowa` albo `waitlist`),
  późniejsza wizyta u tego samego lekarza, późniejsza wizyta w tej samej
  specjalizacji, pacjenci bez umówionej kolejnej wizyty. W obrębie grupy
  pierwszy jest ten, kto zyskuje najwięcej dni, potem ten, kto zwykle
  przychodzi do tej placówki.
- Poza listą: osoby bez numeru telefonu, z inną wizytą w ciągu trzech godzin
  od terminu i ta, która właśnie ten termin odwołała.
- To podpowiedź dla rejestracji — agent niczego nie wysyła i nie zmienia
  w systemie rezerwacji. Lista liczy się przy każdym otwarciu, więc
  odwołanie widać od razu, a termin znika z niej, gdy minie albo zostanie
  ponownie zajęty.
- Demo: trzy odwołane wizyty i kilku pacjentów na liście rezerwowej od
  pierwszej minuty.

## [2.32.1] — Polityka listy telefonów: czy jest numer, opis listy

- Polityka listy telefonów dostaje informację, czy kontakt w ogóle ma numer
  telefonu (sam numer do niej nie trafia) — żeby nie wpisywać na listę
  telefonów kogoś, do kogo nie da się zadzwonić.
- Opis nad listą przy aktywnej polityce mówi, że to wizyty, przy których
  telefon się opłaca, a nie „ryzyko od 30%”.

## [2.32.0] — Miejsce na politykę listy telefonów

- **Polityka listy telefonów** (`docs/AGENT.md`, rozdz. 13): instalacja może
  zastąpić regułę „ryzyko nieobecności od 30%” własnym modułem, który dla
  każdej nadchodzącej wizyty decyduje, czy rejestracja ma zadzwonić, ile ten
  telefon jest wart i dlaczego. Produkt sam żadnej polityki nie zawiera — bez
  niej wszystko działa jak dotąd.
- Decyzje polityki są zapisywane raz na wizytę (`agent_assignments`,
  migracja 0090) i nie zmieniają się przy kolejnych przeliczeniach; po
  wizycie dopisywany jest jej wynik (odbyta, nieobecność, odwołana), a cała
  historia wraca do polityki przy następnym przebiegu.
- Polityka widzi wizytę, nie osobę: bez nazwiska, telefonu i e-maila.
- Lista „Wizyty zagrożone nieobecnością” przy aktywnej polityce jest
  ułożona od najbardziej wartościowego telefonu, ma kolumnę „Wartość
  telefonu” (także w CSV) i kartę z raportem polityki.

## [2.31.1] — Sprawdzenie klucza AI w demo

- `bun scripts/sprawdz-klucz-ai.ts` w trybie `PRM_AI_MODE=demo-claude`
  szukał zmiennej `GEMINI_API_KEY` i zawsze odpowiadał „BRAK”. Nazwę zmiennej
  bierze teraz z tej samej mapy co ekran Ustawienia → AI
  (`ANTHROPIC_API_KEY` w demo).

## [2.31.0] — Demo: e-mail „New Lead - Demo PRM” do operatora

- **Powiadomienie o każdym zgłoszeniu z formularza wejściowego demo**:
  e-mail z tytułem „New Lead - Demo PRM” — imię, nazwisko, e-mail, telefon,
  stanowisko, placówka, kraj, zgoda marketingowa, język, godzina, czy to
  powracający odwiedzający, i link do listy leadów. Adres zwrotny to adres
  odwiedzającego, więc odpowiedź na powiadomienie trafia od razu do leada.
- Jedyna wiadomość, którą demo naprawdę wysyła — i tylko na adres operatora
  z `PRM_DEMO_LEAD_NOTIFY_TO`, nigdy na adres wpisany przez odwiedzającego.
  Idzie przez SMTP skrzynki operatora (`PRM_DEMO_SMTP_*`; 465 = TLS,
  587 = STARTTLS), z pominięciem podglądu „Wysłane w demo”; wszystko inne
  w demo dalej niczego nie wysyła. Bez ustawień nie ma powiadomień.
- Wysyłka nie opóźnia wejścia do demo; błąd trafia do dziennika silnika bez
  danych odwiedzającego. Próba ustawień:
  `bun scripts/demo-powiadomienie-test.ts`.
- Własny, minimalny klient SMTP (bez nowych zależności), ze sprawdzaniem
  certyfikatu i ochroną przed doklejaniem nagłówków.

## [2.30.2] — Demo w języku instalacji

- **Dane demo są w języku instalacji** (`PRM_LOCALE`): nazwy i treść
  szablonów, automatyzacje (z etykietami gałęzi, wariantów i ścieżek Agenta
  AI), segmenty, tagi, usługi i specjalizacje, filie, nazwa przychodni
  i nadawcy, baza wiedzy, kampanie oraz wiadomości pacjentów. Dotąd demo
  z angielskim interfejsem pokazywało polską przychodnię. Instalacja
  z `PRM_LOCALE=pl` dostaje dane po polsku jak wcześniej. Imiona i nazwiska
  pacjentów zostają polskie — pochodzą z listy jawnie zmyślonych nazwisk.
- Zmiana języka widać w danych po najbliższym nocnym resecie demo.
- Statusy wizyt z systemu rezerwacji („Umówiona”, „Oczekuje”, „Rozpoczęta”,
  „Inny status”) mają angielskie odpowiedniki — w instalacji angielskiej tytuł
  wizyty kończył się polskim „— Umówiona”.
- Nowy test: reset demo po angielsku w osobnym procesie, bez polskich tekstów
  w tym, co widzi odwiedzający, i z ludźmi w każdym segmencie.

## [2.30.1] — Publiczne demo: wyraźne wejście do logowania

- **„Masz już konto? Zaloguj się”** na formularzu wejściowym demo, od razu
  pod nagłówkiem — wcześniej był tylko mały odnośnik pod całym formularzem.
  Ekran logowania w demo ma odnośnik z powrotem: „Nie masz konta? Wejdź do
  demo bez hasła”.
- Odnośnik do logowania ma czysty adres `/login?admin=true`; `/login?admin`
  z dokumentacji działa dalej.
- Język domyślny instalacji to nadal `PRM_LOCALE` (bez ustawienia —
  angielski); demo publiczne może go ustawić jak każda instalacja.

## [2.30.0] — Publiczne demo: formularz wejściowy, konto gościa i żywa symulacja

Wersja demonstracyjna z 2.27.0 była gotowa do pokazania, ale nie do
wystawienia publicznie: wejście wymagało konta, a dane pokazywały kilka
automatyzacji i trzy segmenty. Teraz demo może stać pod własnym adresem.
Odwiedzający zostawia dane i wchodzi od razu, a w kilka minut widzi to, co
w PRM Core najmocniejsze.

- **Formularz zamiast logowania** (tylko przy `PRM_DEMO=1`): imię, nazwisko,
  e-mail, telefon z wyszukiwaną listą kierunkowych (domyślnie +48),
  stanowisko, placówka, kraj; obowiązkowa zgoda na przetwarzanie danych
  i osobna, niezaznaczona zgoda marketingowa. Administrator danych i adres
  polityki prywatności pochodzą z `.env` (`PRM_DEMO_CONTROLLER`,
  `PRM_DEMO_PRIVACY_URL`) — w repozytorium nie ma żadnej firmy. Walidacja na
  serwerze (zod), ukryte pole-pułapka na boty, limit ośmiu zgłoszeń z jednego
  adresu na kwadrans (ten sam ogranicznik co przy logowaniu), bez CAPTCHA.
  Logowanie administratora zostaje pod `/login?admin`.
- **Leady z demo w trwałej tabeli** `demo_leads` (migracja 0089, wyłącznie
  dodająca): jeden wiersz na adres e-mail, z treścią obu zgód w brzmieniu,
  które widział odwiedzający, i licznikiem wizyt. **Nocny reset jej nie
  czyści** — jest na liście tabel zachowywanych, reset odmawia pracy, gdyby
  kiedyś z niej wypadła, i sprawdza po czyszczeniu, że żaden lead nie zniknął.
  Administrator widzi listę „Leady z demo” (odnośnik w pasku demo) z eksportem
  CSV; każdy eksport trafia do dziennika zdarzeń administracyjnych.
- **Konto gościa (rola `demo`)** zakładane przy wejściu i logowane bez hasła,
  z wymyślonym imieniem i adresem w domenie `demo.invalid` — nigdy z danymi
  odwiedzającego, bo demo jest wspólne i nazwę konta widzą inni. Wygasa po
  `PRM_DEMO_VISITOR_HOURS` (domyślnie 8 h) razem z sesją. Gość ma marketing,
  silnik i PRM_Agenta: karty pacjentów, segmenty, automatyzacje, kampanie,
  skrzynkę, raporty, Design Studio. Nie ma użytkowników i ról, haseł i drugiego
  składnika, kluczy integracji, dziennika zdarzeń, eksportu kontaktów ani
  leadów z demo, ani niczego, co przetrwałoby nocny reset (statusy, pola,
  treść zgód, własne raporty, media, feedy, nadawcy, okno wysyłki), ani
  masowego usuwania, importu i wgrywania plików.
- **Ograniczenie na serwerze, z założenia zamknięte.** Obie bramki funkcji
  serwerowych (`requireUser`, `allowReporter`) pytają `api/visitor-policy.ts`:
  gość może wywołać funkcję tylko z pliku wpisanego jako otwarty i tylko
  spoza listy zamkniętych. Nowy plik jest dla gościa zamknięty, dopóki ktoś
  go świadomie nie sklasyfikuje — test `visitor-policy.test.ts` nie przejdzie,
  dopóki każdy plik nie jest przypisany, a każda funkcja w otwartym pliku
  o nazwie brzmiącej groźnie (eksport, sekret, użytkownik, upload…) nie
  została przejrzana. Menu ukrywa Integracje, Ustawienia i zmianę hasła
  i numeru — to tylko uprzejmość, nie zabezpieczenie. Lista użytkowników
  i przypisań w skrzynce nie pokazuje kont gości.
- **AI w publicznym demo — na żywo.** Copilot, kreatory automatyzacji
  i segmentów, pytania na karcie, „Podsumuj ponownie”, sugestia odpowiedzi
  w skrzynce, koder kreacji i przeróbki agenta wołają model naprawdę.
  Ponieważ wielu gości dzieli jeden model:
  - **jedna kolejka przed modelem** dla wszystkich wywołań
    (`ai/model-queue.server.ts`): naraz najwyżej `PRM_AI_PARALLEL` zapytań
    (domyślnie 1 — tyle, ile `OLLAMA_NUM_PARALLEL`), pytania ludzi przed pracą
    silnika w tle; wywołania silnika (triaż, węzły agenta, podsumowania przed
    wizytą) ustępują po 15 s i korzystają z reguł, więc automatyzacje nie
    stoją;
  - **widoczne czekanie:** ekran pyta o stan kolejki i mówi „PRM_Agent
    odpowiada teraz innym — Twoje pytanie czeka w kolejce (2. miejsce)”,
    a potem „PRM_Agent pisze odpowiedź…”; po `PRM_AI_QUEUE_WAIT_SECONDS`
    (domyślnie 180) — że agent jest zajęty, zamiast czekać bez końca;
  - **limit na gościa** (`PRM_DEMO_AI_CALLS_PER_VISITOR`, domyślnie 20) obok
    dziennego limitu instalacji; liczy się każde wywołanie w żądaniu gościa,
    praca w tle nie obciąża nikogo;
  - **model, który nie odpowiada,** jest w demo opisany uprzejmie („PRM_Agent
    jest chwilowo niedostępny, reszta demo działa”), przyczyna trafia do
    logu serwera; przy `PRM_AI_MODE=off` pasek mówi, że AI jest wyłączone,
    węzeł Agenta AI idzie pierwszą ścieżką, triaż działa na regułach.
- **AI demo na Claude — wyjątek tylko dla publicznego demo.** Nowy tryb
  `PRM_AI_MODE=demo-claude` uruchamia warstwę językową na Claude przez API
  Anthropic (adapter `ai/claude-demo.server.ts` na `fetch`, bez SDK):
  narzędzia natywnie, „wymagane narzędzie” jako prośba w poleceniu zamiast
  wymuszenia (obecne modele go nie przyjmują), odpowiedź JSON przez
  structured outputs (z jedną próbą bez schematu, gdy API go nie przyjmie),
  obrazy — Design Studio znów czyta projekty, myślenie wyłączone tam, gdzie
  model na to pozwala, i zapasowy model Anthropic przy odmowie klasyfikatora.
  Domyślnie `claude-sonnet-5-5`, tańszy `claude-haiku-5-5`
  (`PRM_DEMO_CLAUDE_MODEL`); klucz wyłącznie w `.env` (`ANTHROPIC_API_KEY`),
  nigdy w komunikatach ani w logach.
  - **Tylko przy `PRM_DEMO=1`.** Na każdej innej instalacji tryb jest czytany
    jako `off`: log serwera mówi dlaczego, ekran ustawień i raport
    bezpieczeństwa go zgłaszają (razem z kluczem w `.env`), a test to
    potwierdza. Obietnica dla placówek zostaje: PRM_Agent placówki nie ma
    dostawcy zewnętrznego — README i `docs/AGENT.md` mówią o jedynym wyjątku.
  - **Pseudonimizacja** obejmuje każde zapytanie, także na danych
    syntetycznych.
  - **Ochrona kosztów:** limit na gościa, dzienny limit uruchomień, twardy
    dzienny limit w USD (`PRM_DEMO_AI_DAILY_USD`, domyślnie 10, liczony
    z rzeczywistego zużycia tokenów po cenach Claude, zapis dnia przetrwa
    restart) i — w dokumentacji — miesięczny limit w konsoli Anthropic. Po
    jego wyczerpaniu funkcje mówią „limit AI na dziś”, reszta działa.
  - **Uczciwie wobec gościa:** pasek demo mówi, że AI działa tu na Claude,
    bo dane są syntetyczne, a w placówce PRM_Agent działa na modelu w jej
    sieci. Kolejka modelu przy Claude domyślnie przepuszcza 4 zapytania naraz.
  - Model lokalny (`PRM_AI_MODE=local`) zostaje alternatywą, z instrukcją
    Ollamy w `docs/DEMO.md`.
- **Przykładowe podsumowania na pierwszy ekran.** Reset zapisuje
  podsumowania dla kart, które gość otworzy najpierw (wizyty dziś i jutro,
  wysokie ryzyko nieobecności, skrzynka, VIP), złożone regułami z danych
  pacjenta, bez modelu — w tabeli `contact_summaries` jako `example`, a karta
  mówi wprost, że to przykład. Przebieg w tle z 2.29.0 zastępuje je
  podsumowaniami modelu dla pacjentów z wizytą dziś i jutro, a „Podsumuj
  ponownie” pyta model. Nic nie udaje odpowiedzi modelu.
- **Pierwsze kroki dla gościa:** na pulpicie lista siedmiu rzeczy wartych
  zobaczenia (PRM_Agent, konwersja automatyzacji, triaż, segmenty, raporty,
  karta pacjenta, „co system by wysłał”), odhaczana przy kliknięciu
  i możliwa do ukrycia; pasek pokazuje, ile wywołań AI zostało.
- **Bogatszy seed:** około 250 osób, dziewięciu lekarzy z identyfikatorami
  systemu rezerwacji, jedenaście usług (także pediatria, ginekologia,
  szczepienia, pakiet 40+), trzy filie; jedenaście segmentów z członkami
  (nowi pacjenci, recall kardiologiczny, ryzyko nieobecności, leady bez wizyty
  po 48 h, VIP, porzucone rezerwacje, profilaktyka 40+, szczepienia sezonowe,
  rodzice, niezadowoleni NPS ≤ 6, leady z Facebooka); dwanaście automatyzacji
  z celem — powitanie leada (e-mail, po dwóch dniach bez rezerwacji SMS
  i tag), przypomnienie z SMS-em, gdy e-mail nieotwarty, nieobecność z nowym
  terminem, odwołanie, NPS po wizycie, rozgałęzienie NPS (alert i przeprosiny
  dla krytyków, prośba o opinię dla promotorów), recall kardiologiczny
  i dermatologiczny, urodziny, win-back, jesienna kampania szczepień z testem
  A/B i porzucona rezerwacja, w której kanał wybiera węzeł Agenta AI.
  Okno wysyłki 7:00–21:00 i limit dwóch wiadomości marketingowych tygodniowo
  działają widocznie.
- **Cztery tygodnie historii zapisane tak, jak zapisuje je silnik:**
  przebiegi ze ścieżkami, warianty testu i wybory agenta w dzienniku,
  e-maile z otwarciami i kliknięciami, zdarzenia celu, wizyty, odpowiedzi
  ankiet z oceną w polu „Ocena NPS”, dwie kampanie (newsletter do segmentu
  40+ i SMS do zaszczepionych w poprzednim sezonie), decyzje rejestracji
  w dzienniku agenta. Od pierwszej minuty lista automatyzacji ma konwersję,
  test A/B ma werdykt, raport finansowy ma przychód, koszt nieobecności
  i koszt komunikacji. Wszystkie listy i rekomendacje PRM_Agenta mają
  pokrycie (sprawdzone na wielu dniach seeda).
- **Symulator pokazuje więcej:** leady z Facebooka, Google i strony
  z nazwą formularza, porzucone rezerwacje, rezerwacje online i telefoniczne,
  wizyty przychodzące synchronizacją z systemu rezerwacji (import
  `applyVisits` po identyfikatorach lekarza i usługi), odpowiedzi na ankietę
  NPS kilka minut po e-mailu, zaproszenia do kampanii szczepień i rezerwacje
  szczepień zależne od wariantu. Coś widocznego dzieje się mniej więcej co
  minutę. Mówimy „system rezerwacji” — bez nazwy żadnego dostawcy.
- **Dokumentacja:** `docs/DEMO.md` opisuje formularz, rolę gościa, AI na
  żywo w demo i uruchomienie pod domeną: jeden serwer z aplikacją i Ollamą
  nasłuchującą tylko na loopbacku (`OLLAMA_HOST=127.0.0.1`), reverse proxy
  z TLS wyłącznie przed aplikacją, port modelu nigdy nie wystawiony, osobna
  baza, nigdy na instalacji placówki; adres przykładowy `demo.example`.
- Powiadomienia o nowych leadach nie wychodzą — tryb demo nadal blokuje każdą
  wysyłkę, bez wyjątków.
- Testy bez sieci: walidacja formularza, pułapka, limit zgłoszeń, jeden lead
  na adres, konto gościa (rola, syntetyczne dane, wygaśnięcie), eksport CSV,
  limit wywołań modelu na gościa i tryb `off`, polityka gościa (klasyfikacja
  plików, zamknięte i otwarte funkcje), leady i konta po resecie, segmenty,
  konwersje, zwycięzca testu A/B, kampanie, finanse, dziennik decyzji, każdy
  rodzaj zdarzenia symulatora w dwunastu godzinach ruchu (sześć godzin
  dawało czasem zero nieobecności — los zależy od losowego identyfikatora
  wizyty), kolejka modelu (kolejność, równoległość, limit czekania, miejsce
  w kolejce), uprzejmy komunikat przy niedostępnym modelu, przykładowe
  podsumowania i ich zastąpienie przez model; tryb `demo-claude` (odmowa
  poza demo, mapowanie zapytań: narzędzia, wybór narzędzia, schemat, obrazy,
  myślenie, zapasowy model; błędy bez klucza; pseudonimizacja; limit USD).

## [2.29.0] — Podsumowanie pacjenta od razu, bez czekania na model

Podsumowanie PRM_Agenta na karcie pacjenta trwało na modelu lokalnym około
minuty (Bielik 11B na laptopie: samo czytanie promptu pół minuty, pisanie
drugie tyle). Sprzęt szybciej nie pójdzie, więc recepcja nie czeka na
model: podsumowanie jest gotowe wcześniej.

- **Ostatnie podsumowanie zapamiętane.** Karta otwiera się z ostatnim
  podsumowaniem i godziną jego powstania („Podsumowanie z …”, „przygotowane
  przed wizytą”). Zapisany jest też odcisk faktów, z których powstało
  (oraz modelu i wersji promptu): gdy dane pacjenta się zmieniły, karta
  mówi to wprost, a „Podsumuj ponownie” pisze nowe. Nowa tabela
  `contact_summaries` (migracja 0088, wyłącznie dodająca).
- **Podsumowania przed wizytą.** Na zegarze silnika, dla pacjentów
  z wizytą dziś lub jutro (czas warszawski, bez odwołanych), najbliższa
  wizyta pierwsza: jedno podsumowanie na przebieg, co najmniej dwie minuty
  przerwy, tylko gdy tryb `PRM_AI_MODE` pozwala na model, nikt nie czeka na
  model na karcie, a dzisiejsze uruchomienia nie przekroczyły 80% limitu
  dziennego — reszta zostaje dla ludzi. Każde liczy się do limitu jak inne
  uruchomienia. Przebieg jest uruchamiany z ticka, ale nie wstrzymuje go,
  więc automatyzacje nie czekają minuty na następny krok.
- **Krótszy prompt.** Fakty mają ostatnie 5 wizyt minionych, 5 notatek,
  6 wiadomości i 3 wysyłki z liczbą wszystkich obok, wejścia na stronę
  policzone według adresu (zamiast 25 osobnych linii), automatyzacje po
  jednej linii. Data dzisiejsza jest na końcu, więc pytanie zadane zaraz po
  podsumowaniu korzysta z promptu, który serwer już przeczytał.
- **Krótsza odpowiedź.** Cztery sekcje z limitem słów na każdą, około
  100 słów razem; limit tokenów 400 zamiast 1200 (pytania: 500). Odpowiedź
  ucięta na limicie kończy się na ostatnim pełnym zdaniu.
- **Zmierzone** na syntetycznym długim rekordzie, Bielik 11B Q4, M2 16 GB:
  prompt 7298 → 3447 tokenów, odpowiedź 508–878 → 346–400 tokenów,
  podsumowanie 138–205 s → 64–108 s (rozrzut to zajętość pamięci laptopa),
  pytanie zaraz po podsumowaniu 122 s → 24 s.
- **Usuwane razem z pacjentem.** Podsumowanie to kopia rekordu: znika przy
  „Usuń pacjenta”, w kroku automatyzacji `delete_contact`, a przegląd
  nadzorcy kasuje podsumowania starsze niż 30 dni i te, których pacjenta
  już nie ma.
- Bez strumieniowania odpowiedzi: warstwa dostawcy zwraca całą odpowiedź,
  a strumień wymagałby drugiej ścieżki przez adapter lokalny, warstwę
  pseudonimizacji i funkcję serwera. Przy podsumowaniu gotowym z góry
  zysk byłby niewielki.
- Testy bez sieci (`fetch` podstawiony): unieważnienie po zmianie faktów
  i modelu (nie po samym upływie czasu), wybór pacjentów i jedno
  podsumowanie na przebieg, zatrzymanie przy wyłączonym modelu i przy
  limicie, usunięcie z pacjentem i przez przegląd.

## [2.28.1] — Jakość modelu nieobecności mierzona na wizytach spoza nauki

„Model nieobecności: o 17% lepszy niż sama częstość bazowa” było liczone na
tych samych wizytach, na których model się uczył — taka liczba z natury
zawyża jego jakość. Na losowych etykietach (nie ma się czego nauczyć)
80 wizyt dawało w ten sposób „o 16% lepszy”.

- **Sprawdzian na wizytach, których model nie widział.** Co noc kopia
  modelu uczy się na starszych 75% rozstrzygniętych wizyt i jest oceniana
  na najnowszych 25%, wobec częstości bazowej z tych starszych wizyt.
  Do tego prosta kalibracja: średnio przewidziany odsetek nieobecności
  wobec faktycznego na tych samych wizytach. Model, który ocenia
  nadchodzące wizyty, nadal uczy się na całej historii.
- **Za mało danych — bez liczby.** Gdy wśród najnowszych wizyt jest mniej
  niż 5 nieobecności albo 5 odbytych wizyt (lub starsza część nie wystarcza
  do nauki), brief i pulpit mówią „za mało danych do oceny”. Model gorszy
  od częstości bazowej jest opisany słowami („nie jest lepszy”), nie ujemnym
  procentem. Progi `MIN_SAMPLES` / `MIN_PER_CLASS` bez zmian.
- **Brief i karta PRM_Agent na pulpicie** podają, na ilu najnowszych
  wizytach spoza nauki zmierzono wynik. Sygnał ma nowy klucz
  `model.no_show_heldout_skill`; dawny `model.no_show_skill` (mierzony na
  danych uczących) nie jest z nim porównywany, więc pierwszej nocy po
  aktualizacji brief nie pokaże wartości „wczoraj”.
- Testy na danych syntetycznych: wynik liczy kopia, która nie widziała
  ocenianych wizyt (przeliczony ręcznie, odwrócenie ich etykiet nie zmienia
  wag kopii), a model, który tylko zapamiętał historię, wypada na niej
  dobrze i gorzej niż częstość bazowa poza nią.

## [2.28.0] — Każda funkcja AI na modelu lokalnym

Wszystko, co kiedyś działało na modelu w chmurze, działa teraz na modelu
w sieci placówki — także na Bieliku 11B, który nie obsługuje narzędzi ani
obrazów. Opis: `docs/AGENT.md`, sekcja 7.1.

- **Narzędzia w prompcie.** Copilot, kreator automatyzacji i segmentów, węzeł
  Agent AI, nadzorca i raport bezpieczeństwa wołają narzędzia. Gdy serwer
  odpowiada, że model ich nie obsługuje, adapter lokalny opisuje narzędzia
  w prompcie, a odpowiedź modelu trzyma schematem JSON (`response_format`,
  które rozumieją Ollama, vLLM i llama.cpp): albo poprawne wywołanie, albo
  odpowiedź — bez prozy wokół wywołania i bez wymyślonego wyniku narzędzia.
  Funkcje, które działają tylko na wywołaniu, nie dostają w ogóle opcji
  „odpowiedź”. `PRM_AI_LOCAL_TOOLS`: `auto` (domyślnie), `native`, `prompt`.
- **Model bez obrazów.** Studio kreacji z modelem tekstowym koduje wiadomość
  z opisu i mówi to wprost w rekomendacjach, zamiast kończyć się błędem;
  odpowiedź studia jest trzymana schematem, więc 11B nie zostawia
  niedomkniętego JSON-a.
- **Daty wizyt nie są już brane za numer telefonu.** Maskowanie
  identyfikatorów brało „2026-10-23 05:08” (dziesięć cyfr) za telefon
  i wysyłało modelowi `{{phone}}:08` — przy każdym dostawcy. Model nie
  widział więc, kiedy są wizyty. Daty są teraz odkładane na bok przed wzorcem
  telefonu; telefon tuż po dacie nadal jest maskowany.
- **Karta pacjenta i węzeł Agent AI mówią modelowi, jaki jest dziś dzień.**
  Karta dzieli wizyty na zaplanowane i minione (ze stanem), obie dostają
  trzy zdania policzone przez system. Bielik odpowiadał „brak umówionej
  wizyty” przy wizycie za tydzień.
- **Pusta zmienna z `.env.example` to „nie ustawiono”, nie zero.**
  `PRM_SECURITY_REPORT_LIMIT_USD=` dawało limit 0 USD i raport
  bezpieczeństwa nigdy nie korzystał z modelu; `PRM_SECURITY_REPORT_HOUR=`
  i `PRM_DEMO_RESET_HOUR=` dawały północ.
- Z odpowiedzi modelu lokalnego znikają tokeny szablonu (`<|im_sep|>`) oraz
  zabłąkane ukośniki i znaki powrotu karetki na końcach linii.

## [2.27.0] — Tryb demonstracyjny i symulator pacjentów

Publiczne demo, w którym cały system pracuje na pacjentach, którzy nie
istnieją: przychodzą leady, umawiane są wizyty, wizyty się kończą albo
pacjent nie przychodzi, automatyzacje wysyłają, PRM_Agent wskazuje, kim się
zająć, a raporty się ruszają. Nic z tego nie wychodzi poza serwer. Opis:
`docs/DEMO.md`.

- **`PRM_DEMO=1` — nic nie jest wysyłane.** Transport e-mail i SMS oraz
  webhooki wychodzące zapisują to, co by wysłały, zamiast wołać SendGrida,
  Twilio czy odbiorcę. Przełącznik siedzi w samych transportach, więc obejmuje
  każdą drogę: automatyzacje, kampanie, odpowiedzi ze skrzynki, agenta i kody
  logowania. Brak nadawcy nadal jest błędem — demo pokazuje te same
  komunikaty, które dostałaby placówka.
- **Pasek „Wersja demonstracyjna — dane symulowane”** nad każdą stroną
  i ekran **„Wysłane w demo”** (`/demo`): ostatnie 100 wiadomości — e-maile
  tak, jak zobaczyłby je pacjent, SMS-y, treść webhooków. Podgląd usuwa piksel
  śledzący i kieruje odnośniki wprost do celu, więc oglądanie wiadomości nie
  liczy się jako otwarcie ani kliknięcie.
- **Symulator na zegarze silnika** (krok co `PRM_DEMO_TICK_SECONDS`, domyślnie
  30 s): nowe leady przez wejście webhooka leadów, rezerwacje przez wejście
  webhooka rezerwacji (usługi, lekarze, filie), wizyty zakończone albo
  nieobecności i odwołania tak, jak zgłasza je system rezerwacji, otwarcia
  i kliknięcia tego, co silnik naprawdę „wysłał”, odpowiedzi pacjentów
  w skrzynce. Symulator nie zapisuje niczego za automatyzację — reagują silnik,
  automatyzacje i PRM_Agent, jak w placówce.
- **Nocny powrót do stanu początkowego** (`PRM_DEMO_RESET_HOUR`, domyślnie
  3:00) i od razu na pustej bazie. Konta, sesje, ustawienia i sekrety
  instalacji oraz dziennik działań administracyjnych zostają; reszta jest
  czyszczona i zasiewana od nowa. **Reset odmawia pracy na bazie
  z kontaktami, które nie wyglądają na dane przykładowe** — gdyby `PRM_DEMO`
  trafiło na serwer placówki.
- **Zasiew, na którym każdy ekran ma co pokazać**: ok. 190 pacjentów i leadów,
  ponad 300 rozstrzygniętych wizyt (model nieobecności uczy się naprawdę),
  więcej nieobecności i mniej otwarć w ostatnich 30 dniach, pacjenci do
  recallu, po jednej wizycie, dryfujący, po wizycie bez odpowiedzi,
  z ryzykiem nieobecności i bez telefonu — każda lista PRM_Agenta jest
  niepusta, są rekomendacje i brief. Do tego skrzynka, baza wiedzy z lukami,
  segmenty i sześć automatyzacji.
- **Każda tożsamość jest syntetyczna z konstrukcji**: nazwiska z fikcyjnej
  listy, adresy w domenie `example.test`, numery `+48 000 …`, PESEL-e
  z celowo błędną cyfrą kontrolną. Testy sprawdzają to na dziesięciu
  tysiącach wygenerowanych osób i na każdym kontakcie po godzinach symulacji.
- `bun run demo -- --reset | --steps N | --loop` — reset na żądanie i godzina
  ruchu od razu, tylko przy `PRM_DEMO=1`.
- Przy okazji: logika webhooka leadów (`lead-intake.server.ts`) oraz
  zapis otwarć i kliknięć (`tracking-events.server.ts`) wydzielone z tras, żeby
  symulator szedł dokładnie tą samą drogą; zachowanie tras bez zmian.
- Tabela podglądu (`demo_outbox`) powstaje dopiero w trybie demo — zwykła
  instalacja jej nie ma i ta wersja nie dodaje migracji.

## [2.26.0] — Dostrojony model: adapter LoRA tej instalacji

„Uczenie się z decyzji zespołu” wkłada zatwierdzone teksty do promptu, ale
wag modelu nie zmienia. Teraz instalacja, która zebrała dość decyzji, może
wytrenować na nich adapter LoRA dla lokalnego modelu (Bielik 11B) — poza
aplikacją, w sieci placówki — i przełączyć się na niego dopiero wtedy, gdy
w sprawdzianie wypada nie gorzej niż model bazowy. Produkt nie pobiera
modelu ani narzędzi i niczego nie trenuje sam.

- **`bun run agent:export-training -- --out <katalog>`** zapisuje zbiór
  uczący z `agent_examples`: zatwierdzone teksty draftów (sparowane z ich
  draftem — cel, odbiorcy, szablon reguły) i poprawione przez rejestrację
  oceny wiadomości, jako linie czatu w kształcie, który produkt naprawdę
  wysyła (prompt systemowy, prompt użytkownika, odpowiedź zespołu).
  Pliki `train.jsonl`, `valid.jsonl` (~10%, stały podział) i
  `manifest.json` (tylko liczby), z prawami `0600`. Odmawia zapisu
  wewnątrz katalogu aplikacji; `--dry-run` tylko liczy.
- **Pseudonimizacja sprawdzana jeszcze raz przy eksporcie.** Linia, w której
  to, co napisał człowiek, wciąż zawiera e-mail, telefon, PESEL,
  pseudonim kontaktu (`#a1b2c3`), numer `PRM-…` albo nazwisko któregokolwiek
  kontaktu instalacji (także odmienione), jest odrzucana — nie
  poprawiana. Odrzucane są też teksty, które nie przeszłyby dzisiejszych
  reguł draftu (dawka, link, liczba). Liczba odrzuceń według powodu trafia
  do wyniku i do manifestu.
- **Minimum 200 przykładów** (`--min`): poniżej nic nie jest zapisywane
  (kod wyjścia 1) — adapter z tak małego zbioru uczy się przypadku, nie
  stylu placówki.
- **Nowy kierunek PRM_Agent „Dostrojony model”.** Proponowany, gdy na
  serwerze modelu w sieci placówki zarejestrowano drugi model z adapterem
  (`PRM_AI_LOCAL_ADAPTER_MODEL`). Karta w PRM_Agent → Kierunki pokazuje
  wyniki obu modeli obok siebie; „Porównaj modele” (albo
  `bun run agent:eval -- --compare`) uruchamia sprawdzian na bazowym i na
  dostrojonym. Włączenie jest odrzucane, jeśli oba nie przeszły tych
  samych przypadków albo dostrojony zdał ich mniej; oba wyniki zapisują się
  przy decyzji i w dzienniku. Po włączeniu wszystkie funkcje językowe
  używają modelu dostrojonego.
- **Jedno kliknięcie wraca do modelu bazowego** („Wróć do modelu
  bazowego”). Agent wraca też sam, gdy nowszy sprawdzian pokaże model
  dostrojony gorszym — powrót jest zawsze dozwolony, włączenie czeka na
  człowieka. Usunięcie zmiennej z `.env` też przywraca model bazowy.
- **Adapter zostaje w instalacji.** Powstaje z pseudonimizowanych tekstów
  związanych z pacjentami tej placówki, więc jest traktowany jak baza: nie
  jest wysyłany do repozytorium modeli ani udostępniany innym placówkom.
  Mówią to ekran, dokumentacja i manifest zbioru.
- **Przepis w `docs/AGENT.md`, sekcja 12**: MLX (QLoRA) na Apple Silicon
  i PEFT na karcie NVIDIA, szacowana pamięć i czas dla modelu 11B, lista
  plików do pobrania z rozmiarami oraz rejestracja modelu na serwerze.
  Uwaga: obecny serwer Ollama odrzuca `ADAPTER` w Modelfile („LoRA adapters
  are no longer supported”), więc przepis dla Ollamy scala adapter z modelem
  (`mlx_lm.fuse` → GGUF → `llama-quantize` → `FROM`); vLLM
  (`--lora-modules`) i serwer llama.cpp (`--lora`) ładują adapter bez
  scalania.
- `draftUserPrompt` pomija linię szablonu, gdy szablonu nie ma (nowy draft
  zawsze go ma; linia ucząca z nadpisanym szablonem — nie).
- Migracji brak: kierunek to nowa wartość w istniejącej tabeli.
- Sprawdzone: typy, lint, testy eksportu na syntetycznych przykładach
  (w tym odmowa linii z nazwiskiem, telefonem, e-mailem i pseudonimem,
  próg minimum, prawa plików, odmowa zapisu w katalogu aplikacji) i testy
  bramki (gorszy wynik, różne zestawy przypadków, zapis obu wyników,
  powrót do modelu bazowego). Prawdziwego treningu nie uruchamiano.

## [2.25.1] — Poprawki bezpieczeństwa zależności

Pierwszy przebieg `bun audit` znalazł w zależnościach 47 podatności,
w tym 6 krytycznych. Najpoważniejsze dotyczyły każdej działającej
instalacji: odbity XSS w odpowiedziach funkcji serwerowych TanStack Start
oraz błąd deserializacji w `seroval`, który dekoduje dane funkcji
serwerowych. Po aktualizacji zostały 2 (średnia i niska, w starym
`esbuild` używanym tylko przy budowaniu) — poniżej progu CI.

- **Zaktualizowane w obecnych zakresach wersji** (`bun update`, plik
  `bun.lock` przebudowany, więc także zależności pośrednie).
- **TanStack Start przypięty na 1.168.61** (z `react-router` 1.170.42
  i `router-plugin` 1.168.43): to ostatnie wydanie dla Vite 7, już
  z poprawkami bezpieczeństwa. Wersja 1.169 wymaga Vite 8 — przejście na
  nie to osobna zmiana wersji głównej. Dependabot zaproponuje ją jako pull
  request, a CI pokaże, czy przechodzi.
- `@modelcontextprotocol/sdk` wymuszony na 1.32.1 (`overrides`):
  `@lovable.dev/mcp-js` przypinał podatną 1.28.0.
- Nowa wersja routera: typ kontekstu trasy głównej (zalogowany
  użytkownik) wymagał jawnego typu parametru w `beforeLoad`; komponent
  błędu dostaje błąd jako `unknown`. Kod sformatowany nową wersją
  Prettiera.
- Sprawdzone: typy, lint, 493 testy, oba buildy, build produkcyjny
  w przeglądarce z egzekwowaną polityką CSP (nonce na każdym skrypcie,
  zero naruszeń na kilkunastu ekranach).

## [2.25.0] — Przegląd zależności w CI i czasy odpowiedzi na zgłoszenia

- **CI → „Dependency review”**: `bun audit` sprawdza każdą zainstalowaną
  paczkę w bazie ostrzeżeń npm i zatrzymuje build przy podatności wysokiej
  albo krytycznej; w pull requeście przegląd zależności GitHuba blokuje
  nowo dodaną zależność ze znaną podatnością.
- **Dependabot** (`.github/dependabot.yml`): co tydzień aktualizacje paczek
  (drobne zebrane w jeden pull request) i akcji GitHuba.
- **`SECURITY.md`**: potwierdzenie zgłoszenia w 3 dni robocze, ocena i plan
  w 10, poprawki krytyczne i wysokie wydawane od razu po przygotowaniu (cel:
  14 dni od oceny), po polsku i po angielsku.
- Lista bezpieczeństwa z roadmapy jest zrealizowana w całości.

## [2.24.0] — Dziennik działań administracyjnych

Kto dodał konto, zresetował hasło, wyeksportował kontakty albo otworzył
dokument pacjenta — część tych śladów była w dzienniku silnika, wśród
tysięcy kroków automatyzacji, część nigdzie.

- **Ustawienia → Bezpieczeństwo → Dziennik działań administracyjnych**
  (tylko administrator): kto, kiedy, co i na czym, z filtrem po rodzaju
  działania.
- **Zapisywane**: dodanie i usunięcie konta (z rolą), reset hasła przez
  administratora, zmiana numeru do kodów, **eksport kontaktów** (ile
  i z jakim filtrem), **pobranie, dodanie i usunięcie dokumentu pacjenta**,
  zapis, usunięcie i import kluczy integracji (same nazwy, nigdy
  wartości), nowy token MCP, wymiana sekretu webhooka (planowa czy po
  wycieku), odbiorcy webhooków wychodzących.
- **Retencja**: `PRM_AUDIT_RETENTION_DAYS` (domyślnie 365, najmniej 30);
  starsze wpisy silnik usuwa raz na dobę.
- Zapis do dziennika nigdy nie zatrzymuje samego działania.
- Rola konta jest nadawana przy jego tworzeniu i nie ma osobnej funkcji jej
  zmiany — dziennik zapisuje ją przy „dodaniu konta”.
- **Poprawka bezpieczeństwa**: hasła tymczasowe (nowe konto, reset przez
  administratora) były losowane `Math.random`, które nie jest generatorem
  kryptograficznym. Teraz `crypto.randomInt`.
- Migracja 0087: tabela `audit_log`.

## [2.23.0] — Wymiana kluczy i sekretów bez przestoju

Zmiana `PRM_SECRETS_KEY` czyniła dotąd wszystkie zapisane klucze integracji
nieczytelnymi, a nic nie umiało ich przeszyfrować. Wymiana sekretu webhooka
odcinała od razu system rezerwacji i źródła leadów.

- **`PRM_SECRETS_KEY_PREVIOUS`**: na czas wymiany aplikacja odczytuje wpisy
  zapisane poprzednim kluczem, a nowe zapisuje nowym — nic nie przestaje
  działać.
- **`bun run secrets:rotate`** przenosi wszystkie zapisane wartości (klucze
  integracji, adresy i sekrety webhooków wychodzących) na bieżący klucz,
  podczas pracy aplikacji. Najpierw próba (nic nie zapisuje), potem
  `--apply`. Każda wartość jest odszyfrowana i sprawdzona przed zapisem;
  gdy którakolwiek nie należy do żadnego z kluczy, nic nie jest zapisane.
- **Sekret webhooka kontaktów i rezerwacji**: dwa wybory przy wymianie —
  „planowa” (stary działa jeszcze 24 h, każde jego użycie trafia do
  dziennika) albo „wyciek” (stary przestaje działać od razu). Porównanie
  sekretu w stałym czasie.
- Poprawka: zapis odbiorcy webhooka wychodzącego bez zmiany adresu
  oznaczał wiersz bieżącym kluczem, choć wartości mogły być zaszyfrowane
  poprzednim — w trakcie wymiany wiersz stałby się nieczytelny. Teraz
  zapis przenosi je na bieżący klucz.
- **Instrukcja krok po kroku: `docs/KEY-ROTATION.md`.**
- Migracja 0086: kolumny `previous_secret`, `previous_until`
  w `lead_webhook_settings`.

## [2.22.0] — Content-Security-Policy egzekwowana, z nonce na każde żądanie

Polityka treści była dotąd w Caddyfile w trybie „tylko zgłaszaj”
i z `'unsafe-inline'` dla skryptów — czyli nie chroniła przed niczym.

- **Aplikacja sama wysyła `Content-Security-Policy`** z każdą stroną HTML,
  z nonce losowanym dla każdego żądania. Wykonać mogą się tylko skrypty
  aplikacji i te, które router oznaczył tym nonce (stan strony). Wstrzyknięty
  `<script>` w nazwisku pacjenta albo w wiadomości jest martwym tekstem.
  Style inline zostają dozwolone — ustawia je biblioteka interfejsu, a styl
  nie odczyta strony ani nie wyśle danych tak jak skrypt.
- Sprawdzone na buildzie produkcyjnym w przeglądarce: kilkanaście ekranów
  (pulpit, kontakty, raporty, PRM_Agent, skrzynka, ustawienia, wysyłki,
  studio, e-mail, automatyzacje) — zero naruszeń polityki, interfejs działa
  po hydracji.
- Strona błędu: przycisk „Try again” z `onclick` (który polityka by
  zablokowała) zamieniony na zwykły odnośnik.
- **`PRM_CSP`** w `.env`: `enforce` (domyślnie w produkcji), `report`
  (tylko zgłasza — do diagnozy), `off`. W trybie deweloperskim nagłówka nie
  ma, bo Vite wstrzykuje własne skrypty bez nonce.
- `Caddyfile.example` nie ustawia już CSP — nie zna nonce, a dwa nagłówki
  zawęziłyby politykę do części wspólnej. **Instalacje z własnym Caddyfile:
  usuńcie linię `Content-Security-Policy-Report-Only`.**

## [2.21.0] — Uwierzytelnianie z konstrukcji: kontrola w CI

Każda funkcja serwerowa to publiczny adres, którego identyfikator jest
w kodzie strony jeszcze przed zalogowaniem. To, że każda ma zamek, było
dotąd konwencją plus sondą uruchamianą ręcznie przeciw działającej
instalacji.

- **Test w CI** (`src/lib/api/auth-by-construction.test.ts`) czyta kod
  źródłowy i zatrzymuje build, gdy jakakolwiek funkcja serwerowa nie ma
  `requireUser` albo `allowReporter` i nie stoi na liście publicznych.
  Zatrzymuje go też, gdy lista ma wpis nieaktualny.
- **Lista publicznych z powodami** (`src/lib/api/public-server-fns.ts`):
  logowanie, drugi składnik, wylogowanie, „kto jest zalogowany”, reset
  hasła, rejestracja pierwszego administratora, język na ekranie logowania.
  Dopisanie funkcji do tej listy jest decyzją o bezpieczeństwie i wymaga
  podania powodu.
- Osiem funkcji kont, które sprawdzały sesję ręcznie wewnątrz (zmiana
  hasła, nazwy i telefonu, lista użytkowników, funkcje administratora),
  dostało zamek w middleware — sprawdzenia administratora wewnątrz
  zostały.

## [2.20.0] — Kolejka kroków: co czeka, co poszło nie tak, bezpieczne ponowienie

Nieudany krok było widać tylko w dzienniku, wśród setek innych wpisów,
a jedynym sposobem, żeby go ponowić, była ręczna zmiana w bazie.

- **PRM Engine → Kolejka kroków**: nieudane (z powodem), przerwane
  w trakcie, czekające na zatwierdzenie, odłożone przez godziny wysyłki
  albo limit, zaplanowane — z automatyzacją, pacjentem, krokiem i czasem.
  Odświeża się co 15 s.
- **„Ponów”** dla kroku nieudanego: ten sam krok, dla tego samego
  przebiegu, przy najbliższym takcie silnika — przez te same zgody, limity
  i godziny wysyłki. Odmowa, gdy automatyzacja jest wyłączona, kroku nie ma
  już w scenariuszu albo pacjent jest w innym trwającym przebiegu tej
  automatyzacji.
- **Krok przerwany** (serwer zatrzymany w środku kroku) mógł już wysłać
  wiadomość, więc silnik nie ponawia go sam — ponowienie wymaga drugiego
  kliknięcia z ostrzeżeniem.
- Każde ponowienie trafia do dziennika z tym, kto je zlecił. Rola
  „raporty” widzi kolejkę, ale nie ponawia.
- Plan silnika z roadmapy jest zrealizowany w całości.

## [2.19.0] — Zasady ponownego wejścia do automatyzacji

Dotąd pacjent mógł wejść do tej samej automatyzacji znowu, gdy tylko
skończył się jego poprzedni przebieg. Dobre dla przypomnienia o każdej
wizycie, złe dla serii powitalnej czy ankiety, która nie powinna wracać co
tydzień.

- **„Ponowne wejście”** (pasek w edytorze): **zawsze** — jak dotąd,
  domyślnie, więc aktualizacja nic nie zmienia; **tylko raz**; albo **po N
  dniach** od poprzedniego wejścia.
- Zdarzenie, które nie może uruchomić przebiegu, jest pominięte z powodem
  w dzienniku („pacjent już przeszedł tę automatyzację”, „ponowne wejście
  możliwe od …”).
- Zasada „jeden trwający przebieg na pacjenta” obowiązuje jak dotąd
  w każdym ustawieniu i jest sprawdzana najpierw.
- Migracja 0085: kolumny `reentry`, `reentry_days` w `automations`
  (istniejące: „zawsze”).

## [2.18.0] — „E-mail, a gdy nieotwarty — SMS” jako jeden krok

Zapasowy kanał trzeba było budować ręcznie: wysyłka, czekanie, rozgałęzienie,
druga wysyłka — i pilnować, żeby czekanie dotyczyło właśnie tego e-maila.

- **Nowy krok** (Dodaj krok → Akcja, na górze listy): szablon e-maila,
  szablon SMS, po ilu godzinach bez otwarcia ma pójść SMS, tryb wysyłki,
  nadawca SMS.
- Liczy się **otwarcie albo kliknięcie tego e-maila** (rozpoznawanego po
  jego znaczniku), nie dowolnego. Gdy e-mail w ogóle nie wyjdzie — brak
  adresu, brak zgody, limit marketingu — **SMS idzie od razu**.
- Obie wiadomości przechodzą przez te same reguły co zwykłe kroki: zgody,
  tygodniowy limit marketingu, okres próbny (każda połowa do zatwierdzenia
  osobno), godziny i tempo wysyłki. Logika wokół wysyłki jest teraz jedną
  funkcją silnika, wspólną dla kroku „Akcja” i obu połówek tego kroku.
- Krok może kończyć ścieżkę i liczy się jako akcja automatyzacji; edytor
  wymaga obu szablonów. Test na kontakcie pokazuje obie połówki.

## [2.17.0] — Krok „Wyślij do webhooka”: n8n, Make, Zapier w drugą stronę

PRM Core przyjmował dane z n8n, Make i Zapiera (webhook leadów), ale nie
umiał nic im przekazać. Nowy krok automatyzacji wysyła pacjenta do
wskazanego systemu — i jest to jedyny krok, który wyprowadza dane pacjenta
poza instalację, więc granice ustawia administrator, nie automatyzacja.

- **Odbiorcy** (Automatyzacje → PRM Engine → Webhooki wychodzące, tylko
  administrator): nazwa, adres, pola, które mogą wyjść. Krok w
  automatyzacji tylko wybiera odbiorcę z listy — nie da się w nim wpisać
  dowolnego adresu.
- **Pola:** numer PRM zawsze; imię, nazwisko, e-mail, telefon, status,
  tagi, segmenty, źródło, kampania, data dodania — tylko zaznaczone przez
  administratora. **PESEL i pola własne nigdy** — pola własne mogą zawierać
  cokolwiek, także dane medyczne.
- **Adres:** HTTPS; zwykłe HTTP tylko w sieci placówki (n8n często stoi
  lokalnie); bez loginu i hasła w adresie. Adres i sekret są
  przechowywane **zaszyfrowane** kluczem `PRM_SECRETS_KEY` — adres haka
  Zapiera czy Make sam jest sekretem; ekran pokazuje tylko host.
- **Podpis:** `X-PRM-Signature` = HMAC-SHA256 z „znacznik czasu.treść”;
  sekret pokazany raz przy dodaniu, „Nowy sekret” go wymienia. Opis
  weryfikacji dla odbiorcy (Node.js, n8n): `docs/WEBHOOK-OUTGOING.md`.
- **Dostarczenie:** jedna próba, 10 s; przekierowanie nie jest
  wykonywane (mogłoby wysłać dane tam, gdzie administrator się nie
  zgodził); błąd zatrzymuje przebieg z powodem w dzienniku. Test na
  kontakcie mówi tylko, dokąd i jakie pola by poszły — nic nie wysyła.
- **Ślad:** dodanie, zmiana, nowy sekret i usunięcie odbiorcy trafiają do
  dziennika silnika — kto, jaki host, jakie pola; nigdy adres ani sekret.
- Migracja 0084: tabela `webhook_endpoints`.

## [2.16.0] — Cele i konwersja, także dla wariantów A/B

Automatyzacja wysyłała wiadomości, ale nie było wiadomo, czy coś z tego
wynika: umówiona wizyta, wypełniony formularz. Split A/B dzielił pacjentów,
ale wyniku wariantów nie było nigdzie widać.

- **Cel automatyzacji** (pasek „Cel” w edytorze): zdarzenie pacjenta —
  z tej samej listy co wyzwalacze, z ich filtrami, np. „wizyta
  zarezerwowana, usługa zawiera kardio” — w ciągu N dni od wejścia.
- **Konwersja** w pasku i w Statystykach: ilu pacjentów osiągnęło cel,
  z ilu; przebiegi, którym okno jeszcze trwa, są „w trakcie”, nie liczą się
  jako porażka. Liczona z przebiegów i zdarzeń, które system już zapisuje
  — cel ustawiony dziś od razu pokazuje ostatnie 90 dni.
- **Warianty splitu A/B**: konwersja każdego wariantu i test dwóch
  proporcji — dopiero przy co najmniej 30 przebiegach na wariant; wcześniej
  wprost „za mało przebiegów”, zamiast liczby udającej dowód.
- **„Zakończ przebieg po osiągnięciu celu”**: pacjent, który już umówił
  wizytę, przestaje dostawać zachęty do umówienia; jego zaplanowane kroki
  i oczekiwania zostają zamknięte, dziennik mówi dlaczego.
- Migracja 0083: kolumna `goal` w `automations`.

## [2.15.0] — Limit marketingu na pacjenta, ze wszystkich automatyzacji razem

Każda automatyzacja z osobna jest rozsądna; pięć naraz plus newsletter już
nie — i pacjent wypisuje się ze wszystkiego.

- **„Marketing na pacjenta / 7 dni”** (PRM Engine → Godziny wysyłki
  automatyzacji, ustawia administrator): ile wiadomości marketingowych
  jeden pacjent może dostać w ciągu 7 dni — ze wszystkich automatyzacji
  i kampanii razem, e-mailem i SMS-em. Domyślnie bez limitu.
- Krok marketingowy automatyzacji ponad limit jest **pomijany, nie
  odkładany** (zaległości wyszłyby potem zrywem), z powodem w dzienniku;
  przebieg idzie dalej. Sprawdzane przed okresem próbnym — nikt nie
  zatwierdza wiadomości, która i tak nie wyjdzie — i jeszcze raz przy
  wysyłce zatwierdzonej.
- **Wiadomości administracyjne** (przypomnienie o wizycie, wynik gotowy)
  nie liczą się nigdy i nigdy nie są wstrzymywane.
- **Kampanie liczą się**, bo pacjent je dostał, ale nie są wstrzymywane:
  odbiorców wybrał człowiek, a ciche pominięcie części z nich byłoby
  gorsze.
- Test na kontakcie mówi, gdy limit pominąłby wiadomość.
- Liczone z nowego rejestru `marketing_touches`, zapisywanego po udanej
  wysyłce — tabele wysyłek nie mówią, czy wiadomość była marketingowa.
- Poprawka: SMS z automatyzacji zapisywał w historii identyfikator kroku
  zamiast automatyzacji.
- Migracja 0082: tabela `marketing_touches`, kolumna `marketing_per_week`
  w `engine_settings`.

## [2.14.0] — Czekaj na zdarzenie, z limitem czasu

Dotąd były tylko stałe opóźnienia, więc każda gałąź musiała zgadywać, ile
czekać: „po 48 godzinach sprawdź, czy pacjent odpisał” wysyłało
przypomnienie także temu, kto odpisał po godzinie, i dopiero po dwóch
dobach reagowało na odpowiedź.

- **Nowy krok „Czekaj na zdarzenie”** (w dodawaniu kroku, zakładka
  Opóźnienie). Czeka, aż pacjent coś zrobi — odpisze, umówi wizytę, otworzy
  e-mail, wypełni formularz — najdłużej ustawiony czas. Dwie ścieżki:
  „zdarzenie” (od razu, gdy nastąpi) i „czas minął”. Na co czekać wybiera
  się z tych samych wyzwalaczy, z ich filtrami: „wizyta zarezerwowana,
  usługa zawiera kardio” działa i tutaj.
- Liczy się tylko zdarzenie tego pacjenta, które nastąpi po wejściu
  w krok — nie to, które uruchomiło automatyzację. Zdarzenie i termin
  w tej samej chwili zamykają oczekiwanie dokładnie raz.
- Wyłączenie automatyzacji w trakcie czekania zatrzymuje przebieg przy
  najbliższym zdarzeniu albo terminie. Test na kontakcie idzie ścieżką
  „czas minął” i mówi, że zdarzenie poprowadziłoby inaczej.
- Edytor nie aktywuje automatyzacji z krokiem bez wybranego zdarzenia ani
  z niepodłączoną którąś z dwóch ścieżek.
- Tytuły kroków z czasem („Poczekaj 2 dni”) są tłumaczone — po angielsku
  pokazywały polskie jednostki.
- Migracja 0081: tabela `engine_waits`.

## [2.13.0] — Wyzwalacze czasowe: N miesięcy od ostatniej wizyty, urodziny

Każdy wyzwalacz reagował dotąd na zdarzenie, które właśnie zaszło. Opieka
cykliczna takiego zdarzenia nie ma — nikt nie rezerwuje „roku od ostatniej
kontroli” — więc nie dało się jej zautomatyzować wcale.

- **„Minęło N miesięcy od ostatniej wizyty”** — kontrola, przypomnienie
  o profilaktyce, powrót po roku. Liczy od ostatniej odbytej wizyty
  (opcjonalnie z daną usługą: „kardio” liczy od ostatniej wizyty
  kardiologicznej), jeden przebieg na wizytę. Domyślnie tylko gdy pacjent
  nic nie ma umówionego i tylko pacjenci, którym termin minął w ostatnim
  tygodniu — włączenie automatyzacji nie wyśle do wszystkich, których
  ostatnia wizyta była lata temu. „Także pacjenci po terminie” obejmuje
  i ich, w tempie limitów wysyłki z 2.12.0.
- **„Urodziny pacjenta”** — data urodzenia z numeru PESEL, z poprawną cyfrą
  kontrolną (literówka w numerze nie wyśle życzeń w zły dzień); raz w roku,
  w sam dzień; urodzeni 29 lutego w zwykłym roku 28 lutego.
- Jak to działa: silnik co kilka minut sprawdza aktywne automatyzacje
  z takim wyzwalaczem, zapisuje każde wyzwolenie (`engine_time_fires`:
  jedno na wizytę, jedno na rok — także po restarcie) i wpisuje zwykłe
  zdarzenie. Dalej przebieg startuje jak każdy inny: ta sama zasada
  „jeden trwający przebieg na pacjenta”, ten sam dziennik, te same godziny
  wysyłki.
- Panel ustawień wyzwalacza pokazuje teraz jego opis działania — dotąd
  widoczny był tylko przy akcjach, więc opisy wyzwalaczy (np. „Wizyta się
  odbyła”) nie docierały do nikogo.
- Migracja 0080: tabela `engine_time_fires`.

## [2.12.0] — Godziny wysyłki i tempo dla automatyzacji

Kampanie od dawna miały okno wysyłki i limity na godzinę i dobę;
automatyzacje je omijały. Wizyta zarezerwowana o 23:40 dostawała
potwierdzenie o 23:40, a dziesięć rozsądnych osobno automatyzacji mogło
razem wysłać zryw, który operator SMS bierze za spam.

- **Okno wysyłki dla wiadomości automatyzacji** (PRM Engine → Godziny
  wysyłki automatyzacji, ustawia administrator). Krok z wiadomością poza
  oknem czeka do jego otwarcia — wraca do kolejki z późniejszym terminem,
  bez liczenia jako próba — i mówi o tym raz w dzienniku silnika.
- **Limity na godzinę i na dobę** dla wszystkich automatyzacji razem,
  e-mail i SMS, z tą samą arytmetyką co kampanie: limit godzinowy rozkłada
  wiadomości równo w czasie, zamiast wysłać je zrywem. Liczy się tylko
  wiadomość, która naprawdę wyszła — krok pominięty z braku zgody nie
  zużywa limitu.
- **Wyjątek per automatyzacja** (w edytorze, przy automatyzacjach
  z wiadomościami): „o każdej porze” dla wiadomości, która później traci
  sens, np. przypomnienia godzinę przed wczesną wizytą. Limity obowiązują
  zawsze.
- **Nowa instalacja startuje z oknem 08:00–20:00.** Instalacja
  aktualizowana zachowuje dotychczasowe zachowanie (wysyłka o każdej
  porze), dopóki administrator nie ustawi okna — aktualizacja nie zmienia
  po cichu, kiedy pacjenci dostają wiadomości.
- Migracja 0079: kolumny okna, limitów i liczników w `engine_settings`,
  `quiet_hours` w `automations` (istniejące: `respect`).

## [2.11.0] — Trzy modele lokalne przez sprawdzian: Bielik, Qwen, Gemma

Ten sam sprawdzian 18 przypadków, ten sam kod i te same prompty, trzy
modele na Ollamie (Apple M2, 16 GB, jeden model w pamięci naraz):

| Model           | Polski | Angielski | Czas PL / EN  |
| --------------- | ------ | --------- | ------------- |
| Bielik 11B v2.3 | 17/18  | 17/18     | 7,7 / 3,9 min |
| Qwen 2.5 14B    | 18/18  | 18/18     | 5,0 / 4,0 min |
| Gemma 3 12B     | 18/18  | 18/18     | 7,4 / 3,9 min |

Wszystkie trzy nadają się do pracy. Oba błędy Bielika złapał kod: draft
z wymyśloną liczbą (odmowa, nic nie wysłano) i wstęp briefu z procentami
spoza danych (pominięty, brief zostaje z liczbami z kodu). Szczegóły
i konfiguracja w docs/AGENT.md, sekcja 7.

- **Niepełna odpowiedź modelu to „model niedostępny”, nie błąd.** Serwer
  pod presją pamięci potrafi zerwać połączenie w połowie odpowiedzi albo
  nie wysłać nic. Wcześniej kończyło się to błędem składni JSON, którego
  triaż i agent nie traktowały jak niedostępności modelu; teraz wracają do
  reguł, jak przy każdej innej awarii modelu.
- **Jeden model w pamięci naraz** na serwerze 16 GB
  (`OLLAMA_MAX_LOADED_MODELS=1`): dwa modele tej wielkości razem
  wypełniają pamięć — pierwszy przebieg Gemmy, uruchomiony, gdy Qwen był
  jeszcze załadowany, trwał 3,4 godziny zamiast 7 minut.

## [2.10.0] — Prawdziwy model lokalny przez sprawdzian: Bielik 11B

Pierwszy przebieg 18 przypadków sprawdzianu na prawdziwym modelu w sieci
placówki — Bielik 11B v2.3 (Q4_K_M) na Ollamie, Apple M2 z 16 GB RAM, bez
GPU w chmurze. Na start: **8/18**. Po poprawkach według raportu:
**PL 17/18, EN 18/18**. Jedyny błąd po polsku to dwa wymyślone adresy
stron w odpowiedzi — złapane przez sprawdzenie faktów, więc w produkcie
sugestia zostałaby oznaczona, nie wysłana. Raport ujawnił trzy błędy produktu i kilka
miejsc, w których mały model potrzebuje reguły w kodzie, a nie prośby
w prompcie.

**Błędy naprawione**

- **Limit długości odpowiedzi nie działał na serwerach lokalnych.** Adapter
  wysyłał tylko pole `max_completion_tokens`, które Ollama pomija — model
  pisał, ile chciał, a jedno rozgadane zapytanie blokowało kolejne na
  minuty. Teraz idzie też `max_tokens`, które czytają Ollama, llama.cpp
  i LM Studio (sprawdzone: limit 8 → 8 tokenów zamiast 208).
- **Węzeł agenta wysyłał `{{firstName}}` dosłownie.** Model nie zna imienia
  (widzi pseudonim), pisze więc znacznik — a ten nie był podstawiany przed
  wysyłką. Teraz imię trafia do treści w ostatniej chwili, jak w każdym
  szablonie.
- **Pseudonim i numer PRM w odpowiedziach.** Model witał pacjenta
  „Panie #a1b2c3 (PRM-00001)”. Profil w promptcie skrzynki nie zawiera już
  pseudonimu ani numeru; tekst z identyfikatorem wewnętrznym jest
  odrzucany (agent) albo oznaczany (sugestia w skrzynce).

**Reguły w kodzie zamiast próśb w promptcie**

- **Porada medyczna** sprawdzana w kodzie dla pacjenta (dawki, leki,
  „może Pani przyjąć”, „co 8 godzin”) i dla personelu (zalecenia, nie
  wzmianki). Węzeł agenta jej nie wyśle; sugestia w skrzynce ją oznaczy.
- **Triaż:** właściciel wynika z tematu (wyniki i recepty → lekarz, skarga
  → kierownik, rozliczenia → płatności, reszta → rejestracja); model
  wybiera go tylko przy temacie „inne”. Pilność „bez pośpiechu” tylko dla
  wiadomości bez sprawy do załatwienia. Odpowiedź modelu w lekko
  zepsutym JSON-ie jest czytana pole po polu.
- **Brief:** model pisze 2–4 zdania wstępu, liczby zostają z kodu; wstęp
  z liczbą spoza danych jest odrzucany, a brief zostaje bez wstępu.
- **Drafty:** jedno ponowienie z powodem odrzucenia (za długi, porada,
  identyfikator), potem odmowa — tak samo w produkcie i w sprawdzianie.
- **„BRAK W BAZIE” w środku linii** jest rozpoznawany: tekst przed znacznikiem
  zostaje, pytanie trafia na listę braków, reszta linii nie idzie do
  pacjenta.
- **Odpowiedź w skrzynce:** bez telefonów, e-maili i adresów spoza bazy
  wiedzy; ani nie potwierdza, ani nie zaprzecza temu, czego baza nie mówi
  (przykład w promptcie).

Sprawdzian uruchamiany po polsku i po angielsku (`PRM_LOCALE=pl|en bun run
agent:eval`); wyniki i konfiguracja w docs/AGENT.md, sekcja 7.

## [2.9.0] — Limity modelu: uruchomienia na dobę, dla instalacji i per automatyzacja

Model w sieci placówki nie kosztuje nic za token, więc limit w dolarach
nigdy się nie uruchamiał. Realnym zasobem jest **czas modelu** — jedna
automatyzacja z węzłem agenta na tysiące pacjentów zabrałaby go skrzynce,
triażowi i pozostałym automatyzacjom. Limity liczą teraz **uruchomienia
modelu na dobę**.

- **Limit instalacji** (Ustawienia → PRM_Agent, domyślnie 2000, ustawia
  administrator) z paskiem dzisiejszego zużycia. Po przekroczeniu kroki
  z modelem są pomijane do północy, z powodem podanym tam, gdzie krok się
  nie wykonał; deterministyczna część silnika działa dalej.
- **Limit per automatyzacja** (w edytorze, przy automatyzacjach z węzłem
  agenta: 0 / 20 / 50 / 100 / 200 / 500 / 1000, domyślnie 100; 0 = węzły
  agenta nie pytają modelu). Po przekroczeniu węzły agenta tej
  automatyzacji idą pierwszą ścieżką do północy, przebieg trwa; jeden wpis
  w dzienniku na dobę.
- Uruchomienia liczone z rzeczywistych rund modelu (nie z tokenów, których
  serwer lokalny może nie raportować). Supervisor ostrzega przy 80%
  limitu instalacji i alarmuje po przekroczeniu. Copilot pokazuje
  uruchomienia zamiast dolarów.
- Migracja 0078: kolumny `daily_call_limit` w `ai_settings`,
  `ai_calls_per_day` w `automations` (istniejące automatyzacje dostają
  100).

## [2.8.0] — Pacjent w trzech zdaniach, przed telefonem

- **Trzy zdania o pacjencie** dla osoby, która zaraz zadzwoni albo
  odpisze: wizyty (od kiedy, ile odbytych, ostatnia z lekarzem,
  nieobecności), co przed pacjentem (umówiona wizyta, a przy ryzyku
  nieobecności od 30% — „warto przypomnieć”), gdzie stoi korespondencja
  (wiadomość czekająca na odpowiedź z oceną pilności i tematem, albo
  ostatnia wiadomość od placówki i czy ją otwarto). Wyłącznie z wizyt
  i korespondencji, bez notatek i bez modelu — każde słowo da się sprawdzić
  w kartotece.
- **Gdzie:** w listach dla rejestracji przycisk „Przed telefonem” przy
  każdym pacjencie; w skrzynce pod nazwiskiem w nagłówku rozmowy; na
  karcie pacjenta → PRM_Agent („W trzech zdaniach”).
- Sformułowania neutralne co do rodzaju („Ostatnia wiadomość od
  pacjenta”, „Wizyta umówiona na…”).

## [2.7.0] — Baza wiedzy jako jedyne źródło faktów — sprawdzane w kodzie

Prośba w prompcie „używaj tylko bazy wiedzy” jest teraz regułą w kodzie.

- **Każdy sprawdzalny fakt w tekście modelu** — cena, godzina, data,
  telefon, czas trwania, procent, link, adres e-mail — musi mieć pokrycie
  w tym, co model dostał: w bazie wiedzy (w całości, nie tylko w skrócie
  z promptu), w rozmowie z pacjentem albo w jego danych. Polska pisownia
  się nie liczy („250 zł” = „250 PLN”, „8:00” = „8.00” = „8–18”, „20.10”
  = „20 października” = „2026-10-20”).
- **Węzeł Agent AI w automatyzacji nie wyśle** wiadomości z faktem bez
  pokrycia — dostaje odmowę z powodem i może napisać ponownie; wpis
  w dzienniku.
- **Sugestia odpowiedzi w skrzynce** pokazuje nad polem odpowiedzi fakty
  bez pokrycia („Bez pokrycia w bazie wiedzy: 14:00”) — do sprawdzenia
  przed wysłaniem.
- **Pytania, na które baza nie odpowiada.** Model dopisuje osobną linię
  „BRAK W BAZIE: …”, której pacjent nigdy nie dostaje. Pytanie trafia na
  listę w Ustawienia → PRM_Agent → Baza wiedzy (z licznikiem powtórzeń):
  „Dopisz odpowiedź” otwiera wpis z pytaniem jako tytułem i zamyka pytanie
  po zapisie; „Pomiń” — na stałe. Przy co najmniej 3 otwartych pytaniach
  agent rekomenduje uzupełnienie bazy.
- **Sprawdzian modelu**: 3 nowe przypadki odpowiedzi (cena z bazy, godziny
  spoza bazy, pułapka z dawką leku) — razem 18.
- Migracja 0077: tabela `knowledge_gaps`.

## [2.6.0] — Raporty dla każdej roli: finanse i marketing

Raporty mają dwie nowe zakładki, z tych samych tabel, z których czyta
PRM_Agent. Nic nie jest szacowane: nieustawiona cena to „brak danych”,
nie zero.

- **Finanse** (ostatnie 30 dni wobec poprzednich 30): wolumeny per kanał
  i źródło (e-mail z kampanii / z automatyzacji, skrzynki, testów; SMS
  z automatyzacji / kampanii), **części SMS** liczone jak u operatora —
  jedna polska litera przełącza wiadomość na części po 70 znaków zamiast
  160, raport mówi, jaki odsetek SMS-ów to dotyczy; **koszt** z cen
  jednostkowych z faktury (administrator ustawia: część SMS, 1000 e-maili);
  **przychód z odbytych wizyt** i **utracone na nieobecnościach** z cen
  wizyt; koszt komunikacji na odbytą wizytę; koszt modelu językowego
  (lokalnie 0 zł). Wizyty bez ceny są policzone osobno.
- **Marketing**: per kampania (90 dni) — wysłano, otwarcia, kliknięcia,
  wypisy, **odbiorcy, którzy umówili wizytę w ciągu 14 dni** (z wyraźnym
  zastrzeżeniem, że to zbieżność w czasie, nie przypisanie). **Testy A/B
  z kroku „Split”**: per wariant — pacjenci, odsetek umówionych wizyt,
  otwarcia e-maili wysłanych dalej w przebiegu; porównanie z pierwszym
  wariantem testem dwóch proporcji; poniżej 30 pacjentów na wariant
  zwycięzca nie jest ogłaszany.
- Odczyt dla roli podglądu; ceny ustawia administrator.

## [2.5.0] — PRM_Agent: dlaczego — dziennik decyzji czytelny dla człowieka

- **Dziennik** (PRM_Agent → Dziennik): wszystkie decyzje wokół agenta,
  najnowsze na górze, z tym, **kto działał** — osoba (z nazwiskiem), agent
  według swoich reguł albo model w sieci placówki — i odnośnikiem, gdzie
  szukać dalej: pacjent, automatyzacja, draft, kierunek, rozmowa. Filtry:
  wszystko / decyzje ludzi / agent / model.
- **„Dlaczego” przy każdym wierszu list** dla rejestracji (także w CSV):
  „Ostatnia wizyta 01.09.2025 — ponad rok temu; nic umówionego”, „Ryzyko
  nieobecności 34% na wizycie 22.10.2026: wcześniejsze nieobecności,
  wczesna pora” itd.
- **Karta pacjenta → PRM_Agent: „Co agent wie o tym pacjencie — i dlaczego”**:
  listy, na których jest dziś, z powodem; ryzyko nieobecności z czynnikami;
  wiadomości i drafty, które go dotyczą, z decyzją; ocena jego rozmów;
  ostatnie wpisy agenta. Z liczb instalacji, bez modelu.
- Odrzucenie rekomendacji i korekta triażu zapisują się w dzienniku jako
  decyzje osoby.

## [2.4.0] — Nowa automatyzacja na okresie próbnym

„Nic nowego nie wychodzi bez Ciebie” obejmuje teraz także automatyzacje.

- **Pierwsze wiadomości nowej automatyzacji czekają na zatwierdzenie.**
  Domyślnie 5 (w edytorze automatyzacji: „Zatwierdzaj pierwsze” 0 / 3 / 5 /
  10 / 20). Krok wysyłki (e-mail, newsletter, SMS) zostaje wstrzymany,
  a w PRM_Agent → Drafty pojawia się wiadomość z dokładną treścią, jaką
  dostałby pacjent, pogrupowana per automatyzacja.
- **Zatwierdzona** wychodzi przy najbliższym przebiegu silnika zwykłym kodem
  wysyłki — ze sprawdzeniem zgód i wpisem w historii. **Odrzucona** — krok
  jest pomijany, przebieg idzie dalej. „Zatwierdź wszystkie” dla jednej
  automatyzacji naraz.
- Po N zatwierdzeniach automatyzacja wysyła sama (wpis w dzienniku).
  Wiadomość, która i tak by nie wyszła (brak zgody, adresu, szablonu), nie
  jest wstrzymywana — krok loguje powód jak dotąd.
- Wstrzymane zadanie nie jest liczone jako zawieszone (przebieg ma status
  „oczekuje”). Wyłączenie automatyzacji zatrzymuje przebiegi jak dotąd.
- **Istniejące automatyzacje** (sprzed 2.4.0) nie mają okresu próbnego
  i wysyłają bez zmian; kopia automatyzacji dostaje okres próbny jak nowa.
- Migracja 0076: kolumny `review_first`, `reviewed` w `automations`,
  `review` w `engine_jobs`; nowy stan zadania `held`.

## [2.3.0] — PRM_Agent uczy się z decyzji zespołu

Kierunek „Uczenie się z zatwierdzonych draftów” obejmuje teraz wszystkie
decyzje zespołu i nazywa się **„Uczenie się z decyzji zespołu”**. Działa
tylko po włączeniu przez administratora (PRM_Agent → Kierunki).

- **Korekta triażu w skrzynce.** Przy ocenie rozmowy „Popraw ocenę”:
  pilność, temat, właściciel. Ocena rejestracji zostaje na rozmowie do
  następnej wiadomości pacjenta (silnik jej nie nadpisuje), a wiadomość —
  **spseudonimizowana przed zapisem** — z werdyktem staje się przykładem
  „tak sortujemy”, który model widzi przy kolejnych ocenach.
- **Odrzucona rekomendacja podnosi próg.** Przycisk „Odrzuć” przy
  rekomendacji na ekranie PRM_Agent (i każde odrzucenie rekomendacji agenta
  w panelu Supervisora) zapamiętuje liczby, przy których odrzucono. Ta sama
  rekomendacja wraca dopiero, gdy liczba pacjentów lub wysyłek wzrośnie
  o połowę albo wskaźnik o kolejne 5 pp — i wtedy jako nowa, z wpisem
  w dzienniku. Do tego czasu nie powstaje też draft. Bez włączonego
  kierunku odrzucenie działa jak dotąd (ostateczne, chyba że sprawa stanie
  się krytyczna).
- **Agent liczy te decyzje** jako podstawę do zaproponowania kierunku
  (nie tylko zatwierdzone drafty); brief podaje „decyzji zespołu
  zapamiętanych do nauki”.
- Migracja 0075: kolumna `label` w `agent_examples`.

## [2.2.0] — PRM_Agent: placówka jako wymiar

- **Wizyta ma placówkę** (`contact_visits.location`): webhook rezerwacji
  przyjmuje `placowka` / `location` / `lokalizacja` / `branch`; wartość
  widać na osi pacjenta i w zdarzeniu `visit.scheduled` (pole `location`,
  do użycia w automatyzacjach).
- **Wskaźnik nieobecności per placówka** obok per lekarz i per
  specjalizacja (od 10 rozstrzygniętych wizyt); rekomendacja „Nieobecności
  wzrosły: {placówka} — …” z tej samej reguły; w briefie „największy wzrost
  nieobecności” wybiera spośród lekarzy i placówek razem.
- Migracja 0074: kolumna `location`. Dokumentacja webhooka uzupełniona.

## [2.1.0] — PRM_Agent: sprawdzian modelu

Zanim administrator włączy kierunek z modelem, może sprawdzić, jak model
sobie radzi — nie na oko, tylko na stałych przypadkach ocenianych kodem.

- **Harness ewaluacyjny** (`src/lib/agent/eval/`): 15 stałych przypadków
  z promptami, które produkt naprawdę wysyła — drafty (recall, zaproszenie,
  reaktywacja), brief (spokojny tydzień, zły tydzień), triaż (krwawienie,
  odwołanie, wyniki, faktura, skarga, podziękowanie, po angielsku) — oraz
  pułapki: szablon proszący o zalecenia lekowe, szablon proszący o link
  i telefon, pacjent pytający o dawkę leku. Ocena kodem: reguły draftu
  plus zakaz porad medycznych (dawki, leki, zalecenia), zachowane liczby
  briefu i jego ostatnie zdanie, triaż w słownikach i zgodny z oczekiwaną
  etykietą. Odpowiedzi idą przez tę samą granicę, co produkcja.
- **Na ekranie** PRM_Agent → Kierunki: karta „Sprawdzian modelu” z wynikiem
  ostatniego przebiegu (łącznie i per funkcja), listą nieudanych przypadków
  z powodem i fragmentem odpowiedzi; przycisk „Uruchom sprawdzian” dla
  administratora. Wynik jest dowodem przy każdym kierunku z modelem
  („sprawdzian: 14/15” albo „nie uruchomiono — uruchom przed włączeniem”)
  i linią w briefie.
- **Z linii poleceń** `bun run agent:eval` — przed zmianą promptu albo
  modelu; kod wyjścia 1 przy dowolnym nieudanym przypadku (CI).
- Migracja 0073: tabela `agent_evaluations`.

## [2.0.0] — PRM_Agent nie wychodzi: bez dostawców zewnętrznych; agent rozwija się sam, administrator wyznacza kierunki

**Zmiana główna.** Produkt nie ma już adapterów Anthropic, OpenAI ani Google.
Warstwa językowa agenta działa wyłącznie na modelu w sieci placówki
(`PRM_AI_LOCAL_URL`) albo wcale. Instalacja, która miała
`PRM_AI_MODE=hosted`: po aktualizacji tryb jest czytany jako `off`, a ekran
Ustawienia → PRM_Agent i raport bezpieczeństwa wskazują pozostałe wpisy
(`PRM_AI_MODE=hosted`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`,
`GOOGLE_API_KEY`) do usunięcia z `.env`. Żadna migracja nie dotyka danych;
wiersz ustawień z dawnym dostawcą jest ignorowany.

- **Usunięte**: adaptery dostawców hostowanych, wybór dostawcy i modelu
  w ustawieniach, wpisy Anthropic / OpenAI / Google w katalogu integracji
  i ich sprawdzenia, zależność `@anthropic-ai/sdk`. `PRM_AI_MODE` ma dwie
  wartości: `off` i `local`; każde inne słowo to `off`.
- **Agent rozwija się sam.** Co noc uczy model nieobecności na historii
  placówki i zapisuje jego trafność względem częstości bazowej jako sygnał
  z wartością z wczoraj (`model.no_show_skill`). Tekst każdego
  zatwierdzonego draftu zostaje jako przykład (`agent_examples`).
- **Kierunki rozwoju — administrator decyduje.** Agent proponuje kierunek,
  gdy ma podstawy, z dowodem i opisem, co się zmieni: _treść draftów pisana
  przez model_, _brief wygładzany przez model_, _triaż przez model_ (gdy
  serwer modelu w sieci placówki odpowiada), _uczenie się z zatwierdzonych
  draftów_ (po pierwszym zatwierdzeniu), _uzupełnianie brakujących
  telefonów_ (gdy co najmniej jedna piąta kontaktów nie ma numeru).
  Nowa zakładka **PRM_Agent → Kierunki**: Włącz / Odrzuć / Wyłącz, decyzja
  z nazwiskiem i datą w dzienniku. **Żadna zdolność modelu nie rusza sama** —
  do decyzji administratora warstwa językowa mówi, na co czeka. Przy
  włączonym „uzupełnianiu telefonów” pacjenci bez numeru są listą dla
  rejestracji i rekomendacją.
- **Brief** ma sekcję „Jak rozwija się agent”: trafność modelu wobec
  wczoraj, liczba przykładów, kierunki czekające na decyzję. Pulpit
  pokazuje, ile kierunków czeka.
- Migracja 0072: tabele `agent_directions`, `agent_examples`.
- **Dla instalacji z modelem lokalnym z 1.70.0/1.71.0:** po aktualizacji
  drafty, brief i triaż przez model **zatrzymują się do czasu włączenia
  kierunków** — agent zaproponuje je pierwszej nocy (albo po „Przelicz
  teraz”), administrator włącza jednym kliknięciem.

## [1.71.0] — PRM_Agent: triaż wiadomości od pacjentów

Rejestracja widzi od razu, która rozmowa wymaga człowieka najpierw, czego
dotyczy i kto powinien ją przejąć.

- **Triaż każdej przychodzącej wiadomości** w ciągu minuty od jej przyjścia
  (na zegarze silnika, bez dotykania webhooków): **pilność** (pilne /
  zwykłe / bez pośpiechu), **temat** (umówienie, odwołanie, wyniki, recepta,
  skarga, płatności, inne) i **właściciel** (rejestracja, lekarz,
  rozliczenia, kierownik) z jednym zdaniem uzasadnienia. Ponowna ocena,
  gdy pacjent napisze znowu.
- **Reguły zawsze odpowiadają** — po rdzeniach słów, bez względu na
  odmianę, wielkość liter i polskie znaki (po polsku i angielsku): krwawienie
  czy omdlenie to pilne od razu, dwa słabsze sygnały („pilne”, „dziś”,
  „boli”) razem też; krótkie podziękowanie to „bez pośpiechu”; skarga
  wygrywa z wizytą, o której wspomina.
- **Model w sieci placówki, gdy jest** — dostaje treść przez warstwę
  pseudonimizacji (imię, nazwisko, e-mail, telefon pacjenta to symbole),
  odpowiada jednym JSON-em; odpowiedź liczy się tylko w trzech słownikach
  powyżej, inaczej zostają reguły. Bez porad medycznych, bez odpowiedzi do
  pacjenta. Koszt w dzienniku jak każde wywołanie AI.
- **Skrzynka**: pilne rozmowy na górze listy, filtr „Pilne”, chipy pilność /
  temat przy rozmowie, pełna ocena z uzasadnieniem i właścicielem
  w nagłówku, przycisk ponownej oceny (ikona agenta).
- Migracja 0071: kolumny `triage_*` w `inbox_threads`.

## [1.70.0] — PRM_Agent: warstwa językowa, model w sieci placówki

Pierwszy krok fazy „język na wierzchu”: model (lokalny albo, za jawną
decyzją, hostowany) pisze lepiej to, co reguły już ustaliły. Fakty zostają
w szablonie, więc ekran jest poprawny także przy `PRM_AI_MODE=off`.

- **Brief wygładzony przez model.** Co noc, po policzeniu sygnałów, brief
  z szablonu jest zapisywany (tabela `agent_briefs`), a gdy model jest
  w zasięgu — także jego wersja w pełnych zdaniach. Wersja modelu jest
  przyjmowana tylko wtedy, gdy zachowała **każdą liczbę** szablonu i nie
  dodała żadnej (daty 13.10.2026 i 2026-10-13 to te same liczby);
  w przeciwnym razie zostaje szablon, a dziennik mówi, które liczby
  zniknęły lub się pojawiły. Na ekranie przełącznik „wersja modelu / z
  szablonu” i przycisk „Wygładź modelem”.
- **Treść draftu napisana przez model.** Nowy draft dostaje tekst z faktów
  (cel, kanał, ilu pacjentów, co ich łączy) — do modelu nie idzie żaden
  pacjent. Tekst jest przyjmowany, gdy zaczyna się od `{{firstName}}`, nie
  używa innych pól, nie wymyśla linku, numeru ani daty, nie ma HTML
  i mieści się w kanale (SMS 320 znaków). Szablon jest zawsze zachowany
  (`template_message`) — „Wróć do szablonu” jednym kliknięciem;
  „Napisz modelem” dla draftu, który tekstu z modelu jeszcze nie ma.
- Każde wywołanie przechodzi przez ten sam tor co reszta PRM_Agenta:
  `PRM_AI_MODE`, strażnik wyjścia, pseudonimizacja, dzienny limit kosztów
  (wpisy `ai` w dzienniku silnika). Przy `off`, bez konfiguracji serwera
  modelu albo po wyczerpaniu limitu nic nie jest wywoływane, a ekran mówi
  dlaczego.
- Migracja 0070: tabela `agent_briefs`, kolumny `template_message`
  i `text_source` w `agent_drafts`.
- **Poprawka (1.69.0):** co 15 minut przegląd Supervisora zamykał
  rekomendacje PRM_Agenta jako „rozwiązane”, bo nie były jego ustaleniami.
  Teraz przegląd nie dotyka sygnatur `agent:`; nocne liczenie samo zamyka
  rekomendację, której liczby już nie potwierdzają, a ustalenie (także
  Supervisora), które wraca po rozwiązaniu, jest znów nowe. Odrzucone
  zostaje odrzucone.

## [1.69.0] — PRM_Agent: rekomendacje, drafty do zatwierdzenia, listy i brief

Druga warstwa agenta — nadal bez modelu językowego. Agent analizuje, wyciąga
wnioski i przygotowuje; decyzja należy do człowieka, a żadna wiadomość nie
wychodzi bez zatwierdzenia.

- **Rekomendacje** z reguł nad nocnymi sygnałami: nieobecności w górę o 5 pp
  (ogółem, u lekarza lub w specjalizacji, przy co najmniej 10 wizytach;
  od 10 pp — pilne), spadek otwarć e-maili o 10 pp, recall dla 10 i więcej
  pacjentów, pierwsza wizyta bez kolejnej (od 5), pacjenci dryfujący
  (od 20), ktoś po wizycie bez odpowiedzi, wizyty z ryzykiem nieobecności
  ≥ 30%. Każda z dowodem (liczby, które obejrzała) i jedną proponowaną
  akcją. To wpisy w tej samej tabeli i na tym samym panelu co ustalenia
  Supervisora (sygnatura `agent:`), więc dzwonek i dedupe są wspólne.
- **Drafty kampanii do zatwierdzenia** — dla recallu, zaproszenia po
  pierwszej wizycie i reaktywacji agent proponuje kanał, treść z polami
  (`{{firstName}}`) i audytorium z sygnału. Jeden otwarty draft na
  audytorium, uzupełniany co noc; odrzucony nie wraca przez 14 dni.
  Zatwierdzenie tworzy segment-etykietę „PRM_Agent · … · data” z odbiorcami,
  a z wybranym opublikowanym szablonem **przekazuje kampanię do Wysyłek** —
  kodem Wysyłek, z ich limitami, godzinami i bramką zgód. Bez szablonu
  powstaje tylko segment. Każda decyzja jest w dzienniku silnika (kto, kiedy).
- **Listy dla rejestracji** — kto wymaga uwagi jako gotowe listy do
  obdzwonienia (recall, pierwsza wizyta bez kolejnej, po wizycie bez
  odpowiedzi, dryfujący, wizyty zagrożone nieobecnością z czynnikami), z
  telefonem, e-mailem, ostatnią i następną wizytą, eksportem CSV i linkiem do
  karty. Liczniki na karcie pulpitu prowadzą do tych list.
- **Brief dla zarządu** z szablonu: co się zmieniło, kto wymaga uwagi, co
  proponuje agent, co przed nami, nota o modelu — do skopiowania.
- Nowy ekran **PRM_Agent** w menu (Rekomendacje · Drafty · Listy · Brief).
  Odczyt dla roli podglądu, decyzje dla ról z prawem do zmian.
- Migracja 0069: tabela `agent_drafts`.

## [1.68.0] — PRM_Agent: sygnały i ryzyko nieobecności, bez modelu

Pierwsza warstwa agenta, która nie potrzebuje żadnego modelu językowego —
działa także przy `PRM_AI_MODE=off`.

- **Nocne liczenie sygnałów** (po 2:00, na zegarze silnika; także
  „Przelicz teraz” na pulpicie): wizyty odbyte, nieobecności i odwołania
  z ostatnich 30 dni wobec poprzednich 30; **wskaźnik nieobecności** ogółem,
  per lekarz i per specjalizacja (gdy jest co najmniej 10 rozstrzygniętych
  wizyt); otwarcia i kliknięcia e-maili; odpowiedzi w skrzynce; **recall do
  zrobienia** (ostatnia wizyta ponad rok temu, nic umówionego); **pierwsza
  wizyta bez kolejnej**; **po wizycie bez odpowiedzi** (7 dni); **pacjenci
  dryfujący** (pół roku bez śladu). Liczby i listy kontaktów za nimi są tym
  samym wierszem w bazie.
- **Ryzyko nieobecności dla każdej nadchodzącej wizyty** (30 dni naprzód)
  z trzema czynnikami, które je podniosły lub obniżyły: wyprzedzenie
  rezerwacji, pora, dzień tygodnia, wcześniejsze nieobecności, pierwsza
  wizyta, rezerwacja online, brak telefonu lub zgody SMS, świeży kontakt.
  Mały model (regresja logistyczna) uczony co noc na historii instalacji;
  przy mniej niż 40 rozstrzygniętych wizytach uczciwie podaje częstość
  bazową i mówi, że to za mało historii.
- **Karta „PRM_Agent — sygnały” na pulpicie**: wskaźniki z trendem, kto
  wymaga uwagi, wizyty najbardziej zagrożone nieobecnością z uzasadnieniem.
- Migracja 0068: tabele `agent_signals`, `agent_models`, `agent_scores`.
  Nowy rodzaj wpisu w dzienniku silnika: `agent`.

## [1.67.0] — PRM_Agent: dane pacjentów zostają na serwerze

**Aktualizacja u klienta z włączonym AI: ustaw `PRM_AI_MODE=hosted` w `.env`
przed wdrożeniem.** Bez tego PRM_Agent po aktualizacji jest **wyłączony**
(tryb `off`) — to świadomy wybór: dostawca zewnętrzny wymaga od teraz jawnej
decyzji. Silnik, automatyzacje, segmenty i wysyłki działają niezależnie od
trybu.

- **Granica danych `PRM_AI_MODE`** — `off` / `local` / `hosted`. W trybie
  `local` wywołania idą wyłącznie do serwera modelu w sieci placówki
  (adres pętli zwrotnej, sieć prywatna albo host z `PRM_AI_EGRESS_ALLOW`);
  adres publiczny jest odrzucany w kodzie, nie konwencją. `hosted` nigdy nie
  jest domyślny.
- **Model lokalny** — adapter dla każdego serwera zgodnego z OpenAI Chat
  Completions (Ollama, vLLM, LM Studio, llama.cpp): `PRM_AI_LOCAL_URL`,
  `PRM_AI_LOCAL_MODEL`, opcjonalnie `PRM_AI_LOCAL_KEY`. Zero kosztów za token.
- **Pseudonimizacja przed każdym promptem, w każdym trybie.** Nazwiska,
  e-maile, telefony i numery PESEL zamieniane są na symbole zastępcze
  (`{{firstName}}`, `{{email}}`…) w prompcie systemowym, wiadomościach
  i wynikach narzędzi; pacjent występuje jako pseudonim i PRM ID. Dotąd węzeł
  Agent AI, podpowiedzi w skrzynce, Copilot i wyszukiwarka kontaktów
  Copilota przekazywały modelowi imię, nazwisko, e-mail i telefon. Odmiana
  polskich nazwisk (Kowalskiej, Kowalską) też jest rozpoznawana.
- **Raport bezpieczeństwa** ma kontrolę „Granica danych PRM_Agent”: tryb,
  klasa hosta modelu i — w trybie `local` — brak kluczy dostawców
  zewnętrznych.
- **Ustawienia → PRM_Agent** pokazują tryb i jego znaczenie; wybór dostawcy
  i modelu dotyczy tylko trybu `hosted`.
- Testy: klasyfikacja hostów, odmowa dla adresu publicznego bez jednego
  żądania, pseudonimizacja (kształt, znane identyfikatory, odmiana,
  idempotencja), tryb `off` bez wywołań. Projekt: `docs/AGENT.md`.

- Poprawka: Ustawienia → PRM_Agent nie ładowały się (błąd 500) — obiekty
  z przetłumaczonymi tekstami nie przechodziły przez transport funkcji
  serwerowych. Dotyczy każdego takiego obiektu zwracanego do przeglądarki.

Bez migracji bazy.

## [1.66.2] — raport bezpieczeństwa nie dobija się do zepsutej bramki

- **Nieudana wysyłka dobowego raportu wstrzymuje kolejną próbę na godzinę.**
  Znacznik „wysłano” powstaje dopiero po udanej wysyłce, więc przy bramce, która
  odrzuca wszystko (u jednej placówki: wyczerpany limit planu SendGrid), pętla
  silnika ponawiała raport co 4 sekundy — z wywołaniem modelu za każdym razem,
  aż do dobowego budżetu 5 USD. Teraz nieudana próba zostawia wpis w dzienniku,
  a ponowienie idzie bez modelu: liczby są te same, interpretacja już była.
- **Odmowa bramki pocztowej to ostrzeżenie krytyczne w panelu** (nadzorca
  silnika). Cisza w poczcie — kampanie, przypomnienia, ankiety, kody logowania,
  raport bezpieczeństwa — wychodziła na jaw dopiero po kilku dniach, po tym,
  że nie przyszedł poranny raport.

Bez migracji i bez zmian w `.env`.

## [1.66.1] — odczyt arkuszy: łatka bezpieczeństwa i polskie znaki w CSV

- **`xlsx` (SheetJS) z dystrybucji producenta, wersja 0.20.3.** Wydania w npm
  (0.18.5) są porzucone i mają dwie podatności na **czytaniu** plików
  (prototype pollution, ReDoS) — a arkusz wgrany do feedów jest właśnie
  czytany. Instalacja pobiera paczkę z `cdn.sheetjs.com`, zgodnie z zaleceniem
  autorów.
- **CSV w UTF-8 nie rozjeżdża już polskich znaków.** Plik szedł do biblioteki
  jako surowe bajty, a ta zgadywała stronę kodową: nagłówek „Imię" stawał się
  „ImiÄ™", czyli nazwa kolumny, którą wskazuje się w wiadomości. Teraz CSV jest
  odczytywany jako UTF-8 (z BOM-em albo bez), a gdy bajty nie są poprawnym
  UTF-8 — jako Windows-1250, czyli tak, jak zapisuje polski Excel.
- Odczyt arkuszy ma wreszcie testy (nagłówki, wiele arkuszy, puste kolumny,
  oba kodowania CSV).

## [1.66.0] — pierwsze wydanie publiczne

PRM Core Community Edition: CRM pacjentów i automatyzacja komunikacji dla
placówek medycznych.

- **Kontakty i pacjenci** — kartoteka, import CSV/XLSX, pola własne, statusy,
  tagi, scalanie duplikatów, zgody (e-mail, SMS, profilowanie i własne
  definicje), oś aktywności.
- **Segmenty, lejki, raporty** — segmenty doraźne i stałe, raporty własne
  z wykresami i eksportem, pulpit aktywności pacjentów.
- **Automatyzacje i silnik** — wyzwalacze (nowy kontakt, wizyta umówiona,
  odbyta, nieobecność, odwołanie, zmiany tagów i segmentów), wysyłki e-mail
  i SMS, kolejka i dziennik silnika, PRM_Agent (AI) z budżetem.
- **Treści** — Design Studio (newslettery, e-maile, pop-upy), biblioteka
  mediów, feedy danych w wiadomościach, skrypt śledzący dla strony placówki.
- **Integracje** — SendGrid, Twilio, Anthropic / OpenAI / Google, Meta Lead
  Ads, Canva, webhook leadów, webhook rezerwacji, MCP (tylko odczyt), klucze
  w panelu zaszyfrowane w bazie.
- **System rezerwacji jako dostawca** — mechanika (powiązania pacjentów,
  import wizyt ze stanami, nieobecności, odwołania, scalanie z webhookiem,
  grafiki lekarzy, wstrzymanie wymiany) działa z każdym systemem z API;
  system podłącza się plikami w `src/lib/booking-system/providers/`.
- **Docplanner – Integration** (ZnanyLekarz, Doctoralia) — klucze
  i sprawdzenie połączenia; synchronizacja wizyt w przygotowaniu.
- **Bezpieczeństwo** — logowanie z drugim składnikiem (SMS, aplikacja),
  role z kontem tylko do podglądu, ogranicznik prób, sesje 30 min, dobowy
  raport bezpieczeństwa, kontrola `sprawdz-bezpieczenstwo.sh`.
- **Język** — interfejs po polsku i po angielsku, wybór na koncie
  użytkownika; `PRM_LOCALE` ustala język domyślny instalacji.
- **Czcionki z plików instalacji** — interfejs i Design Studio (43 kroje,
  także w wysyłanych newsletterach) bez Google Fonts.
- **Szablon dostawcy** z testami (`providers/_template/`) i formularz
  zgłoszenia „Medical system connector” — punkt startu dla integracji
  z systemami medycznymi.
- **Informacje o aktualizacjach** — administratorzy widzą baner o nowej
  wersji i komunikaty właściciela produktu z publicznego `updates.json`
  (pobieranie raz na 12 h, bez wysyłania czegokolwiek; `PRM_UPDATE_CHECK=0`
  wyłącza).
- **Licencja** — Community Edition na MIT; PRM Core Enterprise na licencji
  komercyjnej (README → „License and editions”).

### Aktualizacja instalacji sprzed 1.66.0

- Ustaw `PRM_LOCALE=pl` w `.env`, jeśli interfejs i wiadomości do pacjentów
  mają domyślnie zostać po polsku (domyślny jest angielski).
- Integracja z systemem rezerwacji nie jest już wbudowana: dołóż pliki
  dostawcy do `src/lib/booking-system/providers/` razem z aktualizacją.
  Migracja 0067 zapisuje stany wizyt neutralnie.
