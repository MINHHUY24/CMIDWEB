ALTER TABLE "products" ADD COLUMN "stockByStore" JSONB;

UPDATE "products"
SET "stockByStore" = jsonb_build_array(
  jsonb_build_object('storeId', "stockStoreId", 'quantity', "stock")
)
WHERE "stockStoreId" IS NOT NULL AND "stock" IS NOT NULL;

ALTER TABLE "products" DROP COLUMN "stockStoreId";
