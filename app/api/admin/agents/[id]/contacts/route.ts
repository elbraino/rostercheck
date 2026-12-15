import crypto from "node:crypto";
import { type NextRequest } from "next/server";
import { q, tx } from "@/lib/db";
import { cacheKey } from "@/lib/normalize";
import { cleanName, detectRole } from "@/lib/roles";
import { guardAdmin, isUuid, jsonError, ok, readJson } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type In = { name?: unknown; label?: unknown; birthYear?: unknown; club?: unknown; nationality?: unknown };
const MAX = 5000;

/** Bulk add contacts (already parsed client-side). Duplicates (same name + birth year) are skipped. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const { id } = await params;
  if (!isUuid(id)) return jsonError("Introuvable.", 404);
  const b = await readJson<{ contacts?: In[] }>(req);
  if (!Array.isArray(b?.contacts) || !b.contacts.length) return jsonError("Aucun contact.", 400);
  if (b.contacts.length > MAX) return jsonError(`Maximum ${MAX} contacts par import.`, 400);
  const [agent] = await q("SELECT id FROM rc_agents WHERE id = $1", [id]);
  if (!agent) return jsonError("Introuvable.", 404);

  const existing = new Set((await q<{ name: string; birth_year: number | null }>("SELECT name, birth_year FROM rc_contacts WHERE agent_id = $1", [id])).map((r) => cacheKey(r.name, r.birth_year)));
  const rows: [string, string, number | null, string | null, string | null, string | null, string][] = [];
  for (const c of b.contacts) {
    const label = typeof c.label === "string" && c.label.trim() ? c.label.trim().slice(0, 200) : null;
    const name = typeof c.name === "string" && c.name.trim() ? c.name.trim().slice(0, 120) : label ? cleanName(label).name.slice(0, 120) : "";
    if (name.length < 2) continue;
    const by = Number(c.birthYear);
    const birthYear = Number.isInteger(by) && by > 1940 && by < 2020 ? by : null;
    const key = cacheKey(name, birthYear);
    if (existing.has(key)) continue;
    existing.add(key);
    rows.push([crypto.randomUUID(), name, birthYear, typeof c.club === "string" && c.club.trim() ? c.club.trim().slice(0, 80) : null, typeof c.nationality === "string" && c.nationality.trim() ? c.nationality.trim().slice(0, 60) : null, label, detectRole(label ?? name)]);
  }
  await tx(async (cl) => {
    for (const r of rows) await cl.query("INSERT INTO rc_contacts (id, agent_id, name, birth_year, club, nationality, label, role) VALUES ($1,$5,$2,$3,$4,$6,$7,$8)", [r[0], r[1], r[2], r[3], id, r[4], r[5], r[6]]);
  });
  return ok({ added: rows.length, skipped: b.contacts.length - rows.length, ids: rows.map((r) => r[0]) });
}
