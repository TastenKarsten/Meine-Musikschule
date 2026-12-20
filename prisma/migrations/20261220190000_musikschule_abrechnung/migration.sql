-- CreateTable
CREATE TABLE "MsInvoiceSettings" (
    "programId" TEXT NOT NULL PRIMARY KEY,
    "issuerName" TEXT NOT NULL,
    "street" TEXT,
    "postalCode" TEXT,
    "city" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "website" TEXT,
    "taxNumber" TEXT,
    "vatId" TEXT,
    "iban" TEXT,
    "bic" TEXT,
    "bankName" TEXT,
    "creditorId" TEXT,
    "numberPrefix" TEXT NOT NULL DEFAULT '',
    "paymentTermDays" INTEGER NOT NULL DEFAULT 14,
    "directDebitLeadDays" INTEGER NOT NULL DEFAULT 5,
    "sepaFormat" TEXT NOT NULL DEFAULT 'pain.008.001.08',
    "introText" TEXT,
    "footerText" TEXT,
    "reminderFeeCents" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "MsInvoiceSettings_programId_fkey" FOREIGN KEY ("programId") REFERENCES "Program" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MsNumberSequence" (
    "programId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "lastNumber" INTEGER NOT NULL DEFAULT 0,

    PRIMARY KEY ("programId", "year"),
    CONSTRAINT "MsNumberSequence_programId_fkey" FOREIGN KEY ("programId") REFERENCES "Program" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MsInvoice" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "programId" TEXT NOT NULL,
    "number" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'INVOICE',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "billingPartyId" TEXT NOT NULL,
    "recipientName" TEXT NOT NULL,
    "recipientAddress" TEXT NOT NULL,
    "recipientEmail" TEXT,
    "issueDate" DATETIME,
    "serviceFrom" DATETIME NOT NULL,
    "serviceTo" DATETIME NOT NULL,
    "dueDate" DATETIME,
    "totalCents" INTEGER NOT NULL DEFAULT 0,
    "paymentMethod" TEXT NOT NULL DEFAULT 'TRANSFER',
    "debtorName" TEXT,
    "debtorIban" TEXT,
    "mandateReference" TEXT,
    "mandateSignedAt" DATETIME,
    "cancelsInvoiceId" TEXT,
    "directDebitBatchId" TEXT,
    "issuedAt" DATETIME,
    "issuedBy" TEXT,
    "contentHash" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "MsInvoice_programId_fkey" FOREIGN KEY ("programId") REFERENCES "Program" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "MsInvoice_billingPartyId_fkey" FOREIGN KEY ("billingPartyId") REFERENCES "MsBillingParty" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "MsInvoice_cancelsInvoiceId_fkey" FOREIGN KEY ("cancelsInvoiceId") REFERENCES "MsInvoice" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "MsInvoice_directDebitBatchId_fkey" FOREIGN KEY ("directDebitBatchId") REFERENCES "MsDirectDebitBatch" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MsInvoiceLine" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "invoiceId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "quantity" REAL NOT NULL,
    "unit" TEXT NOT NULL,
    "unitPriceCents" INTEGER NOT NULL,
    "totalCents" INTEGER NOT NULL,
    "taxRule" TEXT NOT NULL,
    "contractId" TEXT,
    "studentPersonId" TEXT,
    "billingPeriod" TEXT,
    CONSTRAINT "MsInvoiceLine_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "MsInvoice" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MsPayment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "invoiceId" TEXT NOT NULL,
    "date" DATETIME NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "method" TEXT NOT NULL,
    "reference" TEXT,
    "note" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MsPayment_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "MsInvoice" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MsReminder" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "invoiceId" TEXT NOT NULL,
    "level" INTEGER NOT NULL,
    "date" DATETIME NOT NULL,
    "dueDate" DATETIME NOT NULL,
    "feeCents" INTEGER NOT NULL DEFAULT 0,
    "createdBy" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MsReminder_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "MsInvoice" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MsDirectDebitBatch" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "programId" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "collectionDate" DATETIME NOT NULL,
    "format" TEXT NOT NULL,
    "totalCents" INTEGER NOT NULL,
    "count" INTEGER NOT NULL,
    "xml" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MsDirectDebitBatch_programId_fkey" FOREIGN KEY ("programId") REFERENCES "Program" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "MsInvoice_cancelsInvoiceId_key" ON "MsInvoice"("cancelsInvoiceId");

-- CreateIndex
CREATE INDEX "MsInvoice_programId_status_idx" ON "MsInvoice"("programId", "status");

-- CreateIndex
CREATE INDEX "MsInvoice_billingPartyId_idx" ON "MsInvoice"("billingPartyId");

-- CreateIndex
CREATE UNIQUE INDEX "MsInvoice_programId_number_key" ON "MsInvoice"("programId", "number");

-- CreateIndex
CREATE INDEX "MsInvoiceLine_invoiceId_position_idx" ON "MsInvoiceLine"("invoiceId", "position");

-- CreateIndex
CREATE INDEX "MsInvoiceLine_contractId_billingPeriod_idx" ON "MsInvoiceLine"("contractId", "billingPeriod");

-- CreateIndex
CREATE INDEX "MsPayment_invoiceId_idx" ON "MsPayment"("invoiceId");

-- CreateIndex
CREATE INDEX "MsPayment_date_idx" ON "MsPayment"("date");

-- CreateIndex
CREATE UNIQUE INDEX "MsReminder_invoiceId_level_key" ON "MsReminder"("invoiceId", "level");

-- CreateIndex
CREATE UNIQUE INDEX "MsDirectDebitBatch_messageId_key" ON "MsDirectDebitBatch"("messageId");

