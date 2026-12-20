// Musikschule: Formularfelder für Rechnungsempfänger (Anlegen und Bearbeiten).
import { Field } from "@/components/field";

type Party = {
  name: string; addressAddition: string | null; street: string | null; postalCode: string | null; city: string | null;
  email: string | null; phone: string | null; isBusiness: boolean; vatId: string | null; leitwegId: string | null;
  directDebit: boolean; iban: string | null; accountHolder: string | null; mandateReference: string | null;
  mandateSignedAt: Date | null; notes: string | null; active: boolean;
};

function isoDate(value: Date | null | undefined) {
  return value ? value.toISOString().slice(0, 10) : "";
}

export function BillingPartyFields({ party }: { party?: Party }) {
  return <>
    <Field label="Name" wide><input name="name" required defaultValue={party?.name} placeholder="z. B. Familie Muster oder Grundschule am Park" /></Field>
    <Field label="Zusatz" wide><input name="addressAddition" defaultValue={party?.addressAddition ?? ""} placeholder="z. B. z. Hd. Frau Muster" /></Field>
    <Field label="Straße und Hausnummer" wide><input name="street" defaultValue={party?.street ?? ""} autoComplete="street-address" /></Field>
    <Field label="PLZ"><input name="postalCode" defaultValue={party?.postalCode ?? ""} inputMode="numeric" pattern="\d{5}" maxLength={5} autoComplete="postal-code" /></Field>
    <Field label="Ort"><input name="city" defaultValue={party?.city ?? ""} autoComplete="address-level2" /></Field>
    <Field label="E-Mail"><input name="email" type="email" defaultValue={party?.email ?? ""} /></Field>
    <Field label="Telefon"><input name="phone" type="tel" defaultValue={party?.phone ?? ""} /></Field>
    <label className="check-control compact field-wide"><input type="checkbox" name="isBusiness" defaultChecked={party?.isBusiness} /><span>Geschäftskunde (Schule, Kita, Verein, Firma) – kann eine E-Rechnung verlangen</span></label>
    <Field label="USt-IdNr. (nur Geschäftskunden)"><input name="vatId" defaultValue={party?.vatId ?? ""} /></Field>
    <Field label="Leitweg-ID (nur Behörden)"><input name="leitwegId" defaultValue={party?.leitwegId ?? ""} /></Field>
    <label className="check-control compact field-wide"><input type="checkbox" name="directDebit" defaultChecked={party?.directDebit} /><span>Beträge per SEPA-Lastschrift einziehen</span></label>
    <Field label="IBAN" wide><input name="iban" defaultValue={party?.iban ?? ""} autoComplete="off" placeholder="DE.. .... .... .... .... .." /></Field>
    <Field label="Kontoinhaber"><input name="accountHolder" defaultValue={party?.accountHolder ?? ""} /></Field>
    <Field label="Mandatsreferenz"><input name="mandateReference" defaultValue={party?.mandateReference ?? ""} /></Field>
    <Field label="Mandat erteilt am"><input name="mandateSignedAt" type="date" defaultValue={isoDate(party?.mandateSignedAt)} /></Field>
    {party ? <label className="check-control compact"><input type="checkbox" name="active" defaultChecked={party.active} /><span>Aktiv</span></label> : null}
    <Field label="Notizen" wide><textarea name="notes" rows={2} defaultValue={party?.notes ?? ""} /></Field>
  </>;
}
