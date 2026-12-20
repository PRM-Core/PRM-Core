import { fold } from "../agent/triage";

/**
 * Checks on what goes out — pure.
 *
 * - `leakedContact` — a message to a patient must not carry a doctor's
 *   number or address, nor a message to a doctor the patient's. Run before
 *   every send; a hit stops the message and hands it to a person.
 * - `unfamiliarTerms` — the doctor's answer is compared with what the case
 *   knows: a medicine, or a person's name, that appears nowhere in the case
 *   makes the system ask the doctor once more before the patient gets it.
 * - `smsSegments` — how many SMS a text costs.
 */

const digitsOnly = (s: string) => s.replace(/\D/g, "");

/** The last nine digits of every run of digits (with spaces, dashes, a +48) in a text. */
function phoneKeysIn(text: string): string[] {
  const runs = text.match(/\+?\d[\d\s().-]{6,}\d/g) ?? [];
  return runs
    .map((r) => digitsOnly(r))
    .filter((d) => d.length >= 9)
    .map((d) => d.slice(-9));
}

export function leakedContact(
  body: string,
  forbidden: { phones: string[]; emails: string[] },
): string | null {
  const keys = new Set(phoneKeysIn(body));
  for (const phone of forbidden.phones) {
    const key = digitsOnly(phone).slice(-9);
    if (key.length === 9 && keys.has(key)) return "phone";
  }
  const lower = body.toLowerCase();
  for (const email of forbidden.emails) {
    const e = email.trim().toLowerCase();
    if (e && lower.includes(e)) return "email";
  }
  return null;
}

const MED_VERBS = [
  "brac",
  "bierze",
  "brac",
  "przyjmowac",
  "przyjmowac",
  "przyjmuj",
  "przyjac",
  "stosowac",
  "stosuj",
  "zazywac",
  "zazyj",
  "podawac",
  "podaj",
  "posmarowac",
  "smarowac",
  "lek",
  "leku",
  "lekiem",
  "tabletke",
  "tabletki",
  "masc",
  "masci",
  "krople",
  "syrop",
  "take",
  "use",
  "apply",
];

/**
 * Verbs that take anything — "use cold packs", "stosować zimne okłady": after
 * these only a capitalised word (a brand name) counts as a medicine.
 */
const WEAK_VERBS = new Set([
  "stosowac",
  "stosuj",
  "podawac",
  "podaj",
  "posmarowac",
  "smarowac",
  "use",
  "apply",
]);

const DOSE = /^(\d+([.,]\d+)?\s?(mg|g|ml|mcg|µg|j\.?|iu|tabl\.?|kaps\.?)|\d+\s?x)$/i;

/** Common words that follow "take/use" and are not medicines. */
const NOT_A_MEDICINE = new Set([
  "care",
  "rest",
  "time",
  "easy",
  "your",
  "the",
  "this",
  "that",
  "them",
  "more",
  "less",
  "sie",
  "to",
  "go",
  "ja",
  "je",
  "nic",
  "wiecej",
  "mniej",
  "dalej",
  "codziennie",
  "rano",
  "wieczorem",
  "dziennie",
  "razy",
  "raz",
  "dwa",
  "trzy",
  "po",
  "przed",
  "w",
  "na",
  "z",
  "do",
  "nadal",
  "tak",
  "jak",
  "the",
  "it",
  "a",
  "an",
  "this",
  "that",
  "more",
  "less",
  "every",
  "twice",
  "once",
  "daily",
]);

const words = (text: string) =>
  fold(text)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .split(" ")
    .filter(Boolean);

/**
 * Medicines and first names in `answer` the case does not know. `context` is
 * everything the case knows (the patient's messages, the visit, the
 * recommendations); `patientFirstName` is the one name that may appear;
 * `knownFirstNames` is a list of first names to recognise a wrong one.
 */
export function unfamiliarTerms(
  answer: string,
  context: string,
  patientFirstName: string,
  knownFirstNames: readonly string[],
): string[] {
  const known = new Set(words(context));
  const stemOf = (w: string) => w.slice(0, Math.max(4, w.length - 2));
  const knownStems = new Set([...known].map(stemOf));
  const isKnown = (w: string) => known.has(w) || knownStems.has(stemOf(w));
  const out = new Set<string>();

  // A medicine: the word after a "take / use" verb, or the word before a dose.
  const raw = answer.split(/\s+/).filter(Boolean);
  const plain = raw.map((w) => fold(w).replace(/[^\p{L}\p{N}.,]/gu, ""));
  for (let i = 0; i < plain.length; i++) {
    const w = plain[i].replace(/[.,]+$/, "");
    const next = (plain[i + 1] ?? "").replace(/[.,]+$/, "");
    const after = (plain[i + 2] ?? "").replace(/[.,]+$/, "");
    let candidate = "";
    if (MED_VERBS.includes(w) && next && /^\p{L}{3,}$/u.test(next) && !NOT_A_MEDICINE.has(next)) {
      const capitalised = /^\p{Lu}/u.test(raw[i + 1] ?? "");
      if (!WEAK_VERBS.has(w) || capitalised) candidate = next;
    }
    if (/^\p{L}{3,}$/u.test(w) && (DOSE.test(next) || DOSE.test(`${next} ${after}`))) {
      candidate = w;
    }
    if (candidate && !MED_VERBS.includes(candidate) && !isKnown(candidate)) {
      out.add(raw[plain.indexOf(candidate)]?.replace(/[^\p{L}\p{N}-]/gu, "") || candidate);
    }
  }

  // A first name that is not the patient's.
  const mine = fold(patientFirstName);
  const names = new Set(knownFirstNames.map((n) => fold(n)));
  for (const token of answer.match(/\p{Lu}\p{Ll}{2,}/gu) ?? []) {
    const f = fold(token);
    // Polish declines names: "Anno", "Anny", "Annie" are all Anna.
    const base = [...names].find(
      (n) =>
        f === n ||
        (f.length >= 4 && n.startsWith(f.slice(0, -1))) ||
        (n.length >= 4 && f.startsWith(n.slice(0, -1))),
    );
    if (!base) continue;
    if (mine && (base === mine || base.startsWith(mine.slice(0, -1)))) continue;
    out.add(token);
  }
  return [...out];
}

/** GSM-7 or not: Polish diacritics make an SMS Unicode, 70 characters a part instead of 160. */
export function smsSegments(text: string): { parts: number; unicode: boolean } {
  const gsm =
    /^[A-Za-z0-9 \r\n@£$¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ!"#¤%&'()*+,\-./:;<=>?¡ÄÖÑÜ§¿äöñüà^{}\\[~\]|€]*$/;
  const unicode = !gsm.test(text);
  const len = [...text].length;
  if (len === 0) return { parts: 0, unicode };
  const single = unicode ? 70 : 160;
  const multi = unicode ? 67 : 153;
  return { parts: len <= single ? 1 : Math.ceil(len / multi), unicode };
}
