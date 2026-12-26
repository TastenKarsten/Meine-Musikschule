-- CreateTable
CREATE TABLE "MsCalendarSource" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "programId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'ICLOUD',
    "name" TEXT NOT NULL,
    "serverUrl" TEXT NOT NULL DEFAULT 'https://caldav.icloud.com/',
    "username" TEXT,
    "secret" TEXT,
    "calendarNames" TEXT NOT NULL DEFAULT 'Musikschule',
    "icsUrl" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "cacheJson" TEXT,
    "cacheFrom" DATETIME,
    "cacheTo" DATETIME,
    "fetchedAt" DATETIME,
    "lastError" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "MsCalendarSource_programId_fkey" FOREIGN KEY ("programId") REFERENCES "Program" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "MsCalendarSource_programId_active_idx" ON "MsCalendarSource"("programId", "active");

