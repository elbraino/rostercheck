import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://mercato.help"),
  title: "Mercato.help",
  description: "Outil privé d'une équipe d'agents de football. Accès sur invitation.",
  openGraph: { title: "Mercato.help", description: "Outil privé d'une équipe d'agents de football. Accès sur invitation.", url: "https://mercato.help", siteName: "Mercato.help", locale: "fr_FR", type: "website" },
  icons: { icon: [{ url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }], apple: "/icons/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "Mercato", statusBarStyle: "black-translucent" },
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
