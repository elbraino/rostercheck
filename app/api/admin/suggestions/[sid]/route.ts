import { type NextRequest } from "next/server";
import { resolveSuggestion } from "@/lib/suggestions";
import { guardAdmin, isUuid, jsonError, ok, readJson } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(req: NextRequest, { params }: { params: Promise<{ sid: string }> }) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const { sid } = await params;
  const b = await readJson<{ action?: "approve" | "reject"; value?: string }>(req);
  if (!isUuid(sid) || !["approve", "reject"].includes(b?.action ?? "")) return jsonError("Requête invalide.", 400);
  return (await resolveSuggestion(sid, b!.action!, b!.value)) ? ok({ ok: true }) : jsonError("Introuvable.", 404);
}
