"use client";

import { Check, Copy, KeyRound } from "lucide-react";
import { useEffect, useState } from "react";

export function CalendarTokenReveal({ token, name }: { token: string; name: string }) {
  const [copied, setCopied] = useState(false);
  const path = `/api/calendar/private/${token}`;
  const url = typeof window === "undefined" ? path : `${window.location.origin}${path}`;

  useEffect(() => {
    void fetch("/api/calendar/reveal", { method: "DELETE", credentials: "same-origin" });
  }, []);

  async function copy() {
    await navigator.clipboard.writeText(url);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  return (
    <section className="calendar-token-reveal">
      <KeyRound size={20} />
      <div><strong>{name}</strong><span>Diese private Abo-Adresse wird nur einmal angezeigt.</span><input value={url} readOnly aria-label="Adresse des privaten Kalenderabos" suppressHydrationWarning /></div>
      <button className="icon-button" type="button" onClick={copy} aria-label="Privaten Kalenderlink kopieren" title="Privaten Kalenderlink kopieren">{copied ? <Check size={17} /> : <Copy size={17} />}</button>
    </section>
  );
}
