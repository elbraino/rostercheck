import type { MetadataRoute } from "next";

/** Default manifest (landing). The personal portal serves its own, with the user's link as start page. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Mercato.help",
    short_name: "Mercato",
    start_url: "/",
    display: "standalone",
    background_color: "#0f1d17",
    theme_color: "#0f1d17",
    lang: "fr",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
