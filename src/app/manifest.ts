import type { MetadataRoute } from "next";

// Musikschule: Web-App-Manifest für „Zum Home-Bildschirm“ auf iPhone und iPad.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Mobile Musikschule",
    short_name: "Musikschule",
    description: "Verwaltung für Deine Mobile Musikschule",
    start_url: "/today",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#1f4e79",
    lang: "de",
    icons: [
      { src: "/brand/musikschule-192.png", sizes: "192x192", type: "image/png" },
      { src: "/brand/musikschule-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
