/**
 * Reading a patient's SMS answer to an offer or to the consent question.
 * Pure rules, Polish and English — a "yes" to an offer moves a visit, so
 * nothing here is guessed: what is not clearly a yes or a no is asked again.
 */

export type OfferReply = "accept" | "decline" | "withdraw" | "question" | "unclear";

function fold(text: string): string {
  return text
    .toLowerCase()
    .replace(/ą/g, "a")
    .replace(/ć/g, "c")
    .replace(/ę/g, "e")
    .replace(/ł/g, "l")
    .replace(/ń/g, "n")
    .replace(/ó/g, "o")
    .replace(/ś/g, "s")
    .replace(/[żź]/g, "z")
    .replace(/[^a-z0-9?]+/g, " ")
    .trim();
}

const ACCEPT = new Set([
  "tak",
  "biore",
  "wezme",
  "ok",
  "okej",
  "oki",
  "dobrze",
  "zgoda",
  "potwierdzam",
  "chce",
  "poprosze",
  "jasne",
  "pewnie",
  "super",
  "yes",
  "y",
  "yep",
  "sure",
  "confirm",
  "t",
]);
const DECLINE = new Set(["nie", "rezygnuje", "odpada", "nope", "zostaje", "dziekuje"]);
/**
 * English "no" — only as (nearly) the whole message: in Polish "no" is a
 * filler ("no nie wiem", "no dobrze") and must not close an offer.
 */
const SHORT_DECLINE = new Set(["no", "n"]);
/** Words that turn a "yes" into a condition — "tak, ale o 11" is not a yes. */
const HEDGE = new Set([
  "ale",
  "jesli",
  "jezeli",
  "chyba",
  "moze",
  "inna",
  "inny",
  "pozniej",
  "wczesniej",
  "zalezy",
  "wiem",
  "pewna",
  "pewien",
  "zastanowie",
  "zobacze",
  "sprawdze",
  "but",
  "if",
  "maybe",
  "unless",
]);

const WITHDRAW = [/\bstop\s*ofert/, /\bstop\s*offers?\b/, /\bnie chce ofert/, /\bbez ofert/];

export function parseOfferReply(text: string): OfferReply {
  const folded = fold(text);
  if (folded === "") return "unclear";
  if (WITHDRAW.some((re) => re.test(folded))) return "withdraw";
  if (folded.includes("?")) return "question";
  const words = folded.split(" ").filter(Boolean);
  const accept = words.some((w) => ACCEPT.has(w));
  const short = words.length <= 2 && SHORT_DECLINE.has(words[0]) && !accept;
  const decline = short || words.some((w) => DECLINE.has(w));
  const hedged = words.some((w) => HEDGE.has(w));
  // "dziękuję" alone declines nothing: "tak, dziękuję" is a yes.
  const hardDecline = short || words.some((w) => DECLINE.has(w) && w !== "dziekuje");
  if (accept && !hardDecline && !hedged && words.length <= 6) return "accept";
  if (decline && !accept && !hedged && words.length <= 8) return "decline";
  if (hardDecline && accept && words[0] === "nie") return "decline";
  return "unclear";
}

/** The consent question takes a plain yes or no; anything else stays unanswered. */
export function parseConsentReply(text: string): "yes" | "no" | "withdraw" | "other" {
  const reply = parseOfferReply(text);
  if (reply === "accept") return "yes";
  if (reply === "decline") return "no";
  if (reply === "withdraw") return "withdraw";
  return "other";
}
