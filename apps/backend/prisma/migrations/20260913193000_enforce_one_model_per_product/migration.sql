-- Keep only the newest model when legacy data contains several models for one
-- product. The product can generate a replacement from its own admin editor.
WITH "ranked_product_models" AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (
      PARTITION BY "productId"
      ORDER BY "isActive" DESC, "updatedAt" DESC, "id" DESC
    ) AS "position"
  FROM "product_3d_models"
)
DELETE FROM "product_3d_models"
WHERE "id" IN (
  SELECT "id" FROM "ranked_product_models" WHERE "position" > 1
);

-- A generated file must never be linked to multiple products. Preserve the
-- newest owner and detach legacy duplicate associations before adding the
-- database constraint.
WITH "ranked_model_owners" AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (
      PARTITION BY "modelUrl"
      ORDER BY "updatedAt" DESC, "id" DESC
    ) AS "position"
  FROM "product_3d_models"
)
DELETE FROM "product_3d_models"
WHERE "id" IN (
  SELECT "id" FROM "ranked_model_owners" WHERE "position" > 1
);

DROP INDEX IF EXISTS "product_3d_models_productId_idx";
CREATE UNIQUE INDEX "product_3d_models_productId_key" ON "product_3d_models"("productId");
CREATE UNIQUE INDEX "product_3d_models_modelUrl_key" ON "product_3d_models"("modelUrl");
