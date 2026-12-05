-- Clear any pre-existing household-wide alerts so per-user alerts can be generated cleanly
DELETE FROM "ExpiryAlert";

-- DropIndex
DROP INDEX "ExpiryAlert_inventoryLotId_alertDate_key";

-- DropIndex
DROP INDEX "ExpiryAlert_householdId_status_expiry_idx";

-- AlterTable
ALTER TABLE "ExpiryAlert" ADD COLUMN "userId" TEXT NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "ExpiryAlert_userId_inventoryLotId_alertDate_key" ON "ExpiryAlert"("userId", "inventoryLotId", "alertDate");

-- CreateIndex
CREATE INDEX "ExpiryAlert_householdId_userId_status_expiry_idx" ON "ExpiryAlert"("householdId", "userId", "status", "expiry");

-- AddForeignKey
ALTER TABLE "ExpiryAlert" ADD CONSTRAINT "ExpiryAlert_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
