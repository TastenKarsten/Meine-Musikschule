import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./musikschule-apple.css";

export const metadata: Metadata = {
  title: {
    default: "Mobile Musikschule",
    template: "%s | Mobile Musikschule",
  },
  description: "Verwaltung für Deine Mobile Musikschule.",
  icons: {
    icon: "/brand/musikschule-mark.svg",
    apple: "/brand/musikschule-180.png",
  },
  // Musikschule: als Web-App auf dem Home-Bildschirm von iPhone und iPad
  appleWebApp: { capable: true, title: "Musikschule", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#1f4e79",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="de">
      <body>{children}</body>
    </html>
  );
}
