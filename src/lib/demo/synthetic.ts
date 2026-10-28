/**
 * Synthetic people and places for the demo — pure, client-safe, deterministic.
 *
 * **Every identifier is synthetic by construction, not by luck.** A public demo
 * fed by a generator that produced a plausible "Anna Kowalska, 601 234 567" would
 * sooner or later produce a real person's number, and a screenshot of the demo
 * would then be a screenshot of somebody's data. So:
 *
 * - surnames come only from an obviously fictional list (Przykładowska, Testowy…),
 * - e-mail addresses end in `@example.test` — a domain reserved by RFC 2606
 *   that can never receive mail,
 * - phone numbers are `+48 000 …` — the `000` prefix is not allocated to any
 *   operator in Poland,
 * - a PESEL, when present, has a **deliberately wrong check digit**, so it can
 *   never be a real one (and `isValidPesel` rejects it, as the boundary check does).
 *
 * `isSyntheticIdentity` states the same rules as a predicate — the tests and
 * the reset's safety check both use it.
 */
import { isValidPesel } from "../pesel";
import { demoText } from "./language";

/** A small, fast PRNG (mulberry32) — `Math.imul`, so it never degenerates past 2^53. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A number in [0, 1) fixed for a string — the same visit always gets the same fate. */
export function hashUnit(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return rng(h)();
}

export const pickOne = <T>(r: () => number, list: readonly T[]): T =>
  list[Math.floor(r() * list.length) % list.length];

const FIRST_F = [
  "Anna",
  "Maria",
  "Katarzyna",
  "Magdalena",
  "Agnieszka",
  "Joanna",
  "Ewa",
  "Zofia",
  "Monika",
  "Natalia",
  "Julia",
  "Barbara",
] as const;
const FIRST_M = [
  "Piotr",
  "Jan",
  "Tomasz",
  "Paweł",
  "Michał",
  "Krzysztof",
  "Andrzej",
  "Marek",
  "Jakub",
  "Adam",
  "Łukasz",
  "Stanisław",
] as const;

/** Masculine and feminine form of each — all of them obviously invented. */
export const SYNTHETIC_SURNAMES: readonly (readonly [string, string])[] = [
  ["Przykładowski", "Przykładowska"],
  ["Testowy", "Testowa"],
  ["Demowski", "Demowska"],
  ["Fikcyjny", "Fikcyjna"],
  ["Wzorcowy", "Wzorcowa"],
  ["Symulacki", "Symulacka"],
  ["Próbny", "Próbna"],
  ["Makietowy", "Makietowa"],
  ["Zmyślony", "Zmyślona"],
  ["Umowny", "Umowna"],
];

const SURNAMES = new Set(SYNTHETIC_SURNAMES.flat());

export const SYNTHETIC_EMAIL_DOMAIN = "example.test";
export const SYNTHETIC_PHONE_PREFIX = "+48000";

function ascii(text: string): string {
  return text.toLowerCase().replace(/[ąćęłńóśźż]/g, (ch) => "acelnoszz"["ąćęłńóśźż".indexOf(ch)]);
}

export interface SyntheticPerson {
  firstName: string;
  lastName: string;
  sex: "K" | "M";
  email: string;
  /** `+48000xxxxxx` */
  phone: string;
  /** 11 digits with a wrong check digit, or empty. */
  pesel: string;
}

/**
 * A PESEL-shaped number that is never valid: date part from the birth year,
 * a serial, then the check digit shifted by one from the correct one.
 */
export function syntheticPesel(r: () => number, sex: "K" | "M"): string {
  const year = 1950 + Math.floor(r() * 55);
  const month = 1 + Math.floor(r() * 12) + (year >= 2000 ? 20 : 0);
  const day = 1 + Math.floor(r() * 28);
  const serial = Math.floor(r() * 1000);
  const sexDigit = Math.floor(r() * 5) * 2 + (sex === "M" ? 1 : 0);
  const ten =
    String(year % 100).padStart(2, "0") +
    String(month).padStart(2, "0") +
    String(day).padStart(2, "0") +
    String(serial).padStart(3, "0") +
    String(sexDigit);
  const weights = [1, 3, 7, 9, 1, 3, 7, 9, 1, 3];
  const sum = weights.reduce((acc, w, i) => acc + w * Number(ten[i]), 0);
  const correct = (10 - (sum % 10)) % 10;
  return ten + String((correct + 1) % 10);
}

/**
 * One synthetic person. `n` makes the e-mail and phone unique — the generator
 * is called with a running number, so two people never share a contact route
 * and the contact matcher never merges them.
 */
export function syntheticPerson(
  r: () => number,
  n: number,
  withPesel = r() < 0.4,
): SyntheticPerson {
  const sex: "K" | "M" = r() < 0.55 ? "K" : "M";
  const firstName = sex === "K" ? pickOne(r, FIRST_F) : pickOne(r, FIRST_M);
  const pair = pickOne(r, SYNTHETIC_SURNAMES);
  const lastName = sex === "K" ? pair[1] : pair[0];
  const num = String(n % 1_000_000).padStart(6, "0");
  return {
    firstName,
    lastName,
    sex,
    email: `${ascii(firstName)}.${ascii(lastName)}.${num}@${SYNTHETIC_EMAIL_DOMAIN}`,
    phone: `${SYNTHETIC_PHONE_PREFIX}${num}`,
    pesel: withPesel ? syntheticPesel(r, sex) : "",
  };
}

/** True when nothing in this identity could belong to a real person. */
export function isSyntheticIdentity(p: {
  lastName?: string;
  email?: string;
  phone?: string;
  pesel?: string;
}): boolean {
  if (p.lastName && !SURNAMES.has(p.lastName.trim())) return false;
  if (p.email && !p.email.toLowerCase().endsWith(`@${SYNTHETIC_EMAIL_DOMAIN}`)) return false;
  if (p.phone && !p.phone.replace(/\s/g, "").startsWith(SYNTHETIC_PHONE_PREFIX)) return false;
  if (p.pesel && isValidPesel(p.pesel)) return false;
  return true;
}

// ── the clinic ──────────────────────────────────────────────────────────────

export interface DemoService {
  title: string;
  specialization: string;
  price: number;
  /** Doctors who provide it — indexes into DEMO_DOCTORS. */
  doctors: number[];
  /** The booking system's ID of the service — how a synced visit names it. */
  systemId: number;
  /** How often it is booked, relative to the others. */
  weight: number;
}

/** A doctor's title before the name: Polish "lek." / "dr", English "Dr" for both. */
const md = demoText("lek.", "Dr");
const dr = demoText("dr", "Dr");

/** Fictional doctors — the same surname rule as the patients — with the booking system's IDs. */
export const DEMO_DOCTORS = [
  `${md} Anna Przykładowska`,
  `${dr} Jan Demowski`,
  `${md} Ewa Wzorcowa`,
  `${dr} Marek Testowy`,
  `${md} Zofia Symulacka`,
  `${dr} Paweł Makietowy`,
  `${md} Natalia Próbna`,
  `${dr} Tomasz Umowny`,
  `${md} Julia Fikcyjna`,
] as const;

/** The booking system's doctor IDs, by index into DEMO_DOCTORS. */
export const DEMO_DOCTOR_SYSTEM_IDS = [901, 902, 903, 904, 905, 906, 907, 908, 909] as const;

export const DEMO_SITES = [
  demoText("Filia Centrum", "Downtown branch"),
  demoText("Filia Północ", "North branch"),
  demoText("Filia Zachód", "West branch"),
] as const;

/** Specialties — the segments and the booking system's doctors are matched on them. */
export const SPECIALTY = {
  cardiology: demoText("Kardiologia", "Cardiology"),
  dermatology: demoText("Dermatologia", "Dermatology"),
  ent: demoText("Laryngologia", "ENT"),
  orthopedics: demoText("Ortopedia", "Orthopedics"),
  pediatrics: demoText("Pediatria", "Pediatrics"),
  vaccinations: demoText("Szczepienia", "Vaccinations"),
  internal: demoText("Interna", "Internal medicine"),
  gynecology: demoText("Ginekologia", "Gynecology"),
};

/** Service names the seed, the history and the simulator look a service up by. */
export const SERVICE = {
  cardiology: demoText("Konsultacja kardiologiczna", "Cardiology consultation"),
  flu: demoText("Szczepienie przeciw grypie", "Flu shot"),
  package40: demoText("Pakiet profilaktyczny 40+", "Preventive package 40+"),
};

export const DEMO_SERVICES: readonly DemoService[] = [
  {
    title: SERVICE.cardiology,
    specialization: SPECIALTY.cardiology,
    price: 250,
    doctors: [1, 3],
    systemId: 7101,
    weight: 3,
  },
  {
    title: demoText("Echo serca", "Echocardiogram"),
    specialization: SPECIALTY.cardiology,
    price: 320,
    doctors: [1],
    systemId: 7102,
    weight: 2,
  },
  {
    title: demoText("Konsultacja dermatologiczna", "Dermatology consultation"),
    specialization: SPECIALTY.dermatology,
    price: 220,
    doctors: [2],
    systemId: 7201,
    weight: 2,
  },
  {
    title: demoText("Konsultacja laryngologiczna", "ENT consultation"),
    specialization: SPECIALTY.ent,
    price: 200,
    doctors: [0, 5],
    systemId: 7301,
    weight: 2,
  },
  {
    title: demoText("Badanie słuchu", "Hearing test"),
    specialization: SPECIALTY.ent,
    price: 120,
    doctors: [5],
    systemId: 7302,
    weight: 1,
  },
  {
    title: demoText("Konsultacja ortopedyczna", "Orthopedic consultation"),
    specialization: SPECIALTY.orthopedics,
    price: 240,
    doctors: [4],
    systemId: 7401,
    weight: 2,
  },
  {
    title: demoText("USG stawu kolanowego", "Knee ultrasound"),
    specialization: SPECIALTY.orthopedics,
    price: 180,
    doctors: [4],
    systemId: 7402,
    weight: 1,
  },
  {
    title: demoText("Konsultacja pediatryczna", "Pediatric consultation"),
    specialization: SPECIALTY.pediatrics,
    price: 180,
    doctors: [6],
    systemId: 7501,
    weight: 2,
  },
  {
    title: SERVICE.flu,
    specialization: SPECIALTY.vaccinations,
    price: 90,
    doctors: [6, 7],
    systemId: 7601,
    weight: 1,
  },
  {
    title: SERVICE.package40,
    specialization: SPECIALTY.internal,
    price: 390,
    doctors: [7],
    systemId: 7701,
    weight: 1,
  },
  {
    title: demoText("Konsultacja ginekologiczna", "Gynecology consultation"),
    specialization: SPECIALTY.gynecology,
    price: 230,
    doctors: [8],
    systemId: 7801,
    weight: 2,
  },
];

const SERVICE_WEIGHT = DEMO_SERVICES.reduce((n, s) => n + s.weight, 0);

/** A service, the popular ones more often — so the reports have a believable mix. */
export function pickService(r: () => number): DemoService {
  let x = r() * SERVICE_WEIGHT;
  for (const s of DEMO_SERVICES) {
    x -= s.weight;
    if (x < 0) return s;
  }
  return DEMO_SERVICES[DEMO_SERVICES.length - 1];
}

export const serviceByTitle = (title: string): DemoService | undefined =>
  DEMO_SERVICES.find((s) => s.title === title);

/**
 * Where leads come from. `source` is what the ad form or the website posts,
 * and what the lead segments and the welcome automation's reports group by.
 * `activity` names the form, so `form_submitted` triggers have something to
 * match.
 */
const WEBSITE_FORM = demoText("Formularz www", "Website form");

/** Where a booking came from, as the booking system names it. */
export const BOOKED_ONLINE = demoText("Rejestracja online", "Online booking");
export const BOOKED_BY_PHONE = demoText("Telefon", "Phone");
/** A lead from the booking page — somebody who started booking and left. */
export const STARTED_ONLINE = demoText("Rezerwacja online", "Online booking");

export const LEAD_SOURCES = [
  {
    source: "Facebook Ads",
    medium: "paid_social",
    campaign: demoText("Profilaktyka serca — jesień", "Heart health — fall"),
    activity: demoText("Formularz Facebook: kardiologia", "Facebook form: cardiology"),
  },
  {
    source: "Facebook Ads",
    medium: "paid_social",
    campaign: demoText("Szczepienia — jesień", "Flu shots — fall"),
    activity: demoText("Formularz Facebook: szczepienia", "Facebook form: flu shots"),
  },
  {
    source: "Google Ads",
    medium: "cpc",
    campaign: demoText("Dermatolog — wyszukiwarka", "Dermatologist — search"),
    activity: demoText(
      "Formularz strony docelowej: dermatologia",
      "Landing page form: dermatology",
    ),
  },
  {
    source: "Google Ads",
    medium: "cpc",
    campaign: demoText("Pediatra w weekend", "Pediatrician at the weekend"),
    activity: demoText("Formularz strony docelowej: pediatria", "Landing page form: pediatrics"),
  },
  {
    source: WEBSITE_FORM,
    medium: demoText("formularz", "form"),
    campaign: "",
    activity: demoText("Formularz kontaktowy", "Contact form"),
  },
  {
    source: WEBSITE_FORM,
    medium: demoText("formularz", "form"),
    campaign: demoText("Pakiet 40+", "40+ package"),
    activity: demoText("Formularz: pakiet profilaktyczny 40+", "Form: preventive package 40+"),
  },
] as const;

/** The name the demo's booking system goes by on a synced visit — generic on purpose. */
export const DEMO_BOOKING_SYSTEM_NAME = demoText("System rezerwacji", "Booking system");

/**
 * What a patient writes back — canned, so no model is needed to fill the
 * inbox, and varied, so the triage rules have urgency, topics and owners to
 * tell apart.
 */
export const PATIENT_REPLIES: readonly {
  channel: "sms" | "email";
  subject: string;
  body: string;
}[] = [
  {
    channel: "sms",
    subject: "",
    body: demoText("Potwierdzam, będę na wizycie.", "I confirm, I will be at my visit."),
  },
  {
    channel: "sms",
    subject: "",
    body: demoText(
      "Czy mogę przełożyć wizytę na przyszły tydzień?",
      "Can I reschedule my visit to next week?",
    ),
  },
  {
    channel: "sms",
    subject: "",
    body: demoText(
      "Proszę o telefon, mam pytanie o skierowanie.",
      "Please call me, I have a question about a referral.",
    ),
  },
  {
    channel: "sms",
    subject: "",
    body: demoText("Czy trzeba być na czczo przed badaniem?", "Do I need to fast before the test?"),
  },
  {
    channel: "sms",
    subject: "",
    body: demoText(
      "Od wczoraj mam silny ból w klatce piersiowej i duszność. Czy mogę przyjść dziś?",
      "Since yesterday I have had severe pain in my chest and I am short of breath. Can I come in today?",
    ),
  },
  {
    channel: "sms",
    subject: "",
    body: demoText(
      "Dziękuję, wszystko jasne. Do zobaczenia.",
      "Thank you, all clear. See you then.",
    ),
  },
  {
    channel: "email",
    subject: demoText("Pytanie o cenę", "Question about the price"),
    body: demoText(
      "Dzień dobry, ile kosztuje konsultacja i czy można zapłacić kartą na miejscu?",
      "Hello, how much is a consultation and can I pay by card at the clinic?",
    ),
  },
  {
    channel: "email",
    subject: demoText("Odwołanie wizyty", "Cancelling my visit"),
    body: demoText(
      "Dzień dobry, niestety muszę odwołać wizytę. Proszę o informację o kolejnym wolnym terminie.",
      "Hello, unfortunately I have to cancel my visit. Please let me know the next free time.",
    ),
  },
  {
    channel: "email",
    subject: "Parking",
    body: demoText(
      "Czy przy filii jest parking dla pacjentów?",
      "Is there parking for patients at the branch?",
    ),
  },
  {
    channel: "email",
    subject: demoText("Wyniki badań", "Test results"),
    body: demoText(
      "Dzień dobry, czy wyniki badania mogę dostać mailem?",
      "Hello, can I get my test results by e-mail?",
    ),
  },
  {
    channel: "email",
    subject: demoText("Reklamacja", "Complaint"),
    body: demoText(
      "Czekałem na wizytę ponad godzinę po czasie i nikt nie poinformował o opóźnieniu. Jestem bardzo niezadowolony.",
      "I waited over an hour past my appointment time and nobody told me about the delay. I am very unhappy — please treat this as a complaint.",
    ),
  },
  {
    channel: "email",
    subject: demoText("Faktura", "Invoice"),
    body: demoText(
      "Proszę o fakturę za ostatnią wizytę na firmę — dane prześlę w odpowiedzi.",
      "Please send me an invoice for my last visit, made out to my company — I will reply with the details.",
    ),
  },
  {
    channel: "email",
    subject: demoText("Szczepienie dziecka", "My child's flu shot"),
    body: demoText(
      "Czy u Państwa można zaszczepić dziecko przeciw grypie i czy trzeba wcześniej przyjść do pediatry?",
      "Can my child get a flu shot at your clinic, and do we need to see the pediatrician first?",
    ),
  },
];

/** What a patient adds to an NPS score — by how they felt. */
export const NPS_COMMENTS: Record<"detractor" | "passive" | "promoter", readonly string[]> = {
  detractor: [
    demoText(
      "Długo czekałem w poczekalni, a lekarz się spieszył.",
      "I waited a long time and the doctor was in a hurry.",
    ),
    demoText("Nikt nie oddzwonił w sprawie wyników.", "Nobody called me back about my results."),
    demoText(
      "Trudno dodzwonić się do rejestracji.",
      "It is hard to get through to the front desk.",
    ),
  ],
  passive: [
    demoText("W porządku, choć parking to problem.", "Fine, though parking is a problem."),
    demoText(
      "Wizyta ok, termin trochę odległy.",
      "The visit was fine, the wait for a date a bit long.",
    ),
  ],
  promoter: [
    demoText(
      "Bardzo miła obsługa i konkretny lekarz.",
      "Very friendly staff and a to-the-point doctor.",
    ),
    demoText(
      "Szybki termin i wszystko wyjaśnione. Polecam.",
      "Quick appointment and everything explained. Recommended.",
    ),
    demoText("Najlepsza przychodnia w okolicy.", "The best clinic around."),
  ],
};
