import type { Metadata } from "next";
import { Landing } from "@/components/Landing";

export const metadata: Metadata = { title: "Mercato.help", robots: { index: false, follow: false } };

export default function Page() {
  return <Landing />;
}
