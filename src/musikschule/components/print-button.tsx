"use client";
// Musikschule: Druckknopf für die Druckansicht (auf iPhone/iPad öffnet Safari den Druckdialog, dort auch „Als PDF sichern“).
import { Printer } from "lucide-react";

export function PrintButton() {
  return <button type="button" className="button small primary" onClick={() => window.print()}><Printer size={15} />Drucken oder als PDF sichern</button>;
}
