"use client";

import { RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";

export function DesktopRestore() {
  const [available, setAvailable] = useState(false);
  const [passphrase, setPassphrase] = useState("");
  const [message, setMessage] = useState("");
  const [working, setWorking] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setAvailable(Boolean(window.bandosDesktop?.isDesktop)), 0);
    return () => window.clearTimeout(timer);
  }, []);

  if (!available) return null;

  async function restore() {
    if (!window.confirm("Eine Sicherung wiederherstellen? Die aktuelle Datenbank wird vorher als Wiederherstellungspunkt gespeichert, danach startet die Mobile Musikschule neu.")) return;
    setWorking(true);
    setMessage("");
    const result = await window.bandosDesktop!.restoreBackup(passphrase);
    if (result.error) setMessage(result.error);
    else if (result.scheduled) setMessage("Sicherung geprüft. Die Mobile Musikschule startet mit der wiederhergestellten Datenbank neu.");
    setWorking(false);
  }

  return <div className="desktop-restore">
    <div><strong>Sicherung wiederherstellen</strong><span>Das gewählte Archiv wird geprüft, bevor die aktuelle Datenbank ersetzt wird.</span></div>
    <label className="field"><span>Passphrase der Sicherung</span><input type="password" value={passphrase} onChange={(event) => setPassphrase(event.target.value)} autoComplete="off" placeholder="Leer lassen für ein lesbares ZIP" /></label>
    <button className="button danger" type="button" onClick={() => void restore()} disabled={working}><RotateCcw size={16} />{working ? "Wird geprüft …" : "Sicherung wählen und wiederherstellen"}</button>
    {message ? <p className={message.startsWith("Sicherung geprüft") ? "inline-success" : "inline-error"}>{message}</p> : null}
  </div>;
}
