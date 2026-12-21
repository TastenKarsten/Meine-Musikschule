-- CreateTable
CREATE TABLE "MsAssessment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "programId" TEXT NOT NULL,
    "studentPersonId" TEXT NOT NULL,
    "subjectId" TEXT,
    "date" DATETIME NOT NULL,
    "ratingsJson" TEXT NOT NULL,
    "repertoire" TEXT,
    "strengths" TEXT,
    "goals" TEXT,
    "notes" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "MsAssessment_programId_fkey" FOREIGN KEY ("programId") REFERENCES "Program" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "MsAssessment_studentPersonId_fkey" FOREIGN KEY ("studentPersonId") REFERENCES "Person" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MsAssessment_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "MsSubject" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MsTextModule" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "programId" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "level" INTEGER,
    "text" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MsTextModule_programId_fkey" FOREIGN KEY ("programId") REFERENCES "Program" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MsReportCard" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "programId" TEXT NOT NULL,
    "studentPersonId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "periodLabel" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "aiAssisted" BOOLEAN NOT NULL DEFAULT false,
    "finalizedAt" DATETIME,
    "createdBy" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "MsReportCard_programId_fkey" FOREIGN KEY ("programId") REFERENCES "Program" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "MsReportCard_studentPersonId_fkey" FOREIGN KEY ("studentPersonId") REFERENCES "Person" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MsAiSettings" (
    "programId" TEXT NOT NULL PRIMARY KEY,
    "provider" TEXT NOT NULL DEFAULT 'NONE',
    "ollamaUrl" TEXT NOT NULL DEFAULT 'http://127.0.0.1:11434',
    "ollamaModel" TEXT NOT NULL DEFAULT 'gemma3:12b',
    "anthropicModel" TEXT NOT NULL DEFAULT 'claude-haiku-5-5',
    "anthropicKey" TEXT,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "MsAiSettings_programId_fkey" FOREIGN KEY ("programId") REFERENCES "Program" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "MsAssessment_studentPersonId_date_idx" ON "MsAssessment"("studentPersonId", "date");

-- CreateIndex
CREATE INDEX "MsTextModule_programId_section_level_idx" ON "MsTextModule"("programId", "section", "level");

-- CreateIndex
CREATE INDEX "MsReportCard_studentPersonId_createdAt_idx" ON "MsReportCard"("studentPersonId", "createdAt");

