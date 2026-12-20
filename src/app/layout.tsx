import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Mobile Musikschule",
    template: "%s | Mobile Musikschule",
  },
  description: "Verwaltung für Deine Mobile Musikschule.",
  icons: {
    icon: "/brand/musikschule-mark.svg",
    apple: "/brand/musikschule-mark.svg",
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="de">
      <body>{children}</body>
    </html>
  );
}
