import type { Metadata } from "next";
import { LandingTrack } from "@/components/LandingTrack";

export const metadata: Metadata = { title: "Mercato.help", robots: { index: false, follow: false } };

export default function Page() {
  return (
    <main className="lp-invite">
      <div className="brand"><span className="brand-mark" /> Mercato.help</div>
      <p>Accès sur invitation.</p>
      <LandingTrack />
    </main>
  );
}
