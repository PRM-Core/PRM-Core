/**
 * Countries for the demo's entry form: ISO 3166-1 alpha-2 code and the
 * international dial code. Pure, client-safe.
 *
 * Names are not stored here: the browser's `Intl.DisplayNames` gives each in
 * the interface language, so the list stays one table of codes rather than a
 * translation file per language. Countries sharing a dial code (+1, +7, +44…)
 * keep their own row, so a visitor finds "Kanada" as easily as "USA".
 */
import { intlLocale } from "@/lib/i18n";

export const COUNTRY_DIAL_CODES: readonly (readonly [string, string])[] = [
  ["PL", "48"],
  ["DE", "49"],
  ["CZ", "420"],
  ["SK", "421"],
  ["LT", "370"],
  ["UA", "380"],
  ["GB", "44"],
  ["IE", "353"],
  ["FR", "33"],
  ["ES", "34"],
  ["IT", "39"],
  ["NL", "31"],
  ["BE", "32"],
  ["AT", "43"],
  ["CH", "41"],
  ["US", "1"],
  ["AF", "93"],
  ["AL", "355"],
  ["DZ", "213"],
  ["AD", "376"],
  ["AO", "244"],
  ["AR", "54"],
  ["AM", "374"],
  ["AU", "61"],
  ["AZ", "994"],
  ["BH", "973"],
  ["BD", "880"],
  ["BY", "375"],
  ["BZ", "501"],
  ["BJ", "229"],
  ["BT", "975"],
  ["BO", "591"],
  ["BA", "387"],
  ["BW", "267"],
  ["BR", "55"],
  ["BN", "673"],
  ["BG", "359"],
  ["BF", "226"],
  ["BI", "257"],
  ["KH", "855"],
  ["CM", "237"],
  ["CA", "1"],
  ["CV", "238"],
  ["CF", "236"],
  ["TD", "235"],
  ["CL", "56"],
  ["CN", "86"],
  ["CO", "57"],
  ["KM", "269"],
  ["CG", "242"],
  ["CD", "243"],
  ["CR", "506"],
  ["CI", "225"],
  ["HR", "385"],
  ["CU", "53"],
  ["CY", "357"],
  ["DK", "45"],
  ["DJ", "253"],
  ["DO", "1"],
  ["EC", "593"],
  ["EG", "20"],
  ["SV", "503"],
  ["GQ", "240"],
  ["ER", "291"],
  ["EE", "372"],
  ["SZ", "268"],
  ["ET", "251"],
  ["FJ", "679"],
  ["FI", "358"],
  ["GA", "241"],
  ["GM", "220"],
  ["GE", "995"],
  ["GH", "233"],
  ["GR", "30"],
  ["GT", "502"],
  ["GN", "224"],
  ["GW", "245"],
  ["GY", "592"],
  ["HT", "509"],
  ["HN", "504"],
  ["HK", "852"],
  ["HU", "36"],
  ["IS", "354"],
  ["IN", "91"],
  ["ID", "62"],
  ["IR", "98"],
  ["IQ", "964"],
  ["IL", "972"],
  ["JM", "1"],
  ["JP", "81"],
  ["JO", "962"],
  ["KZ", "7"],
  ["KE", "254"],
  ["KW", "965"],
  ["KG", "996"],
  ["LA", "856"],
  ["LV", "371"],
  ["LB", "961"],
  ["LS", "266"],
  ["LR", "231"],
  ["LY", "218"],
  ["LI", "423"],
  ["LU", "352"],
  ["MO", "853"],
  ["MG", "261"],
  ["MW", "265"],
  ["MY", "60"],
  ["MV", "960"],
  ["ML", "223"],
  ["MT", "356"],
  ["MR", "222"],
  ["MU", "230"],
  ["MX", "52"],
  ["MD", "373"],
  ["MC", "377"],
  ["MN", "976"],
  ["ME", "382"],
  ["MA", "212"],
  ["MZ", "258"],
  ["MM", "95"],
  ["NA", "264"],
  ["NP", "977"],
  ["NZ", "64"],
  ["NI", "505"],
  ["NE", "227"],
  ["NG", "234"],
  ["MK", "389"],
  ["NO", "47"],
  ["OM", "968"],
  ["PK", "92"],
  ["PS", "970"],
  ["PA", "507"],
  ["PG", "675"],
  ["PY", "595"],
  ["PE", "51"],
  ["PH", "63"],
  ["PT", "351"],
  ["QA", "974"],
  ["RO", "40"],
  ["RU", "7"],
  ["RW", "250"],
  ["SM", "378"],
  ["SA", "966"],
  ["SN", "221"],
  ["RS", "381"],
  ["SC", "248"],
  ["SL", "232"],
  ["SG", "65"],
  ["SI", "386"],
  ["SO", "252"],
  ["ZA", "27"],
  ["KR", "82"],
  ["SS", "211"],
  ["LK", "94"],
  ["SD", "249"],
  ["SR", "597"],
  ["SE", "46"],
  ["SY", "963"],
  ["TW", "886"],
  ["TJ", "992"],
  ["TZ", "255"],
  ["TH", "66"],
  ["TG", "228"],
  ["TT", "1"],
  ["TN", "216"],
  ["TR", "90"],
  ["TM", "993"],
  ["UG", "256"],
  ["AE", "971"],
  ["UY", "598"],
  ["UZ", "998"],
  ["VE", "58"],
  ["VN", "84"],
  ["YE", "967"],
  ["ZM", "260"],
  ["ZW", "263"],
];

const BY_CODE = new Map(COUNTRY_DIAL_CODES.map(([code, dial]) => [code, dial]));

export const DEFAULT_COUNTRY = "PL";

export function isKnownCountry(code: string): boolean {
  return BY_CODE.has(code);
}

/** The dial code of a country, without the plus; empty for an unknown code. */
export function dialCodeOf(code: string): string {
  return BY_CODE.get(code) ?? "";
}

/** The country's name in the interface language; the code itself where the runtime cannot name it. */
export function countryName(code: string, locale = intlLocale()): string {
  try {
    return new Intl.DisplayNames([locale], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

export interface CountryOption {
  code: string;
  dial: string;
  name: string;
}

/** Every country, named in the interface language, sorted by name — Poland first, as the default. */
export function countryOptions(locale = intlLocale()): CountryOption[] {
  const names = new Intl.DisplayNames([locale], { type: "region" });
  const all = COUNTRY_DIAL_CODES.map(([code, dial]) => ({
    code,
    dial,
    name: names.of(code) ?? code,
  }));
  const first = all.filter((c) => c.code === DEFAULT_COUNTRY);
  const rest = all
    .filter((c) => c.code !== DEFAULT_COUNTRY)
    .sort((a, b) => a.name.localeCompare(b.name, locale));
  return [...first, ...rest];
}

/** Does a country match what the visitor typed into the search box: name, code or "+48". */
export function countryMatches(c: CountryOption, query: string): boolean {
  const q = query.trim().toLowerCase().replace(/^\+/, "");
  if (!q) return true;
  return c.name.toLowerCase().includes(q) || c.code.toLowerCase() === q || c.dial.startsWith(q);
}
