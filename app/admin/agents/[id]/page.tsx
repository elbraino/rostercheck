import type { Metadata } from "next";
import AdminAgent from "@/components/AdminAgent";

export const metadata: Metadata = { title: "RosterCheck · Agent", robots: { index: false, follow: false } };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AdminAgent id={id} />;
}
