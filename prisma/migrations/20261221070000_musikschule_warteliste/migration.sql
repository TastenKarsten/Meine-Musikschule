-- CreateTable
CREATE TABLE "MsWaitlistEntry" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "programId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contactName" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "subjectId" TEXT,
    "preferredTimes" TEXT,
    "callbackAt" DATETIME,
    "status" TEXT NOT NULL DEFAULT 'WAITING',
    "notes" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "MsWaitlistEntry_programId_fkey" FOREIGN KEY ("programId") REFERENCES "Program" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "MsWaitlistEntry_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "MsSubject" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "MsWaitlistEntry_programId_status_callbackAt_idx" ON "MsWaitlistEntry"("programId", "status", "callbackAt");

