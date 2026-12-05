-- CreateEnum
CREATE TYPE "Unit" AS ENUM ('PIECE', 'CARTON', 'BAG', 'LOAF', 'PACK', 'BOTTLE', 'BLOCK', 'GRAM', 'KILOGRAM', 'MILLILITER', 'LITER', 'OUNCE', 'POUND', 'OTHER');

-- CreateTable
CREATE TABLE "InventoryLot" (
    "id" TEXT NOT NULL,
    "inventoryItemId" TEXT NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "unit" "Unit" NOT NULL DEFAULT 'PIECE',
    "expiry" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InventoryLot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InventoryLot_inventoryItemId_expiry_idx" ON "InventoryLot"("inventoryItemId", "expiry");

-- AddForeignKey
ALTER TABLE "InventoryLot" ADD CONSTRAINT "InventoryLot_inventoryItemId_fkey" FOREIGN KEY ("inventoryItemId") REFERENCES "InventoryItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill each existing InventoryItem into an InventoryLot before dropping aggregate columns
INSERT INTO "InventoryLot" ("id", "inventoryItemId", "quantity", "unit", "expiry", "createdAt", "updatedAt")
SELECT
    'lot-' || "id",
    "id",
    ROUND("quantity"::numeric, 3)::DECIMAL(12,3),
    CASE LOWER(TRIM("unit"))
        WHEN 'piece' THEN 'PIECE'::"Unit"
        WHEN 'pieces' THEN 'PIECE'::"Unit"
        WHEN 'carton' THEN 'CARTON'::"Unit"
        WHEN 'cartons' THEN 'CARTON'::"Unit"
        WHEN 'bag' THEN 'BAG'::"Unit"
        WHEN 'bags' THEN 'BAG'::"Unit"
        WHEN 'loaf' THEN 'LOAF'::"Unit"
        WHEN 'loaves' THEN 'LOAF'::"Unit"
        WHEN 'pack' THEN 'PACK'::"Unit"
        WHEN 'packs' THEN 'PACK'::"Unit"
        WHEN 'bottle' THEN 'BOTTLE'::"Unit"
        WHEN 'bottles' THEN 'BOTTLE'::"Unit"
        WHEN 'block' THEN 'BLOCK'::"Unit"
        WHEN 'blocks' THEN 'BLOCK'::"Unit"
        WHEN 'g' THEN 'GRAM'::"Unit"
        WHEN 'gram' THEN 'GRAM'::"Unit"
        WHEN 'grams' THEN 'GRAM'::"Unit"
        WHEN 'kg' THEN 'KILOGRAM'::"Unit"
        WHEN 'kilogram' THEN 'KILOGRAM'::"Unit"
        WHEN 'kilograms' THEN 'KILOGRAM'::"Unit"
        WHEN 'ml' THEN 'MILLILITER'::"Unit"
        WHEN 'milliliter' THEN 'MILLILITER'::"Unit"
        WHEN 'milliliters' THEN 'MILLILITER'::"Unit"
        WHEN 'l' THEN 'LITER'::"Unit"
        WHEN 'liter' THEN 'LITER'::"Unit"
        WHEN 'liters' THEN 'LITER'::"Unit"
        WHEN 'oz' THEN 'OUNCE'::"Unit"
        WHEN 'ounce' THEN 'OUNCE'::"Unit"
        WHEN 'ounces' THEN 'OUNCE'::"Unit"
        WHEN 'lb' THEN 'POUND'::"Unit"
        WHEN 'lbs' THEN 'POUND'::"Unit"
        WHEN 'pound' THEN 'POUND'::"Unit"
        WHEN 'pounds' THEN 'POUND'::"Unit"
        ELSE 'OTHER'::"Unit"
    END,
    "expiry",
    "createdAt",
    "updatedAt"
FROM "InventoryItem";

-- DropIndex
DROP INDEX "InventoryItem_householdId_expiry_idx";

-- AlterTable
ALTER TABLE "InventoryItem" DROP COLUMN "expiry",
DROP COLUMN "quantity",
DROP COLUMN "unit",
ALTER COLUMN "threshold" SET DATA TYPE DECIMAL(12,3);

-- AlterTable
ALTER TABLE "ReceiptLine" ALTER COLUMN "quantity" SET DATA TYPE DECIMAL(12,3),
DROP COLUMN "unit",
ADD COLUMN     "unit" "Unit";

-- AlterTable
ALTER TABLE "RecipeIngredient" ALTER COLUMN "quantity" SET DATA TYPE DECIMAL(12,3),
DROP COLUMN "unit",
ADD COLUMN     "unit" "Unit";
