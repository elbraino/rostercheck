import { type NextRequest } from "next/server";
import { applyVerification } from "@/lib/verify";
import { guardAdmin, isUuid, jsonError, ok, readJson } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(req: NextRequest, { params }: { params: Promise<{ cid: string }> }) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const { cid } = await params;
  const b = await readJson<{ ok?: boolean }>(req);
  if (!isUuid(cid) || typeof b?.ok !== "boolean") return jsonError("Requête invalide.", 400);
  return ok({ result: await applyVerification(cid, b.ok, { id: null, name: "admin" }) });
}
