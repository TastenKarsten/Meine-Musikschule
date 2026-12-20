"use client";

import { useEffect, useState } from "react";
import { KeyRound, RefreshCw, Trash2 } from "lucide-react";

export function EmailCredentialControl({ environmentCredential }: { environmentCredential: boolean }) {
  const [desktop, setDesktop] = useState(false);
  const [available, setAvailable] = useState(false);
  const [stored, setStored] = useState(false);
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [restartRequired, setRestartRequired] = useState(false);

  useEffect(() => {
    const bridge = window.bandosDesktop;
    void Promise.resolve().then(async () => {
      setDesktop(Boolean(bridge));
      if (!bridge) return;
      const status = await bridge.emailCredentialStatus();
      setAvailable(status.available);
      setStored(status.stored);
    });
  }, []);

  async function save() {
    const result = await window.bandosDesktop?.storeEmailCredential(password);
    if (result?.error) return setMessage(result.error);
    const invalidated = await fetch("/api/communications/credential-changed", { method: "POST" });
    if (!invalidated.ok) return setMessage("Passwort gespeichert, aber die Postfachprüfung konnte nicht zurückgesetzt werden. Neu starten und Verbindung erneut speichern.");
    setPassword("");
    setStored(Boolean(result?.stored));
    setRestartRequired(Boolean(result?.restartRequired));
    setMessage("SMTP-Passwort gespeichert.");
  }

  async function clear() {
    const result = await window.bandosDesktop?.clearEmailCredential();
    const invalidated = await fetch("/api/communications/credential-changed", { method: "POST" });
    if (!invalidated.ok) return setMessage("Passwort gelöscht, aber die Postfachprüfung konnte nicht zurückgesetzt werden. Neu starten und Verbindung erneut speichern.");
    setStored(false);
    setRestartRequired(Boolean(result?.restartRequired));
    setMessage("Gespeichertes SMTP-Passwort gelöscht.");
  }

  if (!desktop) {
    return <div className="credential-state"><KeyRound size={18} /><div><strong>{environmentCredential ? "Passwort geladen" : "Passwort nicht geladen"}</strong><small>Umgebungsvariable: BANDOS_SMTP_PASSWORD</small></div></div>;
  }

  return <div className="credential-control">
    <div className="credential-state"><KeyRound size={18} /><div><strong>{stored ? "Passwort sicher gespeichert" : "Kein Passwort sicher gespeichert"}</strong><small>{available ? "Vom Betriebssystem verschlüsselter Speicher" : "Sicherer Speicher nicht verfügbar"}</small></div></div>
    {available ? <div className="credential-actions"><input type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="SMTP-Passwort oder App-Passwort" autoComplete="new-password" /><button className="button secondary" type="button" onClick={() => void save()} disabled={!password}>Speichern</button>{stored ? <button className="icon-button" type="button" onClick={() => void clear()} aria-label="Gespeichertes Passwort löschen" title="Gespeichertes Passwort löschen"><Trash2 size={16} /></button> : null}</div> : null}
    {message ? <small className="credential-message">{message}</small> : null}
    {restartRequired ? <button className="button primary" type="button" onClick={() => void window.bandosDesktop?.restart()}><RefreshCw size={16} />Mobile Musikschule neu starten</button> : null}
  </div>;
}
