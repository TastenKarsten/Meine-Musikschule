import { randomUUID } from "node:crypto";
import {
  FinancialEntryType,
  PersonStatus,
  Prisma,
} from "@/generated/prisma/client";
import type { createPrismaClient } from "@/lib/db";

type DatabaseClient = ReturnType<typeof createPrismaClient>;
type TransactionClient = Prisma.TransactionClient;

export class FinancialInvariantError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FinancialInvariantError";
  }
}

function positiveMoney(value: string | number | Prisma.Decimal) {
  let amount: Prisma.Decimal;
  try {
    amount = new Prisma.Decimal(value);
  } catch {
    throw new FinancialInvariantError("Gültigen Geldbetrag eingeben.");
  }
  if (!amount.isFinite() || amount.lte(0)) throw new FinancialInvariantError("Der Betrag muss größer als null sein.");
  if (amount.decimalPlaces() > 2) throw new FinancialInvariantError("Der Betrag darf höchstens zwei Nachkommastellen haben.");
  return amount;
}

function requireDescription(value: string) {
  const description = value.trim();
  if (!description) throw new FinancialInvariantError("Beschreibung fehlt.");
  return description;
}

async function verifyPeriod(tx: TransactionClient, operatingPeriodId: string, programId: string) {
  const period = await tx.operatingPeriod.findUniqueOrThrow({ where: { id: operatingPeriodId } });
  if (period.programId !== programId) throw new FinancialInvariantError("Buchung und Zeitraum müssen zur selben Musikschule gehören.");
}

async function verifyStudent(tx: TransactionClient, personId: string, programId: string) {
  const person = await tx.person.findUniqueOrThrow({ where: { id: personId }, include: { studentProfile: true } });
  if (person.programId !== programId || !person.studentProfile) throw new FinancialInvariantError("Finanzkonten gibt es nur für Schüler dieser Musikschule.");
  return person;
}

async function verifyGroupContext(tx: TransactionClient, groupId: string | null | undefined, personId: string, programId: string) {
  if (!groupId) return;
  const group = await tx.group.findUniqueOrThrow({ where: { id: groupId } });
  if (group.programId !== programId) throw new FinancialInvariantError("Buchung und Gruppe müssen zur selben Musikschule gehören.");
  const membership = await tx.groupMembership.findFirst({ where: { groupId, personId, endedAt: null } });
  if (!membership) throw new FinancialInvariantError("Der Schüler ist kein aktives Mitglied dieser Gruppe.");
}

async function appendFinancialAudit(tx: TransactionClient, input: {
  programId: string;
  actor: string;
  action: "POST" | "REVERSE";
  entityType: "FinancialEntry" | "FinancialBatch";
  entityId: string;
  summary: string;
  fields: string[];
}) {
  await tx.auditLog.create({
    data: {
      id: randomUUID(),
      programId: input.programId,
      actor: input.actor,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      changeSummary: input.summary,
      changeDiffJson: JSON.stringify({ fields: input.fields, values: "[redacted]" }),
    },
  });
}

export async function postFinancialEntry(db: DatabaseClient, input: {
  id?: string;
  programId: string;
  personId: string;
  operatingPeriodId: string;
  groupId?: string | null;
  type: Exclude<FinancialEntryType, "REVERSAL">;
  amount: string | number | Prisma.Decimal;
  occurredAt: Date;
  dueDate?: Date | null;
  description: string;
  reference?: string | null;
}, actor: string) {
  if (![FinancialEntryType.CHARGE, FinancialEntryType.PAYMENT, FinancialEntryType.CREDIT].includes(input.type)) {
    throw new FinancialInvariantError("Stornos können nur zu einer vorhandenen Buchung angelegt werden.");
  }
  const enteredAmount = positiveMoney(input.amount);
  const amount = input.type === FinancialEntryType.CHARGE ? enteredAmount : enteredAmount.negated();
  const description = requireDescription(input.description);

  return db.$transaction(async (tx) => {
    await verifyPeriod(tx, input.operatingPeriodId, input.programId);
    await verifyStudent(tx, input.personId, input.programId);
    await verifyGroupContext(tx, input.groupId, input.personId, input.programId);
    const entry = await tx.financialEntry.create({
      data: {
        id: input.id ?? randomUUID(),
        programId: input.programId,
        personId: input.personId,
        operatingPeriodId: input.operatingPeriodId,
        groupId: input.groupId,
        type: input.type,
        amount,
        occurredAt: input.occurredAt,
        dueDate: input.type === FinancialEntryType.CHARGE ? input.dueDate : null,
        description,
        reference: input.reference?.trim() || null,
        createdBy: actor,
      },
    });
    await appendFinancialAudit(tx, {
      programId: input.programId,
      actor,
      action: "POST",
      entityType: "FinancialEntry",
      entityId: entry.id,
      summary: `Posted ${input.type.toLowerCase()} to student account`,
      fields: ["personId", "operatingPeriodId", "groupId", "type", "amount", "occurredAt", "dueDate", "description", "reference"],
    });
    return entry;
  });
}

export async function postGroupAssessment(db: DatabaseClient, input: {
  id?: string;
  programId: string;
  operatingPeriodId: string;
  groupId: string;
  amount: string | number | Prisma.Decimal;
  occurredAt: Date;
  dueDate?: Date | null;
  description: string;
}, actor: string) {
  const amount = positiveMoney(input.amount);
  const description = requireDescription(input.description);

  return db.$transaction(async (tx) => {
    await verifyPeriod(tx, input.operatingPeriodId, input.programId);
    const group = await tx.group.findUniqueOrThrow({
      where: { id: input.groupId },
      include: {
        memberships: {
          where: { endedAt: null, person: { status: PersonStatus.ACTIVE, studentProfile: { isNot: null } } },
          select: { personId: true },
        },
      },
    });
    if (group.programId !== input.programId || !group.active) throw new FinancialInvariantError("Aktive Gruppe aus dieser Musikschule wählen.");
    if (!group.memberships.length) throw new FinancialInvariantError("Diese Gruppe hat keine aktiven Schüler.");

    const batchId = input.id ?? randomUUID();
    const batch = await tx.financialBatch.create({
      data: {
        id: batchId,
        programId: input.programId,
        operatingPeriodId: input.operatingPeriodId,
        groupId: input.groupId,
        description,
        amount,
        occurredAt: input.occurredAt,
        dueDate: input.dueDate,
        createdBy: actor,
      },
    });
    await appendFinancialAudit(tx, {
      programId: input.programId,
      actor,
      action: "POST",
      entityType: "FinancialBatch",
      entityId: batch.id,
      summary: `Posted group assessment to ${group.memberships.length} student accounts`,
      fields: ["operatingPeriodId", "groupId", "description", "amount", "occurredAt", "dueDate", "studentCount"],
    });

    const entries = group.memberships.map((membership) => ({
      id: randomUUID(),
      programId: input.programId,
      personId: membership.personId,
      operatingPeriodId: input.operatingPeriodId,
      groupId: input.groupId,
      batchId,
      type: FinancialEntryType.CHARGE,
      amount,
      occurredAt: input.occurredAt,
      dueDate: input.dueDate,
      description,
      reference: null,
      createdBy: actor,
    }));
    await tx.financialEntry.createMany({ data: entries });
    await tx.auditLog.createMany({
      data: entries.map((entry) => ({
        id: randomUUID(),
        programId: input.programId,
        actor,
        action: "POST",
        entityType: "FinancialEntry",
        entityId: entry.id,
        changeSummary: "Forderung aus Gruppenforderung gebucht",
        changeDiffJson: JSON.stringify({ fields: ["personId", "groupId", "batchId", "type", "amount", "occurredAt", "dueDate", "description"], values: "[redacted]" }),
      })),
    });
    return { batch, studentCount: entries.length };
  });
}

export async function reverseFinancialEntry(db: DatabaseClient, entryId: string, occurredAt: Date, reason: string, actor: string) {
  const reversalReason = requireDescription(reason);
  return db.$transaction(async (tx) => {
    const original = await tx.financialEntry.findUniqueOrThrow({
      where: { id: entryId },
      include: { reversedBy: true },
    });
    if (original.type === FinancialEntryType.REVERSAL || original.reversalOfId) throw new FinancialInvariantError("Ein Storno kann nicht erneut storniert werden.");
    if (original.reversedBy) throw new FinancialInvariantError("Diese Buchung wurde bereits storniert.");
    const reversal = await tx.financialEntry.create({
      data: {
        id: randomUUID(),
        programId: original.programId,
        personId: original.personId,
        operatingPeriodId: original.operatingPeriodId,
        groupId: original.groupId,
        type: FinancialEntryType.REVERSAL,
        amount: original.amount.negated(),
        occurredAt,
        description: `Reversal: ${original.description}`,
        reference: reversalReason,
        reversalOfId: original.id,
        createdBy: actor,
      },
    });
    await appendFinancialAudit(tx, {
      programId: original.programId,
      actor,
      action: "REVERSE",
      entityType: "FinancialEntry",
      entityId: reversal.id,
      summary: "Buchung storniert",
      fields: ["personId", "operatingPeriodId", "groupId", "type", "amount", "occurredAt", "description", "reference", "reversalOfId"],
    });
    return reversal;
  });
}
