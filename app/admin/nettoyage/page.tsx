import type { Metadata } from "next";
import AdminCleanup from "@/components/AdminCleanup";

export const metadata: Metadata = { title: "Mercato.help · Nettoyage", robots: { index: false, follow: false } };

export default function Page() {
  return <AdminCleanup />;
}
