/**
 * What the demo shows off — the templates, automations and segments planted
 * by every reset. Pure data, so the tests can read the same definitions the
 * seed writes and the simulator reacts to.
 *
 * Chosen so a prospective client sees the product's strongest parts within
 * minutes: a lead welcomed and nudged until a visit is booked, reminders
 * with an SMS fallback, the no-show follow-up, NPS with a detractor alert and
 * a review request for promoters, recall per specialty, birthday and
 * win-back, an autumn vaccination campaign split A/B, and an AI Agent node
 * choosing how to recover an abandoned booking — each with a goal, so the
 * automation list shows live conversion.
 */
import type {
  AutomationEdge,
  AutomationGoal,
  AutomationGraph,
  AutomationNode,
} from "../automation-flow";
import type { SegmentDefinition, SegmentOperator } from "../segments/segment-definition";
import type { BuilderKind } from "../content-builder";

// ── templates ───────────────────────────────────────────────────────────────

export const merge = (field: string, label: string) =>
  `<span class="pf-merge" data-field="${field}">${label}</span>`;

export interface DemoTemplate {
  kind: BuilderKind;
  name: string;
  heading?: string;
  text?: string;
  button?: string;
  sms?: string;
}

const hi = merge("firstName", "Imię");

export const DEMO_TEMPLATES: DemoTemplate[] = [
  {
    kind: "email",
    name: "Powitanie leada",
    heading: "Dzień dobry!",
    text: `<p>Dzień dobry ${hi}, dziękujemy za zainteresowanie. Pierwszą konsultację umówisz online w dwie minuty — albo odpisz na tę wiadomość, a oddzwonimy.</p>`,
    button: "Umów konsultację",
  },
  {
    kind: "email",
    name: "Ankieta NPS po wizycie",
    heading: "Jak bardzo polecił(a)byś nas znajomym?",
    text: `<p>${hi}, dziękujemy za wizytę. Jedno kliknięcie w skali od 0 do 10 — i wiemy, co poprawić.</p>`,
    button: "Oceń wizytę",
  },
  {
    kind: "email",
    name: "Odwołana wizyta — nowy termin",
    heading: "Wizyta odwołana",
    text: `<p>${hi}, Twoja wizyta została odwołana. Wybierz nowy termin — wolne miejsca są już w tym tygodniu.</p>`,
    button: "Wybierz nowy termin",
  },
  {
    kind: "email",
    name: "Przypomnienie o wizycie",
    heading: "Przypominamy o wizycie",
    text: `<p>${hi}, czekamy na Ciebie w Przychodni Demo. Jeśli termin nie pasuje, zmienisz go jednym kliknięciem.</p>`,
    button: "Potwierdź albo zmień termin",
  },
  {
    kind: "email",
    name: "Nowy termin po nieobecności",
    heading: "Nie widzieliśmy się na wizycie",
    text: `<p>${hi}, nie udało się spotkać. Zarezerwowaliśmy dla Ciebie pierwszeństwo w tym tygodniu — wybierz dogodny termin.</p>`,
    button: "Wybierz nowy termin",
  },
  {
    kind: "email",
    name: "Przepraszamy — oddzwonimy",
    heading: "Przykro nam",
    text: `<p>${hi}, dziękujemy za szczerą ocenę. Kierownik placówki oddzwoni do Ciebie w ciągu jednego dnia roboczego.</p>`,
    button: "Napisz, co poszło nie tak",
  },
  {
    kind: "email",
    name: "Prośba o opinię",
    heading: "Dziękujemy za wysoką ocenę!",
    text: `<p>${hi}, cieszymy się, że wizyta się udała. Czy zostawisz kilka słów opinii? To pomaga innym pacjentom wybrać lekarza.</p>`,
    button: "Dodaj opinię",
  },
  {
    kind: "email",
    name: "Recall — kontrola kardiologiczna",
    heading: "Minął rok od kontroli serca",
    text: `<p>${hi}, od ostatniej konsultacji kardiologicznej minął rok. Kontrola raz w roku to najprostszy sposób, by nic nie umknęło.</p>`,
    button: "Umów kontrolę",
  },
  {
    kind: "email",
    name: "Recall — kontrola dermatologiczna",
    heading: "Czas na kontrolę skóry",
    text: `<p>${hi}, minął rok od wizyty u dermatologa. Umów przegląd znamion przed sezonem.</p>`,
    button: "Umów kontrolę",
  },
  {
    kind: "email",
    name: "Życzenia urodzinowe",
    heading: "Wszystkiego najlepszego!",
    text: `<p>${hi}, zdrowia przede wszystkim! W tym miesiącu pakiet profilaktyczny kupisz 15% taniej.</p>`,
    button: "Zobacz pakiet",
  },
  {
    kind: "email",
    name: "Wracamy do Ciebie",
    heading: "Dawno się nie widzieliśmy",
    text: `<p>${hi}, minęło półtora roku od ostatniej wizyty. Mamy nowych specjalistów i krótsze terminy — może czas na przegląd zdrowia?</p>`,
    button: "Sprawdź terminy",
  },
  {
    kind: "email",
    name: "Szczepienie — wariant A: ochrona na sezon",
    heading: "Grypa wraca co jesień",
    text: `<p>${hi}, szczepienie przeciw grypie najlepiej zrobić przed szczytem zachorowań. Chroni Ciebie i bliskich przez cały sezon.</p>`,
    button: "Umów szczepienie",
  },
  {
    kind: "email",
    name: "Szczepienie — wariant B: 15 minut bez kolejki",
    heading: "Szczepienie w 15 minut",
    text: `<p>${hi}, zarezerwuj godzinę — szczepienie bez kolejki zajmie kwadrans, także w sobotę.</p>`,
    button: "Wybierz godzinę",
  },
  {
    kind: "email",
    name: "Newsletter — profilaktyka 40+",
    heading: "Jesienna profilaktyka",
    text: `<p>${hi}, po czterdziestce raz w roku warto sprawdzić serce, ciśnienie i podstawowe badania krwi. Pakiet 40+ to jedna wizyta i komplet wyników.</p>`,
    button: "Zobacz pakiet 40+",
  },
  {
    kind: "email",
    name: "Dokończ rezerwację",
    heading: "Twoja rezerwacja czeka",
    text: `<p>${hi}, rezerwacja nie została dokończona. Termin trzymamy jeszcze przez godzinę.</p>`,
    button: "Dokończ rezerwację",
  },
  {
    kind: "sms",
    name: "Potwierdzenie wizyty (SMS)",
    sms: "Dzień dobry {{firstName}}, potwierdzamy rezerwację wizyty w Przychodni Demo. Odpisz TAK, jeśli będziesz.",
  },
  {
    kind: "sms",
    name: "Przypomnienie o wizycie (SMS)",
    sms: "{{firstName}}, przypominamy o wizycie w Przychodni Demo. Zmiana terminu: odpisz ZMIEŃ.",
  },
  {
    kind: "sms",
    name: "Zaproszenie na konsultację (SMS)",
    sms: "{{firstName}}, pierwsza konsultacja w Przychodni Demo czeka. Odpisz, a oddzwonimy z terminem.",
  },
  {
    kind: "sms",
    name: "Nieobecność (SMS)",
    sms: "{{firstName}}, nie widzieliśmy się dziś na wizycie. Odpisz, a znajdziemy nowy termin.",
  },
  {
    kind: "sms",
    name: "Dokończ rezerwację (SMS)",
    sms: "{{firstName}}, Twoja rezerwacja w Przychodni Demo nie została dokończona. Odpisz, pomożemy.",
  },
];

// ── automations ─────────────────────────────────────────────────────────────

let seq = 0;
const nid = (p: string) => `${p}-demo-${++seq}`;

/** A node at a grid position — column left to right, row top to bottom — so branches read well. */
function node(
  kind: AutomationNode["kind"],
  col: number,
  row: number,
  extra: Partial<AutomationNode> = {},
): AutomationNode {
  return { id: nid(kind), kind, position: { x: 40 + col * 280, y: 60 + row * 150 }, ...extra };
}

function edge(source: AutomationNode, target: AutomationNode, handle = "out"): AutomationEdge {
  return { id: nid("edge"), source: source.id, target: target.id, sourceHandle: handle };
}

const trigger = (col: number, key: string, config: Record<string, string> = {}) =>
  node("trigger", col, 1, { key, config });
const action = (col: number, row: number, key: string, config: Record<string, string> = {}) =>
  node("action", col, row, { key, config });

/** A straight line along row 1: each node to the next through its single output. */
function line(...nodes: AutomationNode[]): AutomationGraph {
  return { nodes, edges: nodes.slice(1).map((n, i) => edge(nodes[i], n)) };
}

const ADMIN = { sendMode: "Administracyjny" };

export interface DemoAutomation {
  id: string;
  name: string;
  active: boolean;
  flow: AutomationGraph;
  goal: AutomationGoal | null;
  /** "ignore": an administrative message whose value is its timing goes out at any hour. */
  quietHours: "respect" | "ignore";
  reentry: "always" | "never" | "after";
  /** How seeded history fills this automation — see history.server.ts. */
  history: { runs: number; conversion: number } | null;
}

/** The split node's variants in the vaccination campaign — the simulator books by them. */
export const VACCINATION_VARIANTS = { a: "A: ochrona na sezon", b: "B: 15 minut bez kolejki" };
export const VACCINATION_TAG = "kampania-szczepienia-jesien";
export const ABANDONED_TAG = "porzucona-rezerwacja";
export const LEAD_48H_TAG = "lead-bez-wizyty-48h";
export const DETRACTOR_TAG = "nps-krytyk";
export const PROMOTER_TAG = "nps-promotor";
export const VIP_TAG = "vip";
export const NEW_PATIENT_TAG = "nowy-pacjent";
/** The custom contact field the survey writes the 0–10 score into. */
export const NPS_FIELD = "custom_nps";

export function demoAutomations(): DemoAutomation[] {
  seq = 0;
  const out: DemoAutomation[] = [];
  const add = (a: Omit<DemoAutomation, "quietHours" | "reentry"> & Partial<DemoAutomation>) =>
    out.push({ quietHours: "respect", reentry: "always", ...a });

  // 1. Lead welcome: e-mail, wait two days for a booking; none → SMS and a tag
  //    that puts the lead on the "no visit after 48 h" segment.
  {
    const t0 = trigger(0, "contact_created", { status: "lead" });
    const mail = action(1, 1, "send_email", {
      template: "Powitanie leada",
      subject: "Witamy — umów pierwszą konsultację",
    });
    const wait = node("wait", 2, 1, {
      key: "visit_scheduled",
      amount: 2,
      unit: "days",
      config: {},
    });
    const booked = action(3, 0, "change_tags", { mode: "Dodaj", tag: "lead-umówiony" });
    const sms = action(3, 2, "send_sms", { template: "Zaproszenie na konsultację (SMS)" });
    const tag = action(4, 2, "change_tags", { mode: "Dodaj", tag: LEAD_48H_TAG });
    add({
      id: "demo-auto-welcome",
      name: "Powitanie nowego leada",
      active: true,
      flow: {
        nodes: [t0, mail, wait, booked, sms, tag],
        edges: [
          edge(t0, mail),
          edge(mail, wait),
          edge(wait, booked, "event"),
          edge(wait, sms, "timeout"),
          edge(sms, tag),
        ],
      },
      goal: { key: "visit_scheduled", days: 14, exit: true },
      reentry: "never",
      history: { runs: 140, conversion: 0.31 },
    });
  }

  // 2. Visit reminder: e-mail at booking, an SMS if it is not opened in 2 h.
  add({
    id: "demo-auto-confirm",
    name: "Przypomnienie o wizycie — e-mail, potem SMS",
    active: true,
    flow: line(
      trigger(0, "visit_scheduled"),
      node("fallback", 1, 1, {
        amount: 2,
        unit: "hours",
        config: {
          emailTemplate: "Przypomnienie o wizycie",
          subject: "Przypominamy o wizycie",
          smsTemplate: "Przypomnienie o wizycie (SMS)",
          ...ADMIN,
        },
      }),
    ),
    goal: { key: "visit_completed", days: 30, exit: false },
    quietHours: "ignore",
    history: { runs: 220, conversion: 0.86 },
  });

  // 3. No-show: an SMS at once, an e-mail offering a new date, a tag for the list.
  add({
    id: "demo-auto-noshow",
    name: "Nieobecność — nowy termin",
    active: true,
    flow: line(
      trigger(0, "visit_no_show"),
      action(1, 1, "send_sms", { template: "Nieobecność (SMS)", ...ADMIN }),
      node("delay", 2, 1, { amount: 30, unit: "minutes" }),
      action(3, 1, "send_email", {
        template: "Nowy termin po nieobecności",
        subject: "Wybierz nowy termin",
        ...ADMIN,
      }),
      action(4, 1, "change_tags", { mode: "Dodaj", tag: "nieobecność" }),
    ),
    goal: { key: "visit_scheduled", days: 14, exit: true },
    quietHours: "ignore",
    history: { runs: 46, conversion: 0.41 },
  });

  // 4. Cancellation: offer another date.
  add({
    id: "demo-auto-cancel",
    name: "Odwołana wizyta",
    active: true,
    flow: line(
      trigger(0, "visit_cancelled"),
      action(1, 1, "send_email", {
        template: "Odwołana wizyta — nowy termin",
        subject: "Wybierz nowy termin",
        ...ADMIN,
      }),
    ),
    goal: { key: "visit_scheduled", days: 14, exit: true },
    history: { runs: 24, conversion: 0.46 },
  });

  // 5. NPS after the visit.
  add({
    id: "demo-auto-survey",
    name: "Ankieta NPS po wizycie",
    active: true,
    flow: line(
      trigger(0, "visit_completed"),
      node("delay", 1, 1, { amount: 10, unit: "minutes" }),
      action(2, 1, "send_email", {
        template: "Ankieta NPS po wizycie",
        subject: "Jak oceniasz wizytę?",
        ...ADMIN,
      }),
    ),
    goal: { key: "survey_submitted", days: 7, exit: true },
    history: { runs: 260, conversion: 0.38 },
  });

  // 6. NPS answer: detractors get an apology and land on the alert segment,
  //    promoters get a review request, the rest nothing.
  {
    const t0 = trigger(0, "survey_submitted");
    const path = node("path", 1, 1, {
      config: { label: "Ocena NPS" },
      branches: [
        {
          id: "detractor",
          label: "Krytyk (0–6)",
          match: "all",
          filters: [
            {
              key: "field_value",
              config: { field: NPS_FIELD, operator: "mniejsze niż", value: "7" },
            },
          ],
        },
        {
          id: "promoter",
          label: "Promotor (9–10)",
          match: "all",
          filters: [
            {
              key: "field_value",
              config: { field: NPS_FIELD, operator: "większe niż", value: "8" },
            },
          ],
        },
        { id: "passive", label: "Pozostali", match: "all", filters: [] },
      ],
    });
    const tagBad = action(2, 0, "change_tags", { mode: "Dodaj", tag: DETRACTOR_TAG });
    const sorry = action(3, 0, "send_email", {
      template: "Przepraszamy — oddzwonimy",
      subject: "Przykro nam — oddzwonimy",
      ...ADMIN,
    });
    const tagGood = action(2, 1, "change_tags", { mode: "Dodaj", tag: PROMOTER_TAG });
    const review = action(3, 1, "send_email", {
      template: "Prośba o opinię",
      subject: "Dziękujemy! Zostawisz opinię?",
    });
    const end = action(2, 2, "end_process");
    add({
      id: "demo-auto-nps-branch",
      name: "NPS — alert dla krytyków, opinia od promotorów",
      active: true,
      flow: {
        nodes: [t0, path, tagBad, sorry, tagGood, review, end],
        edges: [
          edge(t0, path),
          edge(path, tagBad, "detractor"),
          edge(tagBad, sorry),
          edge(path, tagGood, "promoter"),
          edge(tagGood, review),
          edge(path, end, "passive"),
        ],
      },
      goal: null,
      history: null,
    });
  }

  // 7–8. Recall per specialty, a year after the last visit, nothing booked.
  for (const [id, name, service, template] of [
    [
      "demo-auto-recall-cardio",
      "Recall — kardiologia po roku",
      "kardiolog",
      "Recall — kontrola kardiologiczna",
    ],
    [
      "demo-auto-recall-derm",
      "Recall — dermatologia po roku",
      "dermatolog",
      "Recall — kontrola dermatologiczna",
    ],
  ] as const) {
    add({
      id,
      name,
      active: true,
      flow: line(
        trigger(0, "visit_months_ago", { months: "12", service, booked: "tak", overdue: "nie" }),
        action(1, 1, "send_email", { template, subject: "Czas na kontrolę" }),
      ),
      goal: { key: "visit_scheduled", config: { service }, days: 30, exit: true },
      history: { runs: id.endsWith("cardio") ? 58 : 34, conversion: 0.22 },
    });
  }

  // 9. Birthday (from a valid PESEL — the demo's PESELs are deliberately
  //    invalid, so only the seeded history shows it working).
  add({
    id: "demo-auto-birthday",
    name: "Urodziny — życzenia i pakiet 40+",
    active: true,
    flow: line(
      trigger(0, "birthday"),
      action(1, 1, "send_email", {
        template: "Życzenia urodzinowe",
        subject: "Wszystkiego najlepszego!",
      }),
    ),
    goal: { key: "visit_scheduled", days: 30, exit: true },
    history: { runs: 41, conversion: 0.12 },
  });

  // 10. Win-back after 18 months.
  add({
    id: "demo-auto-winback",
    name: "Win-back po 18 miesiącach",
    active: true,
    flow: line(
      trigger(0, "visit_months_ago", { months: "18", booked: "tak", overdue: "nie" }),
      action(1, 1, "send_email", {
        template: "Wracamy do Ciebie",
        subject: "Dawno się nie widzieliśmy",
      }),
    ),
    goal: { key: "visit_scheduled", days: 30, exit: true },
    history: { runs: 52, conversion: 0.15 },
  });

  // 11. Autumn vaccination campaign: patients tagged for it are split 50/50
  //     between two e-mails; the goal is a vaccination booked within 14 days.
  {
    const t0 = trigger(0, "tag_added", { tag: VACCINATION_TAG });
    const split = node("split", 1, 1, {
      config: { label: "Test A/B: treść e-maila" },
      variants: [
        { id: "a", label: VACCINATION_VARIANTS.a, weight: 50 },
        { id: "b", label: VACCINATION_VARIANTS.b, weight: 50 },
      ],
    });
    const mailA = action(2, 0, "send_email", {
      template: "Szczepienie — wariant A: ochrona na sezon",
      subject: "Grypa wraca co jesień — zaszczep się",
    });
    const mailB = action(2, 2, "send_email", {
      template: "Szczepienie — wariant B: 15 minut bez kolejki",
      subject: "Szczepienie w 15 minut, bez kolejki",
    });
    add({
      id: "demo-auto-vaccination",
      name: "Szczepienia jesień — test A/B",
      active: true,
      flow: {
        nodes: [t0, split, mailA, mailB],
        edges: [edge(t0, split), edge(split, mailA, "a"), edge(split, mailB, "b")],
      },
      goal: { key: "visit_scheduled", config: { service: "szczepienie" }, days: 14, exit: true },
      reentry: "never",
      history: { runs: 180, conversion: 0.2 },
    });
  }

  // 12. Abandoned booking: the AI Agent node reads the patient and picks the
  //     way back — a call from the front desk, an e-mail or an SMS. Without
  //     a model (PRM_AI_MODE=off) it takes the first path, and says so.
  {
    const t0 = trigger(0, "tag_added", { tag: ABANDONED_TAG });
    const ai = node("aiAgent", 1, 1, {
      goal: "Odzyskaj porzuconą rezerwację: wybierz kanał, na który ten pacjent najchętniej odpowie.",
      paths: [
        { id: "phone", label: "Telefon z rejestracji" },
        { id: "email", label: "E-mail z linkiem" },
        { id: "sms", label: "SMS" },
      ],
      config: {},
    });
    const call = action(2, 0, "change_tags", { mode: "Dodaj", tag: "do-telefonu" });
    const mail = action(2, 1, "send_email", {
      template: "Dokończ rezerwację",
      subject: "Twoja rezerwacja czeka",
    });
    const sms = action(2, 2, "send_sms", { template: "Dokończ rezerwację (SMS)" });
    add({
      id: "demo-auto-abandoned",
      name: "Porzucona rezerwacja — Agent AI wybiera kanał",
      active: true,
      flow: {
        nodes: [t0, ai, call, mail, sms],
        edges: [
          edge(t0, ai),
          edge(ai, call, "phone"),
          edge(ai, mail, "email"),
          edge(ai, sms, "sms"),
        ],
      },
      goal: { key: "visit_scheduled", days: 7, exit: true },
      history: { runs: 38, conversion: 0.34 },
    });
  }

  return out;
}

// ── segments ────────────────────────────────────────────────────────────────

interface Cond {
  field: string;
  operator: SegmentOperator;
  value?: string;
  days?: number;
}

const def = (...conds: Cond[]): SegmentDefinition => ({
  match: "all",
  groups: [
    {
      id: "g1",
      match: "all",
      conditions: conds.map((c, i) => ({
        id: `c${i + 1}`,
        field: c.field,
        operator: c.operator,
        value: c.value ?? "",
        ...(c.days ? { days: c.days } : {}),
      })),
    },
  ],
});

export interface DemoSegment {
  id: string;
  name: string;
  description: string;
  definition: SegmentDefinition;
}

export const DEMO_SEGMENTS: DemoSegment[] = [
  {
    id: "demo-seg-new",
    name: "Nowi pacjenci (30 dni)",
    description: "Pierwsza rezerwacja w ostatnich 30 dniach.",
    definition: def(
      { field: "tag", operator: "equals", value: NEW_PATIENT_TAG },
      { field: "event:visit_booked", operator: "occurred", days: 30 },
    ),
  },
  {
    id: "demo-seg-cardio-recall",
    name: "Kardiologia — recall (12+ mies. bez wizyty)",
    description: "Byli u kardiologa, ale od roku nie mają żadnej rezerwacji.",
    definition: def(
      { field: "event:visit_specialization", operator: "occurred", value: "Kardiologia" },
      { field: "event:visit_booked", operator: "not_occurred", days: 365 },
    ),
  },
  {
    id: "demo-seg-noshow-risk",
    name: "Wysokie ryzyko nieobecności",
    description: "Nie przyszli w ostatnim roku, a mają umówioną kolejną wizytę.",
    definition: def(
      { field: "event:visit_status", operator: "occurred", value: "no_show", days: 365 },
      { field: "event:visit_status", operator: "occurred", value: "upcoming" },
    ),
  },
  {
    id: "demo-seg-leads-48h",
    name: "Leady bez wizyty po 48 h",
    description: "Powitanie nie zadziałało — czas na telefon z rejestracji.",
    definition: def(
      { field: "attr:status", operator: "equals", value: "lead" },
      { field: "tag", operator: "equals", value: LEAD_48H_TAG },
    ),
  },
  {
    id: "demo-seg-vip",
    name: "VIP (5+ wizyt lub 1500 zł+)",
    description: "Tag nadawany przy synchronizacji historii z systemu rezerwacji.",
    definition: def({ field: "tag", operator: "equals", value: VIP_TAG }),
  },
  {
    id: "demo-seg-abandoned",
    name: "Porzucone rezerwacje",
    description: "Zaczęli rezerwację online i jej nie dokończyli.",
    definition: def(
      { field: "tag", operator: "equals", value: ABANDONED_TAG },
      { field: "event:visit_booked", operator: "not_occurred", days: 7 },
    ),
  },
  {
    id: "demo-seg-40plus",
    name: "Profilaktyka 40+",
    description: "Pacjenci po czterdziestce bez pakietu profilaktycznego w tym roku.",
    definition: def(
      { field: "tag", operator: "equals", value: "40+" },
      {
        field: "event:visit_booked",
        operator: "not_occurred",
        value: "Pakiet profilaktyczny",
        days: 365,
      },
    ),
  },
  {
    id: "demo-seg-flu",
    name: "Szczepienia sezonowe",
    description: "Szczepieni w poprzednim sezonie, w tym jeszcze nie.",
    definition: def(
      { field: "event:visit_booked", operator: "occurred", value: "Szczepienie", days: 450 },
      { field: "event:visit_booked", operator: "not_occurred", value: "Szczepienie", days: 120 },
    ),
  },
  {
    id: "demo-seg-paediatrics",
    name: "Rodzice — pediatria",
    description: "Rodzice małych pacjentów: wizyty pediatryczne w ostatnich dwóch latach.",
    definition: def({
      field: "event:visit_specialization",
      operator: "occurred",
      value: "Pediatria",
      days: 730,
    }),
  },
  {
    id: "demo-seg-unhappy",
    name: "Niezadowoleni (NPS ≤ 6)",
    description: "Ocenili wizytę na 6 lub mniej — alert dla kierownika placówki.",
    definition: def({ field: "tag", operator: "equals", value: DETRACTOR_TAG }),
  },
  {
    id: "demo-seg-facebook",
    name: "Leady z Facebook Ads",
    description: "Pozyskani z formularzy reklam na Facebooku.",
    definition: def({ field: "attr:source", operator: "equals", value: "Facebook Ads" }),
  },
];
