-- AlterTable
ALTER TABLE "PriceObservation" DROP CONSTRAINT "PriceObservation_storeId_fkey";
ALTER TABLE "PriceObservation" ALTER COLUMN "storeId" DROP NOT NULL;
ALTER TABLE "PriceObservation" ADD CONSTRAINT "PriceObservation_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "ReceiptLine" ADD COLUMN "unitLabel" TEXT;
