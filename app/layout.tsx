import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "RosterCheck · Classez vos contacts joueurs",
  description: "Pour agents FIFA : identifiez les joueurs parmi vos contacts, retrouvez leur fiche Transfermarkt et leur statut le plus récent.",
  robots: { index: true, follow: true },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#0f1d17" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body>{children}</body>
    </html>
  );
}
