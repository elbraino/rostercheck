/** Client-side contact parsing: CSV, XLSX, vCard, pasted text. Contact files never leave the browser; only names (and optional hints) are sent. */
import Papa from "papaparse";
import type { ContactInput } from "./types";
import { cleanName, detectRole } from "./roles";

export type ParsedContact = Omit<ContactInput, "ref">;

const NAME_KEYS = ["name", "nom complet", "full name", "fullname", "nom", "joueur", "player", "display name", "contact"];
const FIRST_KEYS = ["first name", "firstname", "prenom", "prénom", "given name"];
const LAST_KEYS = ["last name", "lastname", "surname", "nom de famille", "family name"];
const YEAR_KEYS = ["birth year", "annee", "année", "annee de naissance", "année de naissance", "year", "dob", "date de naissance", "birthday", "birth date", "naissance"];
const CLUB_KEYS = ["club", "team", "equipe", "équipe"];
const PHONE_KEYS = ["phone", "telephone", "téléphone", "tel", "mobile", "portable", "gsm", "whatsapp", "phone number"];
const EMAIL_KEYS = ["email", "e-mail", "mail", "courriel", "email address"];
const NAT_KEYS = ["nationality", "nationalite", "nationalité", "pays", "country"];

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[_\-.]+/g, " ").trim();

function findKey(headers: string[], keys: string[]): string | undefined {
  const nk = keys.map(norm);
  return headers.find((h) => nk.includes(norm(h))) ?? headers.find((h) => nk.some((k) => k.length >= 4 && norm(h).includes(k)));
}

export function extractYear(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  if (v instanceof Date && !isNaN(v.getTime())) return v.getFullYear();
  const m = String(v).match(/\b(19[4-9]\d|20[01]\d)\b/);
  return m ? Number(m[1]) : null;
}

/** Drop obvious non-person entries and junk. */
export function looksLikePerson(name: string): boolean {
  const n = name.trim();
  if (n.length < 3 || n.length > 80) return false;
  if (/^[+\d\s().-]+$/.test(n)) return false; // phone number only
  if (/@/.test(n)) return false;
  return /\p{L}{2,}/u.test(n);
}

export function fromRows(rows: Record<string, unknown>[]): ParsedContact[] {
  if (!rows.length) return [];
  const headers = Object.keys(rows[0]);
  const nameK = findKey(headers, NAME_KEYS);
  const firstK = findKey(headers, FIRST_KEYS);
  let lastK = findKey(headers, LAST_KEYS);
  const yearK = findKey(headers, YEAR_KEYS);
  const clubK = findKey(headers, CLUB_KEYS);
  const natK = findKey(headers, NAT_KEYS);
  const phoneKs = headers.filter((h) => PHONE_KEYS.some((k) => norm(h) === norm(k) || norm(h).includes(norm(k)) && norm(k).length >= 5));
  const emailKs = headers.filter((h) => EMAIL_KEYS.some((k) => norm(h) === norm(k) || norm(h).includes("mail")));
  // French exports: "Prénom" + "Nom" means Nom is the family name
  if (firstK && !lastK && nameK && nameK !== firstK && norm(nameK) === "nom") lastK = nameK;
  const out: ParsedContact[] = [];
  for (const r of rows) {
    const str = (k?: string) => (k && r[k] !== undefined && r[k] !== null ? String(r[k]).trim() : "");
    let name = firstK || lastK ? `${str(firstK)} ${str(lastK)}`.trim() : "";
    if (!name && nameK && nameK !== firstK && nameK !== lastK) name = str(nameK);
    if (!name) name = str(headers[0]);
    if (!looksLikePerson(name)) continue;
    out.push({ name, birthYear: extractYear(yearK ? r[yearK] : null), club: str(clubK) || null, nationality: str(natK) || null, phones: phoneKs.flatMap((k) => str(k).split(/[,;/]/)).filter(Boolean), emails: emailKs.flatMap((k) => str(k).split(/[,;\s]+/)).filter((e) => e.includes("@")) });
  }
  return out;
}

export function parseCsv(text: string): ParsedContact[] {
  const res = Papa.parse<Record<string, unknown>>(text.replace(/^﻿/, ""), { header: true, skipEmptyLines: true, transformHeader: (h) => h.trim() });
  const known = [...NAME_KEYS, ...FIRST_KEYS, ...LAST_KEYS, ...YEAR_KEYS, ...CLUB_KEYS, ...NAT_KEYS].map(norm);
  const hasHeader = res.meta.fields?.some((f) => known.includes(norm(f)));
  if (hasHeader) return fromRows(res.data);
  // Headerless file: first column is the name
  const raw = Papa.parse<string[]>(text, { skipEmptyLines: true });
  return raw.data.map((r) => ({ name: (r[0] ?? "").trim(), birthYear: extractYear(r[1]), club: r[2]?.trim() || null })).filter((c) => looksLikePerson(c.name));
}

function unfoldVcf(text: string): string[] {
  return text.replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "").split("\n");
}

function decodeVcfValue(line: string): string {
  const i = line.indexOf(":");
  const params = line.slice(0, i).toUpperCase();
  let value = line.slice(i + 1);
  if (params.includes("ENCODING=QUOTED-PRINTABLE")) {
    const bytes: number[] = [];
    const s = value.replace(/=\n/g, "");
    for (let k = 0; k < s.length; k++) {
      if (s[k] === "=" && /^[0-9A-F]{2}$/i.test(s.slice(k + 1, k + 3))) {
        bytes.push(parseInt(s.slice(k + 1, k + 3), 16));
        k += 2;
      } else bytes.push(s.charCodeAt(k));
    }
    value = new TextDecoder().decode(new Uint8Array(bytes));
  }
  return value.replace(/\\,/g, ",").replace(/\;/g, ";").replace(/\\n/gi, " ").trim();
}

export function parseVcf(text: string): ParsedContact[] {
  const out: ParsedContact[] = [];
  let cur: { fn?: string; n?: string; bday?: string; org?: string; tel: string[]; email: string[] } | null = null;
  for (const line of unfoldVcf(text)) {
    const key = line.split(/[;:]/)[0].toUpperCase().replace(/^ITEM\d+\./, "");
    if (key === "BEGIN" && /VCARD/i.test(line)) cur = { tel: [], email: [] };
    else if (key === "END" && cur) {
      let name = cur.fn ?? "";
      if (!name && cur.n) {
        const [last = "", first = ""] = cur.n.split(";");
        name = `${first} ${last}`.trim();
      }
      const org = cur.org?.split(";")[0] || null;
      if (looksLikePerson(name)) {
        const label = org ? `${name} · ${org}` : name;
        out.push({ name: cleanName(name).name, label, role: detectRole(label), birthYear: extractYear(cur.bday), club: org, nationality: null, phones: cur.tel, emails: cur.email });
      }
      cur = null;
    } else if (cur) {
      if (key === "FN") cur.fn = decodeVcfValue(line);
      else if (key === "N") cur.n = decodeVcfValue(line);
      else if (key === "BDAY") cur.bday = decodeVcfValue(line);
      else if (key === "ORG") cur.org = decodeVcfValue(line);
      else if (key === "TEL") {
        const waid = line.match(/waid=(\d+)/i);
        cur.tel.push(waid ? "+" + waid[1] : decodeVcfValue(line));
      } else if (key === "EMAIL") cur.email.push(decodeVcfValue(line));
    }
  }
  return out;
}

/** One contact per line. Optional "; 2001; Club" or ", 2001" after the name. */
export function parsePaste(text: string): ParsedContact[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const parts = l.split(/\s*[;|\t]\s*/);
      let name = parts[0];
      let birthYear = extractYear(parts[1]);
      if (!birthYear) {
        const m = name.match(/^(.*?)[,\s(]+((?:19|20)\d{2})\)?$/);
        if (m) {
          name = m[1];
          birthYear = Number(m[2]);
        }
      }
      const label = l;
      const cleaned = cleanName(name.trim()).name;
      return { name: cleaned, label: label !== cleaned ? label : null, role: detectRole(label), birthYear, club: parts[2]?.trim() || null, nationality: null };
    })
    .filter((c) => looksLikePerson(c.name));
}

export function dedupe(list: ParsedContact[]): ParsedContact[] {
  const byKey = new Map<string, ParsedContact>();
  for (const c of list) {
    const k = `${norm(c.name)}|${c.birthYear ?? ""}`;
    const prev = byKey.get(k);
    if (!prev) {
      byKey.set(k, { ...c, phones: [...(c.phones ?? [])], emails: [...(c.emails ?? [])] });
      continue;
    }
    for (const p of c.phones ?? []) if (!prev.phones!.includes(p)) prev.phones!.push(p);
    for (const e of c.emails ?? []) if (!prev.emails!.includes(e)) prev.emails!.push(e);
    if (!prev.club && c.club) prev.club = c.club;
    if ((!prev.label || prev.label === prev.name) && c.label) prev.label = c.label;
  }
  return [...byKey.values()];
}

export async function parseFile(file: File): Promise<ParsedContact[]> {
  const name = file.name.toLowerCase();
  if (file.size > 10 * 1024 * 1024) throw new Error("Fichier trop volumineux (max 10 Mo).");
  if (name.endsWith(".vcf") || name.endsWith(".vcard")) return dedupe(parseVcf(await file.text()));
  if (name.endsWith(".xlsx")) {
    const { default: readXlsxFile } = await import("read-excel-file");
    const rows = await readXlsxFile(file);
    if (!rows.length) return [];
    const header = rows[0].map((h, i) => (h === null || h === undefined || h === "" ? `col${i}` : String(h)));
    const objects = rows.slice(1).map((r) => Object.fromEntries(header.map((h, i) => [h, r[i]])));
    return dedupe(fromRows(objects));
  }
  if (name.endsWith(".csv") || name.endsWith(".txt") || name.endsWith(".tsv")) return dedupe(parseCsv(await file.text()));
  throw new Error("Format non pris en charge. Utilisez .csv, .xlsx ou .vcf.");
}
