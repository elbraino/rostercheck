import { type NextRequest } from "next/server";
import { resolveSuggestion } from "@/lib/suggestions";
import { guardAdmin, isUuid, jsonError, ok, readJson } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Same action on several proposals. Rejections: up to 500 per call; approvals re-classify, so up to 10 per call (the UI loops). */
export async function POST(req: NextRequest) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const b = await readJson<{ ids?: string[]; action?: "approve" | "reject" }>(req);
  const action = b?.action;
  if (action !== "approve" && action !== "reject") return jsonError("Requête invalide.", 400);
  const ids = (b?.ids ?? []).filter((x) => typeof x === "string" && isUuid(x)).slice(0, action === "approve" ? 10 : 500);
  if (!ids.length) return jsonError("Aucune proposition.", 400);
  let done = 0;
  if (action === "approve") {
    for (let i = 0; i < ids.length; i += 3) {
      const r = await Promise.all(ids.slice(i, i + 3).map((id) => resolveSuggestion(id, "approve").catch(() => false)));
      done += r.filter(Boolean).length;
    }
  } else {
    for (const id of ids) if (await resolveSuggestion(id, "reject")) done++;
  }
  return ok({ done, skipped: ids.length - done });
}
