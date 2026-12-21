import Link from "next/link";
import { Database, KeyRound, ShieldAlert, ShieldCheck } from "lucide-react";
import { loginAction, setupDemoAction, setupDirectorAction } from "@/app/auth-actions";
import { BrandMark } from "@/components/brand-mark";
import { Field } from "@/components/field";
import { SubmitButton } from "@/components/submit-button";
import { hasStaffUser } from "@/lib/auth";
import { getDb } from "@/lib/db";

export const metadata = { title: "Anmelden" };
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; setup?: string; mode?: string }> }) {
  const query = await searchParams;
  const accountExists = await hasStaffUser();
  const setup = !accountExists || query.setup === "1";
  const demo = setup && !accountExists && query.mode === "demo";
  const program = setup ? await getDb().program.findFirst({ orderBy: { name: "asc" } }) : null;
  return <main className="auth-page"><section className="auth-panel"><div className="auth-brand"><span><BrandMark size={42} /></span><div><strong>Mobile Musikschule</strong><small>Verwaltung für Deine Mobile Musikschule.</small></div></div>{setup && !accountExists ? <nav className="auth-mode" aria-label="Ersteinrichtung"><Link href="/login?setup=1" aria-current={!demo ? "page" : undefined}>Meine Musikschule</Link><Link href="/login?setup=1&mode=demo" aria-current={demo ? "page" : undefined}>Erfundene Demo</Link></nav> : null}<div className="auth-copy"><span className="large-icon">{demo ? <Database size={24} /> : <ShieldCheck size={24} />}</span><h1>{demo ? "Erfundene Demo ansehen" : setup ? "Konto der Leitung anlegen" : "Willkommen zurück"}</h1><p>{demo ? "Die erfundene Ridgeline-Demo laden und ein lokales Konto für die Leitung anlegen." : setup ? "Dieses erste Konto verwaltet die lokale Installation der Mobilen Musikschule." : "Anmelden, um die Musikschule zu verwalten."}</p></div>{setup && !accountExists ? <div className="auth-safety"><ShieldAlert size={18} /><p><strong>Hinweis zur Testversion</strong><span>{demo ? "Alle Demo-Einträge sind erfunden. Keine echten Schülerdaten in diese Demo eingeben." : "Zuerst mit erfundenen Daten ausprobieren. Vor echten Schülerdaten einen verschlüsselten Rechner (FileVault) nutzen und eine verschlüsselte Sicherung samt Wiederherstellung testen."}</span></p></div> : null}{query.error ? <div className="flash flash-error">{query.error}</div> : null}<form action={setup ? demo ? setupDemoAction : setupDirectorAction : loginAction} className="auth-form">{setup && !demo ? <Field label="Name der Musikschule"><input name="programName" defaultValue={program?.name ?? ""} required autoFocus /></Field> : null}<Field label="Benutzername" hint={setup ? "Frei wählbar, z. B. Karsten" : undefined}><input name="username" autoComplete="username" maxLength={60} required autoFocus={!setup || demo} /></Field><Field label="Passwort"><input name="password" type="password" autoComplete={setup ? "new-password" : "current-password"} minLength={setup ? 12 : undefined} required /></Field>{setup ? <Field label="Passwort bestätigen"><input name="confirmation" type="password" autoComplete="new-password" minLength={12} required /></Field> : null}<SubmitButton>{demo ? <Database size={16} /> : <KeyRound size={16} />}{demo ? "Erfundene Demo laden" : setup ? "Konto anlegen" : "Anmelden"}</SubmitButton></form>{!setup ? <div className="auth-links"><Link href="/portal/login">Portal für Schüler und Eltern</Link></div> : null}<p className="auth-footnote">Nach 30 Minuten ohne Aktivität wird gesperrt.</p></section></main>;
}
