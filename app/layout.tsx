import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://mercato.help"),
  title: "Mercato.help · Le carnet du mercato, à jour chaque jour",
  description: "Pour agents de joueurs : un carnet partagé de joueurs, entraîneurs, dirigeants et agents, relié à Transfermarkt, avec le statut de chacun vérifié chaque jour.",
  openGraph: { title: "Mercato.help", description: "Le carnet du mercato, relié à Transfermarkt et à jour chaque jour.", url: "https://mercato.help", siteName: "Mercato.help", locale: "fr_FR", type: "website" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#0f1d17" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body>{children}</body>
    </html>
  );
}
