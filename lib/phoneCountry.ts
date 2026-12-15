/** Phone country code → country name as Wikidata labels nationalities (English). Used only as a tie-breaker. */
const CC: Record<string, string> = {
  "1": "United States", "7": "Russia", "20": "Egypt", "27": "South Africa", "30": "Greece", "31": "Netherlands", "32": "Belgium", "33": "France", "34": "Spain",
  "36": "Hungary", "39": "Italy", "40": "Romania", "41": "Switzerland", "43": "Austria", "44": "United Kingdom", "45": "Denmark", "46": "Sweden", "47": "Norway",
  "48": "Poland", "49": "Germany", "51": "Peru", "52": "Mexico", "54": "Argentina", "55": "Brazil", "56": "Chile", "57": "Colombia", "58": "Venezuela",
  "61": "Australia", "81": "Japan", "82": "South Korea", "90": "Turkey", "212": "Morocco", "213": "Algeria", "216": "Tunisia", "221": "Senegal",
  "225": "Ivory Coast", "233": "Ghana", "234": "Nigeria", "237": "Cameroon", "351": "Portugal", "352": "Luxembourg", "353": "Ireland", "357": "Cyprus",
  "359": "Bulgaria", "370": "Lithuania", "380": "Ukraine", "381": "Serbia", "385": "Croatia", "386": "Slovenia", "387": "Bosnia and Herzegovina",
  "420": "Czech Republic", "421": "Slovakia", "598": "Uruguay", "962": "Jordan", "966": "Saudi Arabia", "971": "United Arab Emirates", "972": "Israel", "974": "Qatar",
};
const ALIASES: Record<string, string[]> = { "United Kingdom": ["england", "scotland", "wales", "northern ireland"], "Netherlands": ["kingdom of the netherlands"], "Ivory Coast": ["côte d'ivoire", "cote d'ivoire"] };

export function phoneCountries(phones: string[] | undefined): string[] {
  const out = new Set<string>();
  for (const p of phones ?? []) {
    if (!p.startsWith("+")) continue;
    const d = p.slice(1).replace(/\D/g, "");
    const cc = [3, 2, 1].map((n) => d.slice(0, n)).find((x) => CC[x]);
    if (cc) out.add(CC[cc]);
  }
  return [...out];
}

export function sameCountry(nationality: string | null | undefined, countries: string[]): boolean {
  if (!nationality) return false;
  const n = nationality.toLowerCase();
  return countries.some((c) => n.includes(c.toLowerCase()) || (ALIASES[c] ?? []).some((a) => n.includes(a)));
}
