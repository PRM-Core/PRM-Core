import type { CaseCategory } from "../db/schema";
import { fold } from "../agent/triage";
import type { AutoTopic } from "./settings";
import { t } from "@/lib/i18n";

/**
 * What a patient's message is — pure, by rules, so it works with no model and
 * says why. Stems, not words: Polish inflects ("boli / bólu / bolesny").
 * English stems ride along for English installations.
 *
 * The order matters and is the safety order: an alarm is an alarm whatever
 * else the message says; anything medical goes to a doctor before anybody
 * checks whether it is also about a date.
 */

export type OrgTopic = AutoTopic | "other";

export interface Classification {
  category: Exclude<CaseCategory, "unknown_sender">;
  topic: OrgTopic;
  /** Words that decided it — shown to the front desk, never to the patient. */
  reason: string[];
  /** Several topics, several questions, or simply long: a person should look. */
  complex: boolean;
}

const ALARM = [
  "bol w klatce",
  "bolu w klatce",
  "boli mnie w klatce",
  "boli w klatce",
  "klatka piersiowa",
  "klatce piersiowej",
  "klatki piersiowej",
  "nie moge oddychac",
  "nie mogę oddychac",
  "brak tchu",
  "dusze sie",
  "zawal",
  "udar",
  "paraliz",
  "bezwlad",
  "stracil przytomn",
  "stracila przytomn",
  "utrata przytomn",
  "utracil przytomn",
  "nieprzytomn",
  "krwotok",
  "silne krwawienie",
  "drgawk",
  "samobojcz",
  "zabic sie",
  "odebrac sobie zycie",
  "chest pain",
  "pain in my chest",
  "can't breathe",
  "cannot breathe",
  "heart attack",
  "stroke",
  "unconscious",
  "seizure",
  "suicid",
];

const MEDICAL = [
  "opatrun",
  "szwy",
  "szwow",
  "rana",
  "rany",
  "bol",
  "boli",
  "goraczk",
  "temperatur",
  "wysypk",
  "obrzek",
  "opuchl",
  "krwawi",
  "zaczerwien",
  "swedz",
  "kaszel",
  "katar",
  "nudnosc",
  "wymiot",
  "biegunk",
  "zawrot",
  "lek ",
  "leki",
  "leku",
  "lekow",
  "tablet",
  "dawk",
  "antybiot",
  "masc",
  "krople",
  "recept",
  "wynik",
  "objaw",
  "zabieg",
  "operacj",
  "ciaz",
  "uczul",
  "alergi",
  "kapac",
  "kapiel",
  "cwiczy",
  "sport",
  "wysilek",
  "dressing",
  "stitches",
  "wound",
  "pain",
  "hurt",
  "fever",
  "rash",
  "swelling",
  "bleeding",
  "medication",
  "medicine",
  "pill",
  "dose",
  "prescription",
  "result",
  "symptom",
  "surgery",
  "procedure",
  "shower",
  "swollen",
  "stitch",
  "bandage",
  "scar",
  "itch",
  "dizzy",
  "nause",
  "antibiotic",
  "tablet",
  "exercis",
  // Not "running": "I'm running late" is no medical question.
  "back to running",
  "biegac",
  "biegani",
];

/**
 * Asking to do something other than recommended — "a day later than", "instead
 * of" — is a decision for the doctor, not a quote of what they wrote.
 */
const DEVIATION = [
  "pozniej niz",
  "wczesniej niz",
  "dluzej niz",
  "krocej niz",
  "zamiast",
  "later than",
  "earlier than",
  "longer than",
  "shorter than",
  "instead of",
];

const FROM_RECOMMENDATIONS = [
  "zalecen",
  "zalecil",
  "zalecila",
  "zalecal",
  "kazal",
  "kazala",
  "jak dlugo",
  "ile razy",
  "co mam robic po",
  "co robic po",
  "recommend",
  "how long",
  "how often",
  "doctor said",
];

const TOPICS: [AutoTopic, string[]][] = [
  [
    "hours",
    [
      "godzin",
      "otwar",
      "czynne",
      "czynna",
      "czynny",
      "do ktorej",
      "od ktorej",
      "opening",
      "open ",
      "hours",
    ],
  ],
  [
    "directions",
    [
      "dojazd",
      "dojecha",
      "dojade",
      "parking",
      "parkow",
      "autobus",
      "tramwaj",
      "directions",
      "get there",
    ],
  ],
  [
    "address",
    [
      "adres",
      "gdzie jest",
      "gdzie sie znajd",
      "gdzie znajd",
      "na jakiej ulicy",
      "address",
      "where is",
    ],
  ],
  [
    "preparation",
    [
      "przygotow",
      "na czczo",
      "czy trzeba",
      "co zabrac",
      "co wziac",
      "prepare",
      "fast before",
      "bring",
    ],
  ],
  [
    "payment",
    [
      "platn",
      "zaplac",
      "karta",
      "karte",
      "gotowk",
      "cena",
      "ceny",
      "koszt",
      "ile kosztuje",
      "faktur",
      "pay",
      "price",
      "cost",
      "invoice",
    ],
  ],
  [
    "reschedule",
    [
      "przeloz",
      "przesun",
      "zmienic termin",
      "zmiana termin",
      "zmienic wizyt",
      "inny termin",
      "odwol",
      "anulow",
      "reschedul",
      "cancel",
      "move my",
    ],
  ],
  [
    "confirm",
    [
      "potwierdz",
      "czy jestem zapisan",
      "czy wizyta jest",
      "czy aktualn",
      "aktualna",
      "confirm",
      "am i booked",
    ],
  ],
];

/** Short replies that continue a conversation rather than start one. */
const FOLLOW_UP = [
  "dziekuj",
  "dzieki",
  "ok",
  "okej",
  "dobrze",
  "super",
  "jasne",
  "rozumiem",
  "tak",
  "nie",
  "thanks",
  "thank",
  "great",
  "yes",
  "no",
];

const hits = (text: string, stems: string[]) => stems.filter((s) => text.includes(s));

/** Is this message an emergency — whatever else it says? */
export function isAlarm(text: string): string[] {
  return hits(` ${fold(text)} `, ALARM);
}

/** Topics the message touches, in the order of `TOPICS`. */
export function topicsOf(text: string): AutoTopic[] {
  const f = ` ${fold(text)} `;
  return TOPICS.filter(([, stems]) => hits(f, stems).length > 0).map(([topic]) => topic);
}

/** "Thanks", "OK", "yes" — a word or three that only make sense in a conversation already going. */
export function isFollowUp(text: string): boolean {
  const f = fold(text)
    .replace(/[^\p{L}\p{N} ]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!f) return true;
  const ws = f.split(" ");
  if (ws.length > 4 || text.includes("?")) return false;
  return ws.some((w) => FOLLOW_UP.some((s) => w === s || (s.length >= 5 && w.startsWith(s))));
}

export function classifyMessage(
  text: string,
  options: { hasRecommendations: boolean; simpleMaxChars: number },
): Classification {
  const f = ` ${fold(text)} `;
  const alarm = hits(f, ALARM);
  if (alarm.length > 0) return { category: "alarm", topic: "other", reason: alarm, complex: true };

  const medical = hits(f, MEDICAL).map((s) => s.trim());
  const fromRecs = hits(f, FROM_RECOMMENDATIONS).map((s) => s.trim());
  const deviation = hits(f, DEVIATION).length > 0;
  if (fromRecs.length > 0 && options.hasRecommendations && !deviation) {
    return { category: "from_recommendations", topic: "other", reason: fromRecs, complex: true };
  }
  if (medical.length > 0 || (deviation && fromRecs.length > 0)) {
    return {
      category: "medical",
      topic: "other",
      reason: [...new Set([...medical, ...fromRecs])],
      complex: true,
    };
  }

  const topics = topicsOf(text);
  const questions = (text.match(/\?/g) ?? []).length;
  const complex =
    topics.length !== 1 || questions > 1 || text.trim().length > options.simpleMaxChars;
  return {
    category: "organizational",
    topic: topics[0] ?? "other",
    reason: topics.length > 0 ? topics : [],
    complex,
  };
}

const GREETING =
  /^(dzien dobry|dobry wieczor|witam|witam serdecznie|czesc|hej|szanowni panstwo|szanowna pani|szanowny panie|hello|hi|good (morning|afternoon|evening))[\s,.!:-]*/i;

/**
 * A case title: what the patient asked, in at most 60 characters, without
 * the greeting. An organizational case is named by its topic, so the list
 * reads at a glance; anything else by the patient's own first sentence.
 */
export function caseTitle(text: string, c: Pick<Classification, "category" | "topic">): string {
  if (c.category === "organizational" && c.topic !== "other") return TOPIC_TITLES()[c.topic];
  if (c.category === "alarm") return t("Pilne — możliwy stan nagły");
  const flat = text.replace(/\s+/g, " ").trim();
  // The greeting is matched on the folded text, so "Dzień dobry" goes as well as "dzien dobry".
  const m = GREETING.exec(fold(flat));
  const rest = m ? flat.slice(m[0].length) : flat;
  const first = (rest.split(/(?<=[.?!])\s/)[0] || rest).trim();
  const words = first.split(" ");
  let out = "";
  for (const w of words) {
    if ((out ? `${out} ${w}` : w).length > 60) break;
    out = out ? `${out} ${w}` : w;
  }
  if (!out) out = first.slice(0, 59);
  if (out.length < first.length) out = `${out.replace(/[,;:.!?-]+$/, "")}…`;
  return out.charAt(0).toLowerCase() === out.charAt(0)
    ? out.charAt(0).toUpperCase() + out.slice(1)
    : out;
}

export const TOPIC_TITLES = (): Record<AutoTopic, string> => ({
  hours: t("Godziny otwarcia"),
  address: t("Adres placówki"),
  directions: t("Dojazd i parking"),
  preparation: t("Przygotowanie do wizyty"),
  payment: t("Płatności"),
  confirm: t("Potwierdzenie wizyty"),
  reschedule: t("Zmiana terminu"),
});

/** Words a knowledge-base entry's title or text must share to answer a topic. */
export const TOPIC_KNOWLEDGE: Record<AutoTopic, string[]> = {
  hours: ["godzin", "otwar", "hours", "opening"],
  address: ["adres", "address", "lokalizac", "location"],
  directions: ["dojazd", "parking", "directions", "dojecha"],
  preparation: ["przygotow", "prepar", "na czczo", "fast"],
  payment: ["platno", "payment", "cen", "price", "oplat"],
  confirm: [],
  reschedule: ["zmiana termin", "odwol", "przeloz", "reschedul", "cancel"],
};
