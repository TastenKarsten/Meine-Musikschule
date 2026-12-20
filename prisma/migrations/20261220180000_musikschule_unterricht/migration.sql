-- CreateTable
CREATE TABLE "MsTariff" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "programId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "subjectId" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'SINGLE',
    "durationMinutes" INTEGER NOT NULL DEFAULT 45,
    "billingMode" TEXT NOT NULL DEFAULT 'MONTHLY',
    "priceCents" INTEGER NOT NULL,
    "taxRule" TEXT NOT NULL DEFAULT 'EXEMPT_4_21',
    "notes" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "MsTariff_programId_fkey" FOREIGN KEY ("programId") REFERENCES "Program" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "MsTariff_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "MsSubject" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MsContract" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "programId" TEXT NOT NULL,
    "studentPersonId" TEXT NOT NULL,
    "tariffId" TEXT NOT NULL,
    "subjectId" TEXT,
    "locationId" TEXT,
    "startDate" DATETIME NOT NULL,
    "endDate" DATETIME,
    "noticeWeeks" INTEGER NOT NULL DEFAULT 6,
    "priceCentsOverride" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "MsContract_programId_fkey" FOREIGN KEY ("programId") REFERENCES "Program" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "MsContract_studentPersonId_fkey" FOREIGN KEY ("studentPersonId") REFERENCES "Person" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "MsContract_tariffId_fkey" FOREIGN KEY ("tariffId") REFERENCES "MsTariff" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "MsContract_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "MsSubject" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "MsContract_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "MsLocation" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MsLessonSlot" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "contractId" TEXT NOT NULL,
    "weekday" INTEGER NOT NULL,
    "startTime" TEXT NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "locationId" TEXT,
    "validFrom" DATETIME NOT NULL,
    "validUntil" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MsLessonSlot_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "MsContract" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MsLessonSlot_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "MsLocation" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MsHoliday" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "programId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'SCHOOL_HOLIDAY',
    "startDate" DATETIME NOT NULL,
    "endDate" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MsHoliday_programId_fkey" FOREIGN KEY ("programId") REFERENCES "Program" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MsLessonException" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "contractId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "makeUpRequired" BOOLEAN NOT NULL DEFAULT false,
    "newDate" TEXT,
    "newStartTime" TEXT,
    "note" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MsLessonException_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "MsContract" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "MsTariff_programId_active_name_idx" ON "MsTariff"("programId", "active", "name");

-- CreateIndex
CREATE INDEX "MsContract_programId_status_idx" ON "MsContract"("programId", "status");

-- CreateIndex
CREATE INDEX "MsContract_studentPersonId_idx" ON "MsContract"("studentPersonId");

-- CreateIndex
CREATE INDEX "MsLessonSlot_contractId_idx" ON "MsLessonSlot"("contractId");

-- CreateIndex
CREATE INDEX "MsLessonSlot_weekday_startTime_idx" ON "MsLessonSlot"("weekday", "startTime");

-- CreateIndex
CREATE INDEX "MsHoliday_programId_startDate_idx" ON "MsHoliday"("programId", "startDate");

-- CreateIndex
CREATE INDEX "MsLessonException_newDate_idx" ON "MsLessonException"("newDate");

-- CreateIndex
CREATE UNIQUE INDEX "MsLessonException_contractId_date_key" ON "MsLessonException"("contractId", "date");

