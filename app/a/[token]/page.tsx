import type { Metadata } from "next";
import AgentPortal from "@/components/AgentPortal";

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  return {
    title: "Mercato.help",
    robots: { index: false, follow: false },
    referrer: "no-referrer",
    manifest: `/a/${encodeURIComponent(token)}/manifest.webmanifest`,
    appleWebApp: { capable: true, title: "Mercato", statusBarStyle: "black-translucent" },
  };
}

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <AgentPortal token={token} />;
}
