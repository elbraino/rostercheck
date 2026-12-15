/** Role detection and name cleanup for contacts saved in phones ("Carlos Carneiro Sportdirector Pacos Ferreira"). Pure, shared by client and server. */
import type { ContactRole } from "./types";

const fold = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ı/g, "i").replace(/ø/gi, "o").replace(/ß/g, "ss").replace(/ł/g, "l").toLowerCase();
export const normText = (s: string) => fold(s).replace(/['’`´‘]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

const ROLE: Record<Exclude<ContactRole, "club" | "unknown">, string[]> = {
  player: ["spieler", "player", "playe", "futbolcu", "footballer", "striker", "winger", "midfielder", "centerback", "center back", "centre back", "goleiro", "joueur", "forward", "defender", "goalkeeper", "orta saha", "stoper", "forvet", "kaleci", "attaquant", "milieu", "left back", "right back", "fullback", "calciatore", "jugador", "oyuncu", "futebolista"],
  agent: ["agent", "agenr", "agency", "agencia", "agence", "menajer", "management", "mgmt", "intermediary", "sports agency", "uniq sports", "unique sports", "sports group", "procuratore", "empresario"],
  coach: ["trainer", "coach", "antrenor", "hoca", "allenatore", "entrenador", "tecnico", "head coach", "tw trainer", "co trainer", "assistant coach"],
  scout: ["scout", "chefscout", "recruteur", "recrutement", "recruitment", "chief scout", "osservatore", "scouting"],
  director: ["sportdirector", "sportdirektor", "sports director", "sporting director", "sportif direktor", "sportif director", "directeur sportif", "director", "directeur", "direktor", "direttore", "ceo", "coo", "president", "presidente", "prasident", "baskan", "baskani", "chairman", "owner", "vice president", "vize president", "transfer komite", "coordinador", "coordinator", "head of", "advisor", "consult", "general manager", "vorstand", "geschaftsfuhrer", "technischer", "kaufmannischer", "sportvorstand", "dueno", "sd", "td", "dof", "gm", "ds"],
  staff: ["team manager", "teammanager", "academy", "admin", "communication", "secretary", "team operations", "physio", "analyst", "doctor", "media", "commercial", "office", "nachwuchs", "formation", "u19", "u21", "u17"],
  other: ["chp", "akp", "milletvekili", "kuzen", "abi", "abla", "hanim", "acil durum", "avukat", "avukati", "tv", "gazeteci", "journalist", "crypto", "annem", "babam", "teyze", "dayi", "amca"],
};
const PRIORITY: ContactRole[] = ["player", "agent", "coach", "scout", "director", "staff", "other", "club"];
const CLUB_MANAGER = /(team ?manager|club manager|fc manager|general manager|operations manager|commercial manager)/;
export const CLUBWORDS = new Set(["fc", "cf", "sc", "ac", "sv", "fk", "club", "united", "city", "athletic", "spor", "calcio", "sporting", "real", "dynamo", "dinamo", "olympique", "as", "us", "rc", "cd", "ud", "vfl", "vfb", "tsv", "bk", "if", "ik", "sk", "nk", "hnk", "ks", "afc", "cfc", "town", "rovers", "wanderers", "albion", "county", "mail", "rb", "ss", "ssc", "ogc", "fsv", "kv", "krc", "gd", "cs", "ca", "sd", "ud", "aek", "pfc", "bsc", "hsv", "fcm"]);
export const COUNTRY = new Set("france frankreich frankrijk italy italien italia germ germany deutschland spain spanien spn espana portugal brasilien brazil brezilya colombie colombia argentinien argentina uruguay bolivien chile ecuador ekuador mexico usa england schweiz switzerland swiss osterreich austria belgien belgium holland netherland netherlands norwegen norvege schweden sweden danemark denmark japan sudkorea korea turkey turkiye greece cyprus malta rumanien romania bulgaria serbien kroatien croatia bosnien slowenien tschechien cze ukraine russia polen poland ungarn hungary israel qatar uae australien australia nigeria nijerya ghana senegal fildisi morocco maroc marokko algeria tunisia egypt luxemburg luxembourg iceland island finland scotland wales ireland canada mls china india zambia tanzania paraguay peru venezuela georgien gurcistan azerbaijan ispanya italya almanya fransa ingiltere hollanda portekiz yunanistan regionalliga".split(" "));

const hasKw = (t: string, kw: string) => new RegExp(`(?<![a-z0-9])${kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-z0-9])`).test(t);

export function detectRole(raw: string): ContactRole {
  const t = normText(raw);
  const found = new Set<ContactRole>();
  if (hasKw(t, "manager") && !CLUB_MANAGER.test(t)) found.add("agent"); // "X Manager Y" = agent of Y in these exports
  for (const [role, kws] of Object.entries(ROLE) as [ContactRole, string[]][]) if (kws.some((k) => hasKw(t, k))) found.add(role);
  if (/(?<![a-z])(dm|zm|rv|lv|iv|om|st|cb|lb|rb)(?![a-z])/.test(t) && t.includes("spieler")) found.add("player");
  if (!found.size && /club mail|^club /.test(t)) found.add("club");
  return PRIORITY.find((r) => found.has(r)) ?? "unknown";
}

const STOP = new Set<string>([...Object.values(ROLE).flat(), "manager", "manageri", "menajer", "nan", "null", "mobil", "sct", "sec", "vice", "pres"]);
const EMOJI = /[\u{1F000}-\u{1FFFF}\u{E0000}-\u{E007F}☀-➿️]/gu;

/** "Carlos Carneiro Sportdirector Pacos Ferreira" → { name: "Carlos Carneiro", hints: ["Pacos Ferreira"] } */
export function cleanName(label: string): { name: string; hints: string[] } {
  let s = label.replace(EMOJI, " ");
  const hints: string[] = [];
  s = s.replace(/\(([^)]*)\)?/g, (_m, h) => (hints.push(h), " "));
  const parts = s.split(/\s*[/|#·•]\s*|\s+-\s+/);
  hints.push(...parts.slice(1));
  const toks = parts[0].trim().replace(/^club\s+((sd|sct|ceo|td|gm|dof|pres(ident)?|sec|vice|admin|u21|u19)\s+)?/i, "").split(/\s+/).filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < toks.length; i++) {
    const nt = normText(toks[i]);
    if (!nt) continue;
    const two = normText(toks.slice(i, i + 2).join(" "));
    if (STOP.has(nt) || STOP.has(two) || COUNTRY.has(nt) || COUNTRY.has(two) || /^\d+$/.test(nt)) {
      hints.push(toks.slice(i + 1).join(" "));
      break;
    }
    const tok = toks[i].replace(/^[.,;:"']+|[.,;:"']+$/g, "");
    if (tok && (!out.length || normText(out[out.length - 1]) !== nt)) out.push(tok);
  }
  for (let i = 2; i < out.length; i++) {
    if (CLUBWORDS.has(normText(out[i]))) {
      hints.push(out.slice(i - 1).join(" "));
      out.length = i >= 3 ? 2 : i;
      break;
    }
  }
  let name = out.slice(0, 5).join(" ").trim();
  if (name === name.toLowerCase() || name === name.toUpperCase()) name = name.split(" ").map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(" ");
  return { name: name || label.trim(), hints: hints.map((h) => h.trim()).filter((h) => h && normText(h) !== "nan") };
}

export const ROLE_LABEL: Record<ContactRole, string> = {
  player: "Joueur", agent: "Agent / intermédiaire", coach: "Entraîneur", director: "Dirigeant / directeur sportif",
  scout: "Scout / recrutement", staff: "Staff club", club: "Club (standard)", other: "Personnel / autre", unknown: "Non précisé",
};
