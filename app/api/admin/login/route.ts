import { NextResponse, type NextRequest } from "next/server";
import { ADMIN_COOKIE, adminCookieValue, checkAdminToken } from "@/lib/access";
import { q } from "@/lib/db";
import { jsonError, readJson, sameOrigin } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return jsonError("Origine refusée.", 403);
  const ip = req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "?";
  const key = `login:${ip}`;
  const recent = await q<{ n: number }>("SELECT COUNT(*)::int AS n FROM rc_redeem_attempts WHERE key = $1 AND created_at > now() - interval '15 minutes'", [key]);
  if ((recent[0]?.n ?? 0) >= 8) return jsonError("Trop de tentatives. Réessayez plus tard.", 429);
  const body = await readJson<{ token?: string }>(req);
  if (!body?.token || !checkAdminToken(body.token)) {
    await q("INSERT INTO rc_redeem_attempts (key) VALUES ($1)", [key]);
    return jsonError("Identifiant invalide.", 401);
  }
  const { value, maxAge } = adminCookieValue();
  const res = NextResponse.json({ ok: true });
  res.cookies.set(ADMIN_COOKIE, value, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge });
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(ADMIN_COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}
