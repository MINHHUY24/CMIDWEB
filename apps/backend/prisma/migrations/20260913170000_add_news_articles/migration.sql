CREATE TYPE "NewsStatus" AS ENUM ('DRAFT', 'PUBLISHED');

CREATE TABLE "news_articles" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "titleEn" TEXT,
    "summary" TEXT NOT NULL,
    "summaryEn" TEXT,
    "body" JSONB NOT NULL,
    "bodyEn" JSONB,
    "highlights" JSONB NOT NULL,
    "highlightsEn" JSONB,
    "tags" JSONB NOT NULL,
    "tagsEn" JSONB,
    "category" TEXT NOT NULL,
    "imageUrl" TEXT NOT NULL,
    "readingMinutes" INTEGER NOT NULL DEFAULT 4,
    "isFeatured" BOOLEAN NOT NULL DEFAULT false,
    "status" "NewsStatus" NOT NULL DEFAULT 'DRAFT',
    "publishedAt" TIMESTAMP(3) NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "news_articles_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "news_articles_slug_key" ON "news_articles"("slug");
CREATE INDEX "news_articles_status_isFeatured_publishedAt_idx" ON "news_articles"("status", "isFeatured", "publishedAt");
CREATE INDEX "news_articles_category_status_idx" ON "news_articles"("category", "status");
