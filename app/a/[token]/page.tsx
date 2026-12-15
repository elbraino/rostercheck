import type { Metadata } from "next";
import AgentPortal from "@/components/AgentPortal";

export const metadata: Metadata = { title: "Mercato.help · Votre carnet", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <AgentPortal token={token} />;
}
