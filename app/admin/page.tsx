import type { Metadata } from "next";
import AdminHome from "@/components/AdminHome";

export const metadata: Metadata = { title: "RosterCheck · Back office", robots: { index: false, follow: false } };

export default function Page() {
  return <AdminHome />;
}
