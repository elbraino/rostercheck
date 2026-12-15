import type { Metadata } from "next";
import AdminBook from "@/components/AdminBook";

export const metadata: Metadata = { title: "Mercato.help · Carnet partagé", robots: { index: false, follow: false } };

export default function Page() {
  return <AdminBook />;
}
