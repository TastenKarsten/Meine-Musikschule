-- CreateTable
CREATE TABLE "MsPersonDetails" (
    "personId" TEXT NOT NULL PRIMARY KEY,
    "programId" TEXT NOT NULL,
    "salutation" TEXT,
    "birthDate" DATETIME,
    "isAdult" BOOLEAN NOT NULL DEFAULT false,
    "street" TEXT,
    "postalCode" TEXT,
    "city" TEXT,
    "emergencyContact" TEXT,
    "privacyConsentAt" DATETIME,
    "photoConsent" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "MsPersonDetails_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MsPersonDetails_programId_fkey" FOREIGN KEY ("programId") REFERENCES "Program" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MsBillingParty" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "programId" TEXT NOT NULL,
    "personId" TEXT,
    "name" TEXT NOT NULL,
    "addressAddition" TEXT,
    "street" TEXT,
    "postalCode" TEXT,
    "city" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "isBusiness" BOOLEAN NOT NULL DEFAULT false,
    "vatId" TEXT,
    "leitwegId" TEXT,
    "directDebit" BOOLEAN NOT NULL DEFAULT false,
    "iban" TEXT,
    "accountHolder" TEXT,
    "mandateReference" TEXT,
    "mandateSignedAt" DATETIME,
    "notes" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "MsBillingParty_programId_fkey" FOREIGN KEY ("programId") REFERENCES "Program" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "MsBillingParty_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MsStudentBilling" (
    "studentPersonId" TEXT NOT NULL PRIMARY KEY,
    "billingPartyId" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "MsStudentBilling_studentPersonId_fkey" FOREIGN KEY ("studentPersonId") REFERENCES "Person" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MsStudentBilling_billingPartyId_fkey" FOREIGN KEY ("billingPartyId") REFERENCES "MsBillingParty" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MsLocation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "programId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'HOME_VISIT',
    "street" TEXT,
    "postalCode" TEXT,
    "city" TEXT,
    "distanceKm" REAL NOT NULL DEFAULT 0,
    "notes" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "MsLocation_programId_fkey" FOREIGN KEY ("programId") REFERENCES "Program" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MsSubject" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "programId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MsSubject_programId_fkey" FOREIGN KEY ("programId") REFERENCES "Program" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "MsPersonDetails_programId_idx" ON "MsPersonDetails"("programId");

-- CreateIndex
CREATE INDEX "MsBillingParty_programId_active_name_idx" ON "MsBillingParty"("programId", "active", "name");

-- CreateIndex
CREATE INDEX "MsBillingParty_personId_idx" ON "MsBillingParty"("personId");

-- CreateIndex
CREATE INDEX "MsStudentBilling_billingPartyId_idx" ON "MsStudentBilling"("billingPartyId");

-- CreateIndex
CREATE INDEX "MsLocation_programId_active_name_idx" ON "MsLocation"("programId", "active", "name");

-- CreateIndex
CREATE UNIQUE INDEX "MsSubject_programId_name_key" ON "MsSubject"("programId", "name");

