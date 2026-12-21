/**
 * Country of a contact for display: ISO code, flag emoji and French name.
 * Nationalities come in English from Wikidata ("Kingdom of the Netherlands") or API-Football ("Cote D'Ivoire", "Congo DR").
 */

export type Country = { code: string; flag: string; name: string };

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " and ").replace(/[’'.]/g, "").replace(/[^a-z]+/g, " ").trim();

/** Names Intl does not give (Wikidata and API-Football spellings, home nations). */
const ALIASES: Record<string, string> = {
  "kingdom of the netherlands": "NL", holland: "NL", "peoples republic of china": "CN", "china pr": "CN", "republic of china": "TW", "chinese taipei": "TW",
  "czech republic": "CZ", turkey: "TR", "bosnia and herzegovina": "BA", "democratic republic of the congo": "CD", "congo dr": "CD", "dr congo": "CD",
  "republic of the congo": "CG", congo: "CG", "ivory coast": "CI", "cote d ivoire": "CI", "cote divoire": "CI", "cape verde": "CV", "cabo verde": "CV",
  "korea republic": "KR", "republic of korea": "KR", "korea dpr": "KP", "north korea": "KP", "russian federation": "RU", "iran islamic republic of": "IR",
  "kingdom of denmark": "DK", "republic of ireland": "IE", ireland: "IE", usa: "US", "united states of america": "US", "the gambia": "GM", gambia: "GM",
  eswatini: "SZ", swaziland: "SZ", "north macedonia": "MK", macedonia: "MK", "fyr macedonia": "MK", "sao tome and principe": "ST", "state of palestine": "PS",
  palestine: "PS", syria: "SY", "united kingdom of great britain and northern ireland": "GB", "great britain": "GB", "kingdom of spain": "ES",
  "kingdom of belgium": "BE", "kingdom of morocco": "MA", "french republic": "FR", "federal republic of germany": "DE", "guinea bissau": "GW",
  "east timor": "TL", "timor leste": "TL", "vatican city": "VA", "st kitts and nevis": "KN", "st lucia": "LC", "st vincent and the grenadines": "VC",
  "trinidad and tobago": "TT", "antigua and barbuda": "AG", "curacao": "CW", "turks and caicos islands": "TC", "faroe islands": "FO", kosovo: "XK",
};

/** UK home nations have their own flags (emoji tag sequences) and play as separate countries. */
const HOME_NATIONS: Record<string, Country> = {
  england: { code: "GB-ENG", flag: "\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}", name: "Angleterre" },
  scotland: { code: "GB-SCT", flag: "\u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}", name: "Écosse" },
  wales: { code: "GB-WLS", flag: "\u{1F3F4}\u{E0067}\u{E0062}\u{E0077}\u{E006C}\u{E0073}\u{E007F}", name: "Pays de Galles" },
  "northern ireland": { code: "GB-NIR", flag: "\u{1F1EC}\u{1F1E7}", name: "Irlande du Nord" },
};

let byName: Map<string, string> | null = null;
function nameIndex(): Map<string, string> {
  if (byName) return byName;
  byName = new Map(Object.entries(ALIASES));
  const en = new Intl.DisplayNames(["en"], { type: "region" });
  const fr = new Intl.DisplayNames(["fr"], { type: "region" });
  const A = 65;
  for (let i = 0; i < 26; i++) for (let j = 0; j < 26; j++) {
    const code = String.fromCharCode(A + i, A + j);
    for (const d of [en, fr]) {
      let n: string | undefined;
      try { n = d.of(code); } catch { n = undefined; }
      if (n && n !== code && !byName.has(fold(n))) byName.set(fold(n), code);
    }
  }
  return byName;
}

export function flagOf(code: string): string {
  return /^[A-Z]{2}$/.test(code) ? String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)) : "";
}

const frNames = typeof Intl !== "undefined" ? new Intl.DisplayNames(["fr"], { type: "region" }) : null;

export function countryFromCode(code: string): Country | null {
  if (!/^[A-Z]{2}$/.test(code)) return null;
  const name = frNames?.of(code);
  return name && name !== code ? { code, flag: flagOf(code), name } : null;
}

/** Country from a nationality as written by Wikidata / API-Football (first one when several), or null. */
export function countryFromNationality(nationality: string | null | undefined): Country | null {
  if (!nationality) return null;
  const key = fold(nationality.split(/[,/;]/)[0]);
  if (!key) return null;
  if (HOME_NATIONS[key]) return HOME_NATIONS[key];
  const code = nameIndex().get(key);
  return code ? countryFromCode(code) : null;
}

/** International calling code → country (most used code when shared: +1 US, +7 Russia, +44 UK). */
const DIAL: Record<string, string> = {
  "1": "US", "7": "RU", "20": "EG", "27": "ZA", "30": "GR", "31": "NL", "32": "BE", "33": "FR", "34": "ES", "36": "HU", "39": "IT", "40": "RO", "41": "CH",
  "43": "AT", "44": "GB", "45": "DK", "46": "SE", "47": "NO", "48": "PL", "49": "DE", "51": "PE", "52": "MX", "53": "CU", "54": "AR", "55": "BR", "56": "CL",
  "57": "CO", "58": "VE", "60": "MY", "61": "AU", "62": "ID", "63": "PH", "64": "NZ", "65": "SG", "66": "TH", "81": "JP", "82": "KR", "84": "VN", "86": "CN",
  "90": "TR", "91": "IN", "92": "PK", "93": "AF", "94": "LK", "98": "IR", "211": "SS", "212": "MA", "213": "DZ", "216": "TN", "218": "LY", "220": "GM",
  "221": "SN", "222": "MR", "223": "ML", "224": "GN", "225": "CI", "226": "BF", "227": "NE", "228": "TG", "229": "BJ", "230": "MU", "231": "LR", "232": "SL",
  "233": "GH", "234": "NG", "235": "TD", "236": "CF", "237": "CM", "238": "CV", "240": "GQ", "241": "GA", "242": "CG", "243": "CD", "244": "AO", "245": "GW",
  "249": "SD", "250": "RW", "251": "ET", "252": "SO", "253": "DJ", "254": "KE", "255": "TZ", "256": "UG", "257": "BI", "258": "MZ", "260": "ZM", "261": "MG",
  "262": "RE", "263": "ZW", "264": "NA", "265": "MW", "266": "LS", "267": "BW", "268": "SZ", "269": "KM", "291": "ER", "297": "AW", "299": "GL",
  "350": "GI", "351": "PT", "352": "LU", "353": "IE", "354": "IS", "355": "AL", "356": "MT", "357": "CY", "358": "FI", "359": "BG", "370": "LT", "371": "LV",
  "372": "EE", "373": "MD", "374": "AM", "375": "BY", "376": "AD", "377": "MC", "378": "SM", "380": "UA", "381": "RS", "382": "ME", "383": "XK", "385": "HR",
  "386": "SI", "387": "BA", "389": "MK", "420": "CZ", "421": "SK", "423": "LI", "502": "GT", "503": "SV", "504": "HN", "505": "NI", "506": "CR", "507": "PA",
  "509": "HT", "590": "GP", "591": "BO", "592": "GY", "593": "EC", "594": "GF", "595": "PY", "596": "MQ", "597": "SR", "598": "UY", "599": "CW",
  "852": "HK", "853": "MO", "855": "KH", "856": "LA", "880": "BD", "886": "TW", "960": "MV", "961": "LB", "962": "JO", "963": "SY", "964": "IQ", "965": "KW",
  "966": "SA", "967": "YE", "968": "OM", "970": "PS", "971": "AE", "972": "IL", "973": "BH", "974": "QA", "975": "BT", "976": "MN", "977": "NP", "992": "TJ",
  "993": "TM", "994": "AZ", "995": "GE", "996": "KG", "998": "UZ",
};

/** Country of the first phone number written in international format (+33…), or null. */
export function countryFromPhones(phones: string[] | null | undefined): Country | null {
  for (const p of phones ?? []) {
    const t = p.trim();
    if (!t.startsWith("+") && !t.startsWith("00")) continue;
    const d = t.replace(/^00/, "").replace(/\D/g, "");
    const cc = [3, 2, 1].map((n) => d.slice(0, n)).find((x) => DIAL[x]);
    const c = cc ? countryFromCode(DIAL[cc]) : null;
    if (c) return c;
  }
  return null;
}

/** Country shown for a contact: national team first, then nationality, then the phone's country code. */
export function contactCountry(
  r: { nationalTeam?: { country: string; senior: boolean } | null; nationality?: string | null } | null | undefined,
  phones?: string[] | null,
): (Country & { why: string }) | null {
  const nt = countryFromNationality(r?.nationalTeam?.country);
  if (nt) return { ...nt, why: r!.nationalTeam!.senior ? "Sélection nationale" : "Sélection nationale (jeunes)" };
  const nat = countryFromNationality(r?.nationality);
  if (nat) return { ...nat, why: "Nationalité" };
  if (r?.nationality) return null;
  const ph = countryFromPhones(phones);
  return ph ? { ...ph, why: "D'après l'indicatif téléphonique" } : null;
}
