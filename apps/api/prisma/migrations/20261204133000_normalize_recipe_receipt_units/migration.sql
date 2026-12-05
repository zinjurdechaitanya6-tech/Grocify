-- Corrective idempotent migration: safely convert ReceiptLine.unit and RecipeIngredient.unit
-- from string columns to "Unit" enum when not already converted.
DO $$
DECLARE
    tbl TEXT;
    col_udt TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['ReceiptLine', 'RecipeIngredient'] LOOP
        SELECT udt_name
        INTO col_udt
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = tbl
          AND column_name = 'unit';

        IF col_udt IS NOT NULL AND col_udt <> 'Unit' THEN
            EXECUTE format('ALTER TABLE %I ADD COLUMN "unit_new" "Unit"', tbl);
            EXECUTE format($sql$
                UPDATE %I
                SET "unit_new" = CASE LOWER(TRIM("unit"::text))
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
                END
                WHERE "unit" IS NOT NULL
            $sql$, tbl);
            EXECUTE format('ALTER TABLE %I DROP COLUMN "unit"', tbl);
            EXECUTE format('ALTER TABLE %I RENAME COLUMN "unit_new" TO "unit"', tbl);
        END IF;
    END LOOP;
END $$;
