import { type NextRequest, NextResponse } from "next/server";
import { validToken } from "@/lib/access";

export const runtime = "nodejs";

/** Per-user manifest: the installed app opens straight on the user's own book. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!validToken(token)) return new NextResponse("Not found", { status: 404 });
  const body = {
    id: "/a/",
    name: "Mercato.help",
    short_name: "Mercato",
    start_url: `/a/${token}`,
    scope: "/",
    display: "standalone",
    background_color: "#0f1d17",
    theme_color: "#0f1d17",
    lang: "fr",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
  return new NextResponse(JSON.stringify(body), { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "private, max-age=3600", "Referrer-Policy": "no-referrer" } });
}
