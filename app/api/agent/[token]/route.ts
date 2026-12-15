import { type NextRequest } from "next/server";
import { validToken } from "@/lib/access";
import { loadAgentView } from "@/lib/agentView";
import { jsonError, ok } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!validToken(token)) return jsonError("Lien invalide.", 404);
  try {
    const view = await loadAgentView(token);
    return view ? ok(view) : jsonError("Lien invalide.", 404);
  } catch (e) {
    console.error(e);
    return jsonError("Service indisponible.", 503);
  }
}
