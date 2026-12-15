import { type NextRequest } from "next/server";
import { q } from "@/lib/db";
import { guardAdmin, isUuid, jsonError, ok, readJson } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Row = { id: string; name: string; label: string | null; phones: string[]; emails: string[]; role: string | null; category: string | null; status: string | null; cleanup_ok: boolean };

const ROLE_WORD = /\b(assistant|asisstan|manager|academy|coach|scout|agent|director|directeur|sportdirector|club|fc|player|joueur|number|valid|team|staff|office|secretary|president)\b/i;
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
const tail = (p: string) => p.replace(/\D/g, "").slice(-9);

/** Clean-up worklist: suspicious names, numbers shared by several contacts, contacts without any number, same-name duplicates. */
export async function GET(req: NextRequest) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const rows = await q<Row>(`SELECT id, name, label, phones, emails, role, result->>'category' AS category, result->>'statusText' AS status, cleanup_ok FROM rc_contacts ORDER BY name`);
  const live = rows.filter((r) => !r.cleanup_ok);
  const brief = (r: Row) => ({ id: r.id, name: r.name, label: r.label, phones: r.phones, emails: r.emails, role: r.role, category: r.category, status: r.status });

  const names = live.filter((r) => fold(r.name).split(" ").filter(Boolean).length < 2 || ROLE_WORD.test(r.name) || /\d/.test(r.name)).map(brief);
  const noPhone = live.filter((r) => !r.phones.length && !r.emails.length).map(brief);

  const byPhone = new Map<string, Row[]>();
  for (const r of rows) for (const p of r.phones) { const k = tail(p); if (k.length >= 8) byPhone.set(k, [...(byPhone.get(k) ?? []), r]); }
  const shared = [...byPhone.entries()].filter(([, v]) => v.length > 1 && v.some((r) => !r.cleanup_ok)).map(([phone, v]) => ({ phone, contacts: v.map(brief) }));

  const byName = new Map<string, Row[]>();
  for (const r of rows) { const k = fold(r.name).split(" ").sort().join(" "); if (k.length > 3) byName.set(k, [...(byName.get(k) ?? []), r]); }
  const dupes = [...byName.values()].filter((v) => v.length > 1 && v.some((r) => !r.cleanup_ok)).map((v) => ({ contacts: v.map(brief) }));

  return ok({ names, noPhone, shared, dupes });
}

/** Mark contacts as reviewed (kept as they are): { ids } */
export async function POST(req: NextRequest) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const b = await readJson<{ ids?: string[] }>(req);
  const ids = (b?.ids ?? []).filter((x) => typeof x === "string" && isUuid(x));
  if (!ids.length) return jsonError("Aucun contact.", 400);
  const r = await q("UPDATE rc_contacts SET cleanup_ok = true WHERE id = ANY($1::uuid[]) RETURNING id", [ids]);
  return ok({ done: r.length });
}
