ALTER TABLE "products"
  ADD COLUMN "nameEn" TEXT,
  ADD COLUMN "descriptionEn" TEXT,
  ADD COLUMN "descriptionHighlights" JSONB,
  ADD COLUMN "technicalSpecifications" JSONB,
  ADD COLUMN "usageGuide" TEXT,
  ADD COLUMN "usageGuidePoints" JSONB,
  ADD COLUMN "salesPolicy" TEXT,
  ADD COLUMN "salesPolicyPoints" JSONB,
  ADD COLUMN "stock" INTEGER,
  ADD COLUMN "isFeatured" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "materialIds" JSONB,
  ADD COLUMN "supplierId" TEXT;

ALTER TABLE "product_images" ADD COLUMN "view" TEXT;
