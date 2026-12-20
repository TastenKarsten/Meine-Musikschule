import Link from "next/link";
import { ArrowLeft, CheckCircle2, Printer } from "lucide-react";
import { notFound } from "next/navigation";
import { PrintButton } from "@/components/print-button";
import { StatusPill } from "@/components/status-pill";
import { DEFAULT_AGREEMENT_TEMPLATE } from "@/lib/agreement";
import { getDb } from "@/lib/db";
import { assetName, formatDate, titleCase } from "@/lib/format";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function AgreementPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ new?: string }> }) {
  await requireUser();
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const assignment = await getDb().assignment.findUnique({
    where: { id },
    include: { person: { include: { studentProfile: true } }, group: true, asset: { include: { components: true, program: true } }, operatingPeriod: true },
  });
  if (!assignment) notFound();
  const template = assignment.asset.program.agreementTemplate || DEFAULT_AGREEMENT_TEMPLATE;
  return <main className="agreement-page">
    <header className="agreement-toolbar no-print"><Link className="back-link" href={query.new ? "/checkout" : `/roster/${assignment.personId}`}><ArrowLeft size={16} />{query.new ? "Nächster Verleih" : "Personendaten"}</Link><div>{query.new ? <span className="complete-label"><CheckCircle2 size={16} />Verleih gespeichert</span> : null}<PrintButton /></div></header>
    <article className="agreement-document">
      <header><div><span>Inventarnachweis</span><h1>{assignment.asset.program.name}</h1><p>{assignment.operatingPeriod.label} usage acknowledgment</p></div><Printer size={28} /></header>
      <section className="agreement-parties"><div><span>Verliehen an</span><strong>{assignment.person.firstName} {assignment.person.lastName}</strong><small>{assignment.person.studentProfile ? `Grade ${assignment.person.studentProfile.grade}` : "Kontakt der Musikschule"}{assignment.group ? ` · ${assignment.group.name}` : ""}</small></div><div><span>Inventar</span><strong>{assignment.asset.schoolAssetTag ?? "Gegenstand ohne Nummer"}</strong><small>{assetName(assignment.asset)}</small></div></section>
      <section className="agreement-facts"><div><span>Seriennummer</span><strong>{assignment.asset.serialNumber ?? "Nicht erfasst"}</strong></div><div><span>Zustand bei Ausgabe</span><strong>{titleCase(assignment.conditionOut)}</strong></div><div><span>Ausgeliehen</span><strong>{formatDate(assignment.checkedOutAt)}</strong></div><div><span>Rückgabe bis</span><strong>{formatDate(assignment.expectedReturnAt)}</strong></div></section>
      {assignment.asset.components.length ? <section><h2>Mit diesem Gegenstand ausgegebene Teile</h2><ul className="component-checklist">{assignment.asset.components.map((component) => <li key={component.id}><span>□</span>{component.name}<StatusPill value={component.status} /></li>)}</ul></section> : null}
      <section className="agreement-copy"><h2>Verantwortungserklärung</h2>{template.split(/\n\n+/).map((paragraph, index) => <p key={index}>{paragraph}</p>)}</section>
      <section className="signature-grid"><div><span>Unterschrift der verantwortlichen Person</span><hr /><small>Datum</small></div>{assignment.person.studentProfile ? <div><span>Unterschrift Erziehungsberechtigte</span><hr /><small>Datum</small></div> : null}<div><span>Leitung oder Mitarbeiter</span><hr /><small>Datum</small></div></section>
      <footer>Assignment record {assignment.id} · Generated {formatDate(new Date())}</footer>
    </article>
  </main>;
}
