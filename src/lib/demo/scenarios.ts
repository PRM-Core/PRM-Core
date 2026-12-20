/**
 * What the demo shows off — the templates, automations and segments planted
 * by every reset. Pure data, so the tests can read the same definitions the
 * seed writes and the simulator reacts to.
 *
 * Chosen so a prospective client sees the product's strongest parts within
 * minutes: a lead welcomed and nudged until a visit is booked, reminders
 * with an SMS fallback, the no-show follow-up, NPS with a detractor alert and
 * a review request for promoters, recall per specialty, birthday and
 * win-back, an autumn vaccination campaign split A/B, an AI Agent node
 * choosing how to recover an abandoned booking — each with a goal, so the
 * automation list shows live conversion — and an AI Agent node that answers
 * a patient's message from the knowledge base or hands it on.
 */
import type {
  AutomationEdge,
  AutomationGoal,
  AutomationGraph,
  AutomationNode,
} from "../automation-flow";
import type { SegmentDefinition, SegmentOperator } from "../segments/segment-definition";
import type { BuilderKind } from "../content-builder";
import { demoText } from "./language";
import { SPECIALTY } from "./synthetic";

/** The clinic's name — in the sender, the templates and the knowledge base. */
export const CLINIC = demoText("Przychodnia Demo", "Demo Clinic");

/** Where the templates' buttons lead — a reserved domain, so nothing is ever opened for real. */
export const BOOK_URL = demoText("https://example.test/umow-wizyte", "https://example.test/book");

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

const hi = merge("firstName", demoText("Imię", "First name"));

/** Template names — the automations, the history and the simulator find a template by its name. */
export const TPL = {
  leadWelcome: demoText("Powitanie leada", "Lead welcome"),
  npsSurvey: demoText("Ankieta NPS po wizycie", "Post-visit NPS survey"),
  cancelled: demoText("Odwołana wizyta — nowy termin", "Cancelled visit — new date"),
  reminder: demoText("Przypomnienie o wizycie", "Visit reminder"),
  noShow: demoText("Nowy termin po nieobecności", "New date after a no-show"),
  apology: demoText("Przepraszamy — oddzwonimy", "We're sorry — we'll call you"),
  review: demoText("Prośba o opinię", "Review request"),
  recallCardio: demoText("Recall — kontrola kardiologiczna", "Recall — cardiology check-up"),
  recallDerm: demoText("Recall — kontrola dermatologiczna", "Recall — skin check-up"),
  birthday: demoText("Życzenia urodzinowe", "Birthday wishes"),
  winBack: demoText("Wracamy do Ciebie", "We'd love to see you again"),
  fluA: demoText(
    "Szczepienie — wariant A: ochrona na sezon",
    "Flu shot — variant A: protected all season",
  ),
  fluB: demoText(
    "Szczepienie — wariant B: 15 minut bez kolejki",
    "Flu shot — variant B: 15 minutes, no waiting",
  ),
  newsletter40: demoText("Newsletter — profilaktyka 40+", "Newsletter — 40+ prevention"),
  finishBooking: demoText("Dokończ rezerwację", "Finish your booking"),
  confirmSms: demoText("Potwierdzenie wizyty (SMS)", "Visit confirmation (SMS)"),
  reminderSms: demoText("Przypomnienie o wizycie (SMS)", "Visit reminder (SMS)"),
  inviteSms: demoText("Zaproszenie na konsultację (SMS)", "Consultation invitation (SMS)"),
  noShowSms: demoText("Nieobecność (SMS)", "No-show (SMS)"),
  finishBookingSms: demoText("Dokończ rezerwację (SMS)", "Finish your booking (SMS)"),
};

export const DEMO_TEMPLATES: DemoTemplate[] = [
  {
    kind: "email",
    name: TPL.leadWelcome,
    heading: demoText("Dzień dobry!", "Hello!"),
    text: demoText(
      `<p>Dzień dobry ${hi}, dziękujemy za zainteresowanie. Pierwszą konsultację umówisz online w dwie minuty — albo odpisz na tę wiadomość, a oddzwonimy.</p>`,
      `<p>Hello ${hi}, thank you for your interest. You can book your first consultation online in two minutes — or reply to this message and we will call you back.</p>`,
    ),
    button: demoText("Umów konsultację", "Book a consultation"),
  },
  {
    kind: "email",
    name: TPL.npsSurvey,
    heading: demoText(
      "Jak bardzo polecił(a)byś nas znajomym?",
      "How likely are you to recommend us to a friend?",
    ),
    text: demoText(
      `<p>${hi}, dziękujemy za wizytę. Jedno kliknięcie w skali od 0 do 10 — i wiemy, co poprawić.</p>`,
      `<p>${hi}, thank you for your visit. One click on a scale from 0 to 10 — and we know what to improve.</p>`,
    ),
    button: demoText("Oceń wizytę", "Rate your visit"),
  },
  {
    kind: "email",
    name: TPL.cancelled,
    heading: demoText("Wizyta odwołana", "Your visit was cancelled"),
    text: demoText(
      `<p>${hi}, Twoja wizyta została odwołana. Wybierz nowy termin — wolne miejsca są już w tym tygodniu.</p>`,
      `<p>${hi}, your visit has been cancelled. Choose a new date — there are free slots as soon as this week.</p>`,
    ),
    button: demoText("Wybierz nowy termin", "Choose a new date"),
  },
  {
    kind: "email",
    name: TPL.reminder,
    heading: demoText("Przypominamy o wizycie", "A reminder about your visit"),
    text: demoText(
      `<p>${hi}, czekamy na Ciebie w Przychodni Demo. Jeśli termin nie pasuje, zmienisz go jednym kliknięciem.</p>`,
      `<p>${hi}, we look forward to seeing you at Demo Clinic. If the time does not suit you, change it with one click.</p>`,
    ),
    button: demoText("Potwierdź albo zmień termin", "Confirm or change the time"),
  },
  {
    kind: "email",
    name: TPL.noShow,
    heading: demoText("Nie widzieliśmy się na wizycie", "We missed you at your visit"),
    text: demoText(
      `<p>${hi}, nie udało się spotkać. Zarezerwowaliśmy dla Ciebie pierwszeństwo w tym tygodniu — wybierz dogodny termin.</p>`,
      `<p>${hi}, we did not get to see you. We have kept you a priority slot this week — choose a time that suits you.</p>`,
    ),
    button: demoText("Wybierz nowy termin", "Choose a new date"),
  },
  {
    kind: "email",
    name: TPL.apology,
    heading: demoText("Przykro nam", "We're sorry"),
    text: demoText(
      `<p>${hi}, dziękujemy za szczerą ocenę. Kierownik placówki oddzwoni do Ciebie w ciągu jednego dnia roboczego.</p>`,
      `<p>${hi}, thank you for your honest rating. The clinic manager will call you back within one working day.</p>`,
    ),
    button: demoText("Napisz, co poszło nie tak", "Tell us what went wrong"),
  },
  {
    kind: "email",
    name: TPL.review,
    heading: demoText("Dziękujemy za wysoką ocenę!", "Thank you for the high rating!"),
    text: demoText(
      `<p>${hi}, cieszymy się, że wizyta się udała. Czy zostawisz kilka słów opinii? To pomaga innym pacjentom wybrać lekarza.</p>`,
      `<p>${hi}, we are glad your visit went well. Would you leave a few words in a review? It helps other patients choose a doctor.</p>`,
    ),
    button: demoText("Dodaj opinię", "Write a review"),
  },
  {
    kind: "email",
    name: TPL.recallCardio,
    heading: demoText("Minął rok od kontroli serca", "A year since your heart check-up"),
    text: demoText(
      `<p>${hi}, od ostatniej konsultacji kardiologicznej minął rok. Kontrola raz w roku to najprostszy sposób, by nic nie umknęło.</p>`,
      `<p>${hi}, it has been a year since your last cardiology consultation. A yearly check-up is the simplest way to make sure nothing slips by.</p>`,
    ),
    button: demoText("Umów kontrolę", "Book a check-up"),
  },
  {
    kind: "email",
    name: TPL.recallDerm,
    heading: demoText("Czas na kontrolę skóry", "Time for a skin check-up"),
    text: demoText(
      `<p>${hi}, minął rok od wizyty u dermatologa. Umów przegląd znamion przed sezonem.</p>`,
      `<p>${hi}, it has been a year since you saw the dermatologist. Book a mole check before the summer.</p>`,
    ),
    button: demoText("Umów kontrolę", "Book a check-up"),
  },
  {
    kind: "email",
    name: TPL.birthday,
    heading: demoText("Wszystkiego najlepszego!", "Happy birthday!"),
    text: demoText(
      `<p>${hi}, zdrowia przede wszystkim! W tym miesiącu pakiet profilaktyczny kupisz 15% taniej.</p>`,
      `<p>${hi}, good health above all! This month the preventive package is 15% off.</p>`,
    ),
    button: demoText("Zobacz pakiet", "See the package"),
  },
  {
    kind: "email",
    name: TPL.winBack,
    heading: demoText("Dawno się nie widzieliśmy", "It's been a while"),
    text: demoText(
      `<p>${hi}, minęło półtora roku od ostatniej wizyty. Mamy nowych specjalistów i krótsze terminy — może czas na przegląd zdrowia?</p>`,
      `<p>${hi}, it has been a year and a half since your last visit. We have new specialists and shorter waiting times — perhaps it is time for a health check?</p>`,
    ),
    button: demoText("Sprawdź terminy", "See available times"),
  },
  {
    kind: "email",
    name: TPL.fluA,
    heading: demoText("Grypa wraca co jesień", "The flu comes back every fall"),
    text: demoText(
      `<p>${hi}, szczepienie przeciw grypie najlepiej zrobić przed szczytem zachorowań. Chroni Ciebie i bliskich przez cały sezon.</p>`,
      `<p>${hi}, the best time for a flu shot is before the season peaks. It protects you and your family all season long.</p>`,
    ),
    button: demoText("Umów szczepienie", "Book a flu shot"),
  },
  {
    kind: "email",
    name: TPL.fluB,
    heading: demoText("Szczepienie w 15 minut", "Your flu shot in 15 minutes"),
    text: demoText(
      `<p>${hi}, zarezerwuj godzinę — szczepienie bez kolejki zajmie kwadrans, także w sobotę.</p>`,
      `<p>${hi}, book a time — the shot takes a quarter of an hour with no waiting, Saturdays included.</p>`,
    ),
    button: demoText("Wybierz godzinę", "Choose a time"),
  },
  {
    kind: "email",
    name: TPL.newsletter40,
    heading: demoText("Jesienna profilaktyka", "Fall prevention"),
    text: demoText(
      `<p>${hi}, po czterdziestce raz w roku warto sprawdzić serce, ciśnienie i podstawowe badania krwi. Pakiet 40+ to jedna wizyta i komplet wyników.</p>`,
      `<p>${hi}, after forty it is worth checking your heart, blood pressure and basic blood tests once a year. The 40+ package is one visit and a full set of results.</p>`,
    ),
    button: demoText("Zobacz pakiet 40+", "See the 40+ package"),
  },
  {
    kind: "email",
    name: TPL.finishBooking,
    heading: demoText("Twoja rezerwacja czeka", "Your booking is waiting"),
    text: demoText(
      `<p>${hi}, rezerwacja nie została dokończona. Termin trzymamy jeszcze przez godzinę.</p>`,
      `<p>${hi}, your booking was not finished. We are holding the time for another hour.</p>`,
    ),
    button: demoText("Dokończ rezerwację", "Finish your booking"),
  },
  {
    kind: "sms",
    name: TPL.confirmSms,
    sms: demoText(
      "Dzień dobry {{firstName}}, potwierdzamy rezerwację wizyty w Przychodni Demo. Odpisz TAK, jeśli będziesz.",
      "Hello {{firstName}}, we confirm your visit at Demo Clinic. Reply YES if you will come.",
    ),
  },
  {
    kind: "sms",
    name: TPL.reminderSms,
    sms: demoText(
      "{{firstName}}, przypominamy o wizycie w Przychodni Demo. Zmiana terminu: odpisz ZMIEŃ.",
      "{{firstName}}, a reminder about your visit at Demo Clinic. To change the time, reply CHANGE.",
    ),
  },
  {
    kind: "sms",
    name: TPL.inviteSms,
    sms: demoText(
      "{{firstName}}, pierwsza konsultacja w Przychodni Demo czeka. Odpisz, a oddzwonimy z terminem.",
      "{{firstName}}, your first consultation at Demo Clinic is waiting. Reply and we will call you with a time.",
    ),
  },
  {
    kind: "sms",
    name: TPL.noShowSms,
    sms: demoText(
      "{{firstName}}, nie widzieliśmy się dziś na wizycie. Odpisz, a znajdziemy nowy termin.",
      "{{firstName}}, we missed you at your visit today. Reply and we will find a new time.",
    ),
  },
  {
    kind: "sms",
    name: TPL.finishBookingSms,
    sms: demoText(
      "{{firstName}}, Twoja rezerwacja w Przychodni Demo nie została dokończona. Odpisz, pomożemy.",
      "{{firstName}}, your booking at Demo Clinic was not finished. Reply and we will help.",
    ),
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
  /** Model runs a day for this automation's agent node; the product's default when absent. */
  aiCallsPerDay?: number;
}

/** The split node's variants in the vaccination campaign — the simulator books by them. */
export const VACCINATION_VARIANTS = {
  a: demoText("A: ochrona na sezon", "A: protected all season"),
  b: demoText("B: 15 minut bez kolejki", "B: 15 minutes, no waiting"),
};
export const VACCINATION_TAG = demoText("kampania-szczepienia-jesien", "fall-flu-campaign");
export const ABANDONED_TAG = demoText("porzucona-rezerwacja", "abandoned-booking");
export const LEAD_48H_TAG = demoText("lead-bez-wizyty-48h", "lead-no-visit-48h");
export const DETRACTOR_TAG = demoText("nps-krytyk", "nps-detractor");
export const PROMOTER_TAG = demoText("nps-promotor", "nps-promoter");
export const VIP_TAG = "vip";
export const NEW_PATIENT_TAG = demoText("nowy-pacjent", "new-patient");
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
      template: TPL.leadWelcome,
      subject: demoText(
        "Witamy — umów pierwszą konsultację",
        "Welcome — book your first consultation",
      ),
    });
    const wait = node("wait", 2, 1, {
      key: "visit_scheduled",
      amount: 2,
      unit: "days",
      config: {},
    });
    const booked = action(3, 0, "change_tags", {
      mode: "Dodaj",
      tag: demoText("lead-umówiony", "lead-booked"),
    });
    const sms = action(3, 2, "send_sms", { template: TPL.inviteSms });
    const tag = action(4, 2, "change_tags", { mode: "Dodaj", tag: LEAD_48H_TAG });
    add({
      id: "demo-auto-welcome",
      name: demoText("Powitanie nowego leada", "New lead welcome"),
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
    name: demoText(
      "Przypomnienie o wizycie — e-mail, potem SMS",
      "Visit reminder — e-mail, then SMS",
    ),
    active: true,
    flow: line(
      trigger(0, "visit_scheduled"),
      node("fallback", 1, 1, {
        amount: 2,
        unit: "hours",
        config: {
          emailTemplate: TPL.reminder,
          subject: demoText("Przypominamy o wizycie", "A reminder about your visit"),
          smsTemplate: TPL.reminderSms,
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
    name: demoText("Nieobecność — nowy termin", "No-show — new date"),
    active: true,
    flow: line(
      trigger(0, "visit_no_show"),
      action(1, 1, "send_sms", { template: TPL.noShowSms, ...ADMIN }),
      node("delay", 2, 1, { amount: 30, unit: "minutes" }),
      action(3, 1, "send_email", {
        template: TPL.noShow,
        subject: demoText("Wybierz nowy termin", "Choose a new date"),
        ...ADMIN,
      }),
      action(4, 1, "change_tags", { mode: "Dodaj", tag: demoText("nieobecność", "no-show") }),
    ),
    goal: { key: "visit_scheduled", days: 14, exit: true },
    quietHours: "ignore",
    history: { runs: 46, conversion: 0.41 },
  });

  // 4. Cancellation: offer another date.
  add({
    id: "demo-auto-cancel",
    name: demoText("Odwołana wizyta", "Cancelled visit"),
    active: true,
    flow: line(
      trigger(0, "visit_cancelled"),
      action(1, 1, "send_email", {
        template: TPL.cancelled,
        subject: demoText("Wybierz nowy termin", "Choose a new date"),
        ...ADMIN,
      }),
    ),
    goal: { key: "visit_scheduled", days: 14, exit: true },
    history: { runs: 24, conversion: 0.46 },
  });

  // 5. NPS after the visit.
  add({
    id: "demo-auto-survey",
    name: demoText("Ankieta NPS po wizycie", "Post-visit NPS survey"),
    active: true,
    flow: line(
      trigger(0, "visit_completed"),
      node("delay", 1, 1, { amount: 10, unit: "minutes" }),
      action(2, 1, "send_email", {
        template: TPL.npsSurvey,
        subject: demoText("Jak oceniasz wizytę?", "How was your visit?"),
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
      config: { label: demoText("Ocena NPS", "NPS score") },
      branches: [
        {
          id: "detractor",
          label: demoText("Krytyk (0–6)", "Detractor (0–6)"),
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
          label: demoText("Promotor (9–10)", "Promoter (9–10)"),
          match: "all",
          filters: [
            {
              key: "field_value",
              config: { field: NPS_FIELD, operator: "większe niż", value: "8" },
            },
          ],
        },
        {
          id: "passive",
          label: demoText("Pozostali", "Everyone else"),
          match: "all",
          filters: [],
        },
      ],
    });
    const tagBad = action(2, 0, "change_tags", { mode: "Dodaj", tag: DETRACTOR_TAG });
    const sorry = action(3, 0, "send_email", {
      template: TPL.apology,
      subject: demoText("Przykro nam — oddzwonimy", "We're sorry — we'll call you back"),
      ...ADMIN,
    });
    const tagGood = action(2, 1, "change_tags", { mode: "Dodaj", tag: PROMOTER_TAG });
    const review = action(3, 1, "send_email", {
      template: TPL.review,
      subject: demoText("Dziękujemy! Zostawisz opinię?", "Thank you! Would you leave a review?"),
    });
    const end = action(2, 2, "end_process");
    add({
      id: "demo-auto-nps-branch",
      name: demoText(
        "NPS — alert dla krytyków, opinia od promotorów",
        "NPS — an alert on detractors, reviews from promoters",
      ),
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
      demoText("Recall — kardiologia po roku", "Recall — cardiology after a year"),
      demoText("kardiolog", "cardiolog"),
      TPL.recallCardio,
    ],
    [
      "demo-auto-recall-derm",
      demoText("Recall — dermatologia po roku", "Recall — dermatology after a year"),
      "dermatolog",
      TPL.recallDerm,
    ],
  ] as const) {
    add({
      id,
      name,
      active: true,
      flow: line(
        trigger(0, "visit_months_ago", { months: "12", service, booked: "tak", overdue: "nie" }),
        action(1, 1, "send_email", {
          template,
          subject: demoText("Czas na kontrolę", "Time for a check-up"),
        }),
      ),
      goal: { key: "visit_scheduled", config: { service }, days: 30, exit: true },
      history: { runs: id.endsWith("cardio") ? 58 : 34, conversion: 0.22 },
    });
  }

  // 9. Birthday (from a valid PESEL — the demo's PESELs are deliberately
  //    invalid, so only the seeded history shows it working).
  add({
    id: "demo-auto-birthday",
    name: demoText("Urodziny — życzenia i pakiet 40+", "Birthday — wishes and the 40+ package"),
    active: true,
    flow: line(
      trigger(0, "birthday"),
      action(1, 1, "send_email", {
        template: TPL.birthday,
        subject: demoText("Wszystkiego najlepszego!", "Happy birthday!"),
      }),
    ),
    goal: { key: "visit_scheduled", days: 30, exit: true },
    history: { runs: 41, conversion: 0.12 },
  });

  // 10. Win-back after 18 months.
  add({
    id: "demo-auto-winback",
    name: demoText("Win-back po 18 miesiącach", "Win-back after 18 months"),
    active: true,
    flow: line(
      trigger(0, "visit_months_ago", { months: "18", booked: "tak", overdue: "nie" }),
      action(1, 1, "send_email", {
        template: TPL.winBack,
        subject: demoText("Dawno się nie widzieliśmy", "It's been a while"),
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
      config: { label: demoText("Test A/B: treść e-maila", "A/B test: e-mail copy") },
      variants: [
        { id: "a", label: VACCINATION_VARIANTS.a, weight: 50 },
        { id: "b", label: VACCINATION_VARIANTS.b, weight: 50 },
      ],
    });
    const mailA = action(2, 0, "send_email", {
      template: TPL.fluA,
      subject: demoText(
        "Grypa wraca co jesień — zaszczep się",
        "The flu comes back every fall — get your shot",
      ),
    });
    const mailB = action(2, 2, "send_email", {
      template: TPL.fluB,
      subject: demoText(
        "Szczepienie w 15 minut, bez kolejki",
        "Your flu shot in 15 minutes, no waiting",
      ),
    });
    add({
      id: "demo-auto-vaccination",
      name: demoText("Szczepienia jesień — test A/B", "Fall flu shots — A/B test"),
      active: true,
      flow: {
        nodes: [t0, split, mailA, mailB],
        edges: [edge(t0, split), edge(split, mailA, "a"), edge(split, mailB, "b")],
      },
      goal: {
        key: "visit_scheduled",
        config: { service: demoText("szczepienie", "flu shot") },
        days: 14,
        exit: true,
      },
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
      goal: demoText(
        "Odzyskaj porzuconą rezerwację: wybierz kanał, na który ten pacjent najchętniej odpowie.",
        "Recover an abandoned booking: choose the channel this patient is most likely to answer.",
      ),
      paths: [
        { id: "phone", label: demoText("Telefon z rejestracji", "Call from the front desk") },
        { id: "email", label: demoText("E-mail z linkiem", "E-mail with a link") },
        { id: "sms", label: "SMS" },
      ],
      config: {},
    });
    const call = action(2, 0, "change_tags", {
      mode: "Dodaj",
      tag: demoText("do-telefonu", "to-call"),
    });
    const mail = action(2, 1, "send_email", {
      template: TPL.finishBooking,
      subject: demoText("Twoja rezerwacja czeka", "Your booking is waiting"),
    });
    const sms = action(2, 2, "send_sms", { template: TPL.finishBookingSms });
    add({
      id: "demo-auto-abandoned",
      name: demoText(
        "Porzucona rezerwacja — Agent AI wybiera kanał",
        "Abandoned booking — the AI Agent picks the channel",
      ),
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

  // 13. A patient writes — by SMS or e-mail. The AI Agent node answers what
  //     the knowledge base answers (opening hours, payments, how to prepare,
  //     "I confirm", "I'll be late") and hands everything else on: dates and
  //     complaints to the front desk, anything medical to the doctor. The
  //     product checks every message before it leaves — a fact that is not
  //     in the knowledge base, or advice that reads as medical, stops it.
  //     The first path is the safe one: without a model the conversation
  //     goes to the front desk.
  {
    const t0 = trigger(0, "chat_message", {});
    const ai = node("aiAgent", 1, 1, {
      goal: demoText(
        "Pacjent napisał do przychodni (treść jest w ostatnim zdarzeniu „contact.message_received”, pole preview). Jeśli to sprawa organizacyjna, na którą odpowiada baza wiedzy — godziny otwarcia, płatności, przygotowanie do badania — albo pacjent potwierdza obecność, uprzedza o spóźnieniu lub dziękuje, odpisz krótko w tym samym kanale i wybierz „answered”. Gdy pacjent chce zmienić albo odwołać termin, prosi o telefon, pyta o coś, czego nie ma w bazie wiedzy, albo składa skargę — niczego nie obiecuj i wybierz „frontdesk”. Pytania medyczne, o wyniki, leki i objawy — nie odpowiadaj i wybierz „doctor”. Na odpowiedzi z ankiety nie odpisuj: wybierz „frontdesk” tylko przy niskiej ocenie, w pozostałych przypadkach „answered” bez wysyłania wiadomości.",
        "A patient wrote to the clinic (the text is in the latest “contact.message_received” event, field preview). If it is an organisational matter the knowledge base answers — opening hours, payments, how to prepare for a test — or the patient confirms, warns they will be late or says thank you, reply briefly on the same channel and choose “answered”. When the patient wants to change or cancel a date, asks for a call, asks something the knowledge base does not cover, or complains — promise nothing and choose “frontdesk”. Medical questions, results, drugs and symptoms — do not answer and choose “doctor”. Do not reply to survey answers: choose “frontdesk” only for a low score, otherwise “answered” without sending a message.",
      ),
      paths: [
        { id: "frontdesk", label: demoText("Do rejestracji", "To the front desk") },
        { id: "answered", label: demoText("Agent odpowiedział", "Answered by the agent") },
        { id: "doctor", label: demoText("Do lekarza", "To the doctor") },
      ],
      config: { canWriteMessages: "1" },
    });
    const desk = action(2, 0, "change_tags", {
      mode: "Dodaj",
      tag: demoText("do-telefonu", "to-call"),
    });
    const done = action(2, 1, "end_process");
    const doctor = action(2, 2, "change_tags", {
      mode: "Dodaj",
      tag: demoText("pytanie-do-lekarza", "question-for-doctor"),
    });
    add({
      id: "demo-auto-reply",
      name: demoText(
        "Wiadomość od pacjenta — Agent AI odpowiada albo przekazuje",
        "A patient's message — the AI Agent answers or hands it on",
      ),
      // Paused: with cases on, a patient's SMS or e-mail is a case and this
      // trigger does not fire. It is the way to answer with the model when
      // a clinic keeps cases off.
      active: false,
      flow: {
        nodes: [t0, ai, desk, done, doctor],
        edges: [
          edge(t0, ai),
          edge(ai, desk, "frontdesk"),
          edge(ai, done, "answered"),
          edge(ai, doctor, "doctor"),
        ],
      },
      goal: null,
      // An answer to a question is worth nothing at seven the next morning.
      quietHours: "ignore",
      history: null,
      // Every patient's message costs a model run; the visitors' own budget comes first.
      aiCallsPerDay: 40,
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

/** What the flu-shot segment looks for in a visit's service name. */
const FLU_SHOT = demoText("Szczepienie", "Flu shot");

export const DEMO_SEGMENTS: DemoSegment[] = [
  {
    id: "demo-seg-new",
    name: demoText("Nowi pacjenci (30 dni)", "New patients (30 days)"),
    description: demoText(
      "Pierwsza rezerwacja w ostatnich 30 dniach.",
      "First booking in the last 30 days.",
    ),
    definition: def(
      { field: "tag", operator: "equals", value: NEW_PATIENT_TAG },
      { field: "event:visit_booked", operator: "occurred", days: 30 },
    ),
  },
  {
    id: "demo-seg-cardio-recall",
    name: demoText(
      "Kardiologia — recall (12+ mies. bez wizyty)",
      "Cardiology recall (12+ months without a visit)",
    ),
    description: demoText(
      "Byli u kardiologa, ale od roku nie mają żadnej rezerwacji.",
      "Saw a cardiologist, but have had no booking for a year.",
    ),
    definition: def(
      { field: "event:visit_specialization", operator: "occurred", value: SPECIALTY.cardiology },
      { field: "event:visit_booked", operator: "not_occurred", days: 365 },
    ),
  },
  {
    id: "demo-seg-noshow-risk",
    name: demoText("Wysokie ryzyko nieobecności", "High no-show risk"),
    description: demoText(
      "Nie przyszli w ostatnim roku, a mają umówioną kolejną wizytę.",
      "Missed a visit in the last year and have another one booked.",
    ),
    definition: def(
      { field: "event:visit_status", operator: "occurred", value: "no_show", days: 365 },
      { field: "event:visit_status", operator: "occurred", value: "upcoming" },
    ),
  },
  {
    id: "demo-seg-leads-48h",
    name: demoText("Leady bez wizyty po 48 h", "Leads without a visit after 48 h"),
    description: demoText(
      "Powitanie nie zadziałało — czas na telefon z rejestracji.",
      "The welcome did not work — time for a call from the front desk.",
    ),
    definition: def(
      { field: "attr:status", operator: "equals", value: "lead" },
      { field: "tag", operator: "equals", value: LEAD_48H_TAG },
    ),
  },
  {
    id: "demo-seg-vip",
    name: demoText("VIP (5+ wizyt lub 1500 zł+)", "VIP (5+ visits or PLN 1,500+)"),
    description: demoText(
      "Tag nadawany przy synchronizacji historii z systemu rezerwacji.",
      "A tag given when the history is synced from the booking system.",
    ),
    definition: def({ field: "tag", operator: "equals", value: VIP_TAG }),
  },
  {
    id: "demo-seg-abandoned",
    name: demoText("Porzucone rezerwacje", "Abandoned bookings"),
    description: demoText(
      "Zaczęli rezerwację online i jej nie dokończyli.",
      "Started booking online and did not finish.",
    ),
    definition: def(
      { field: "tag", operator: "equals", value: ABANDONED_TAG },
      { field: "event:visit_booked", operator: "not_occurred", days: 7 },
    ),
  },
  {
    id: "demo-seg-40plus",
    name: demoText("Profilaktyka 40+", "40+ prevention"),
    description: demoText(
      "Pacjenci po czterdziestce bez pakietu profilaktycznego w tym roku.",
      "Patients over forty without a preventive package this year.",
    ),
    definition: def(
      { field: "tag", operator: "equals", value: "40+" },
      {
        field: "event:visit_booked",
        operator: "not_occurred",
        value: demoText("Pakiet profilaktyczny", "Preventive package"),
        days: 365,
      },
    ),
  },
  {
    id: "demo-seg-flu",
    name: demoText("Szczepienia sezonowe", "Seasonal flu shots"),
    description: demoText(
      "Szczepieni w poprzednim sezonie, w tym jeszcze nie.",
      "Had a flu shot last season, not yet this one.",
    ),
    definition: def(
      { field: "event:visit_booked", operator: "occurred", value: FLU_SHOT, days: 450 },
      { field: "event:visit_booked", operator: "not_occurred", value: FLU_SHOT, days: 120 },
    ),
  },
  {
    id: "demo-seg-paediatrics",
    name: demoText("Rodzice — pediatria", "Parents — pediatrics"),
    description: demoText(
      "Rodzice małych pacjentów: wizyty pediatryczne w ostatnich dwóch latach.",
      "Parents of young patients: pediatric visits in the last two years.",
    ),
    definition: def({
      field: "event:visit_specialization",
      operator: "occurred",
      value: SPECIALTY.pediatrics,
      days: 730,
    }),
  },
  {
    id: "demo-seg-unhappy",
    name: demoText("Niezadowoleni (NPS ≤ 6)", "Unhappy patients (NPS ≤ 6)"),
    description: demoText(
      "Ocenili wizytę na 6 lub mniej — alert dla kierownika placówki.",
      "Rated their visit 6 or lower — an alert for the clinic manager.",
    ),
    definition: def({ field: "tag", operator: "equals", value: DETRACTOR_TAG }),
  },
  {
    id: "demo-seg-facebook",
    name: demoText("Leady z Facebook Ads", "Leads from Facebook Ads"),
    description: demoText(
      "Pozyskani z formularzy reklam na Facebooku.",
      "Came in through Facebook ad forms.",
    ),
    definition: def({ field: "attr:source", operator: "equals", value: "Facebook Ads" }),
  },
];
