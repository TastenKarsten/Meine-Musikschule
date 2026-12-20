// Musikschule: Zusatzangaben in der Personenakte (Anschrift, Geburtsdatum, Einwilligungen, Rechnungsempfänger).
import Link from "next/link";
import { GraduationCap, Home, Pencil, Plus, ReceiptText } from "lucide-react";
import { Field } from "@/components/field";
import { SubmitButton } from "@/components/submit-button";
import { getDb } from "@/lib/db";
import { formatDate } from "@/lib/format";
import { assignBillingPartyAction, createBillingPartyFromPersonAction, savePersonDetailsAction } from "@/musikschule/actions";
import { WEEKDAYS, dayKey } from "@/musikschule/unterricht";
import { maskIban } from "@/musikschule/validierung";

function age(birthDate: Date) {
  const now = new Date();
  let years = now.getFullYear() - birthDate.getFullYear();
  const beforeBirthday = now.getMonth() < birthDate.getMonth() || (now.getMonth() === birthDate.getMonth() && now.getDate() < birthDate.getDate());
  if (beforeBirthday) years -= 1;
  return years;
}

export async function PersonMusikschulePanel({ personId, isStudent, canViewContact, canManagePeople, canViewFinancials, canManageFinancials }: {
  personId: string; isStudent: boolean; canViewContact: boolean; canManagePeople: boolean; canViewFinancials: boolean; canManageFinancials: boolean;
}) {
  if (!canViewContact && !canViewFinancials) return null;
  const db = getDb();
  const person = await db.person.findUniqueOrThrow({
    where: { id: personId },
    include: {
      msDetails: true,
      msBillingAssignment: { include: { billingParty: true } },
      studentGuardianLinks: { include: { guardian: true } },
      msContracts: { include: { tariff: true, subject: true, slots: true }, orderBy: { startDate: "desc" } },
    },
  });
  const today = dayKey(new Date());
  const details = person.msDetails;
  const billing = person.msBillingAssignment?.billingParty ?? null;
  const parties = isStudent && canManageFinancials
    ? await db.msBillingParty.findMany({ where: { programId: person.programId, active: true }, orderBy: { name: "asc" } })
    : [];
  const address = [details?.street, [details?.postalCode, details?.city].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  const payerCandidates = details?.isAdult ? [{ id: person.id, name: `${person.firstName} ${person.lastName} (selbst)` }] : [];
  for (const link of person.studentGuardianLinks) payerCandidates.push({ id: link.guardianId, name: `${link.guardian.firstName} ${link.guardian.lastName}` });

  return <>
    {canViewContact ? <>
      <div className="section-heading top-gap"><div><h2>Anschrift und Einwilligungen</h2><p>Angaben für Unterricht, Rechnungen und Datenschutz</p></div>
        {canManagePeople ? <details className="popover wide"><summary className="button small secondary"><Pencil size={15} />Bearbeiten</summary>
          <form action={savePersonDetailsAction} className="popover-panel form-grid">
            <h3>Anschrift und Einwilligungen</h3>
            <input type="hidden" name="personId" value={person.id} />
            <Field label="Anrede"><select name="salutation" defaultValue={details?.salutation ?? ""}><option value="">–</option><option>Frau</option><option>Herr</option><option>Divers</option></select></Field>
            <Field label="Geburtsdatum"><input name="birthDate" type="date" defaultValue={details?.birthDate ? details.birthDate.toISOString().slice(0, 10) : ""} /></Field>
            <Field label="Straße und Hausnummer" wide><input name="street" defaultValue={details?.street ?? ""} autoComplete="street-address" /></Field>
            <Field label="PLZ"><input name="postalCode" defaultValue={details?.postalCode ?? ""} inputMode="numeric" pattern="\d{5}" maxLength={5} /></Field>
            <Field label="Ort"><input name="city" defaultValue={details?.city ?? ""} /></Field>
            <Field label="Notfallkontakt" wide><input name="emergencyContact" defaultValue={details?.emergencyContact ?? ""} placeholder="Name und Telefonnummer" /></Field>
            <label className="check-control compact field-wide"><input type="checkbox" name="isAdult" defaultChecked={details?.isAdult} /><span>Erwachsen (zahlt ggf. selbst)</span></label>
            <label className="check-control compact field-wide"><input type="checkbox" name="privacyConsent" defaultChecked={Boolean(details?.privacyConsentAt)} /><span>Datenschutzhinweise erhalten und eingewilligt</span></label>
            <label className="check-control compact field-wide"><input type="checkbox" name="photoConsent" defaultChecked={details?.photoConsent} /><span>Fotos und Videos erlaubt</span></label>
            <div className="form-actions field-wide"><SubmitButton>Speichern</SubmitButton></div>
          </form>
        </details> : null}
      </div>
      <dl className="fact-list">
        <div><dt><Home size={14} /> Anschrift</dt><dd>{address || "Nicht gesetzt"}</dd></div>
        <div><dt>Geburtsdatum</dt><dd>{details?.birthDate ? `${formatDate(details.birthDate)} (${age(details.birthDate)} Jahre)` : "Nicht gesetzt"}</dd></div>
        {details?.emergencyContact ? <div><dt>Notfallkontakt</dt><dd>{details.emergencyContact}</dd></div> : null}
        <div><dt>Datenschutz</dt><dd>{details?.privacyConsentAt ? `Eingewilligt am ${formatDate(details.privacyConsentAt)}` : "Keine Einwilligung erfasst"}</dd></div>
        <div><dt>Fotos/Videos</dt><dd>{details?.photoConsent ? "Erlaubt" : "Nicht erlaubt"}</dd></div>
      </dl>
    </> : null}

    {isStudent ? <>
      <div className="section-heading top-gap"><div><h2><GraduationCap size={17} /> Unterricht</h2><p>Verträge und feste Termine</p></div>
        {canManagePeople ? <Link className="button small secondary" href={`/unterricht?bereich=vertraege&schueler=${person.id}`}><Plus size={15} />Vertrag</Link> : null}
      </div>
      {person.msContracts.length ? <dl className="fact-list">{person.msContracts.map((contract) => {
        const slot = contract.slots.find((candidate) => !candidate.validUntil || dayKey(candidate.validUntil) >= today);
        const state = contract.status === "ENDED" ? "beendet" : contract.status === "PAUSED" ? "pausiert" : contract.endDate ? `endet ${dayKey(contract.endDate).split("-").reverse().join(".")}` : "aktiv";
        return <div key={contract.id}><dt><Link className="row-link" href={`/unterricht?bereich=vertraege&vertrag=${contract.id}`}>{contract.subject?.name ?? contract.tariff.name}</Link></dt><dd>{slot ? `${WEEKDAYS[slot.weekday - 1]} ${slot.startTime} Uhr, ${slot.durationMinutes} min` : "Kein fester Termin"} · {state}</dd></div>;
      })}</dl> : <div className="panel-empty bordered">Noch kein Unterrichtsvertrag.</div>}
    </> : null}

    {isStudent && canViewFinancials ? <>
      <div className="section-heading top-gap"><div><h2><ReceiptText size={17} /> Rechnung geht an</h2><p>Wer die Rechnungen für diesen Schüler bekommt</p></div></div>
      {billing ? <dl className="fact-list">
        <div><dt>Rechnungsempfänger</dt><dd><Link className="row-link" href={`/stammdaten?bearbeiten=${billing.id}`}>{billing.name}</Link></dd></div>
        <div><dt>Anschrift</dt><dd>{[billing.street, [billing.postalCode, billing.city].filter(Boolean).join(" ")].filter(Boolean).join(", ") || "Nicht gesetzt"}</dd></div>
        <div><dt>Zahlung</dt><dd>{billing.directDebit ? `SEPA-Lastschrift · ${maskIban(billing.iban)}` : "Überweisung"}</dd></div>
      </dl> : <div className="panel-empty bordered">Noch kein Rechnungsempfänger zugeordnet.</div>}
      {canManageFinancials ? <div className="top-gap">
        <form action={assignBillingPartyAction} className="inline-form">
          <input type="hidden" name="personId" value={person.id} />
          <select name="billingPartyId" defaultValue={billing?.id ?? ""} aria-label="Rechnungsempfänger"><option value="">– keiner –</option>{parties.map((party) => <option key={party.id} value={party.id}>{party.name}</option>)}</select>
          <SubmitButton className="button small secondary">Zuordnen</SubmitButton>
        </form>
        {payerCandidates.length ? <div className="pill-row top-gap">{payerCandidates.map((candidate) => <form key={candidate.id} action={createBillingPartyFromPersonAction}>
          <input type="hidden" name="personId" value={candidate.id} /><input type="hidden" name="studentId" value={person.id} />
          <SubmitButton className="button small ghost">Neu aus {candidate.name}</SubmitButton>
        </form>)}</div> : null}
      </div> : null}
    </> : null}
  </>;
}
