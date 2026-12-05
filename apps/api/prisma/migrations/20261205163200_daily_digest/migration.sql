-- CreateTable
CREATE TABLE "DailyDigest" (
    "id" TEXT NOT NULL,
    "householdId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "digestDate" TEXT NOT NULL,
    "timezone" TEXT NOT NULL,
    "expiryCount" INTEGER NOT NULL DEFAULT 0,
    "restockCount" INTEGER NOT NULL DEFAULT 0,
    "expiryItemsJson" JSONB NOT NULL,
    "restockItemsJson" JSONB NOT NULL,
    "summary" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DailyDigest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DailyDigest_householdId_digestDate_idx" ON "DailyDigest"("householdId", "digestDate");

-- CreateIndex
CREATE INDEX "DailyDigest_userId_digestDate_idx" ON "DailyDigest"("userId", "digestDate");

-- CreateIndex
CREATE UNIQUE INDEX "DailyDigest_householdId_userId_digestDate_key" ON "DailyDigest"("householdId", "userId", "digestDate");

-- AddForeignKey
ALTER TABLE "DailyDigest" ADD CONSTRAINT "DailyDigest_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyDigest" ADD CONSTRAINT "DailyDigest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
