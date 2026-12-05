-- CreateTable
CREATE TABLE "InventoryUsageEvent" (
    "id" TEXT NOT NULL,
    "householdId" TEXT NOT NULL,
    "inventoryItemId" TEXT NOT NULL,
    "userId" TEXT,
    "quantity" DECIMAL(12,3) NOT NULL,
    "unit" "Unit" NOT NULL DEFAULT 'PIECE',
    "unitLabel" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InventoryUsageEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InventoryUsageEvent_householdId_inventoryItemId_occurredAt_idx" ON "InventoryUsageEvent"("householdId", "inventoryItemId", "occurredAt");

-- AddForeignKey
ALTER TABLE "InventoryUsageEvent" ADD CONSTRAINT "InventoryUsageEvent_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryUsageEvent" ADD CONSTRAINT "InventoryUsageEvent_inventoryItemId_fkey" FOREIGN KEY ("inventoryItemId") REFERENCES "InventoryItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryUsageEvent" ADD CONSTRAINT "InventoryUsageEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
