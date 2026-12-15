import { type NextRequest } from "next/server";
import type { ContactRow } from "@/lib/contacts";
import { q } from "@/lib/db";
import { enrichContact } from "@/lib/enrich";
import { guardAdmin, isUuid, jsonError, ok } from "@/lib/server";
import { qidForTransfermarktUrl } from "@/lib/wikidata";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Ask the enrichment model who this contact is. Returns a proposal (+ Wikidata QID when the Transfermarkt URL maps to one). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ cid: string }> }) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const { cid } = await params;
  if (!isUuid(cid)) return jsonError("Introuvable.", 404);
  const [c] = await q<ContactRow>("SELECT * FROM rc_contacts WHERE id = $1", [cid]);
  if (!c) return jsonError("Introuvable.", 404);
  try {
    const proposal = await enrichContact(c);
    const qid = proposal.transfermarktUrl ? await qidForTransfermarktUrl(proposal.transfermarktUrl).catch(() => null) : null;
    return ok({ proposal, qid });
  } catch (e) {
    return jsonError(e instanceof Error ? e.message : "Erreur IA.", 502);
  }
}
