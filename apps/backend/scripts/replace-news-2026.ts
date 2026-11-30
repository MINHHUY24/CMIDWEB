/**
 * Replaces the legacy 2025 news collection with 15 curated 2026 articles.
 *
 * Safe by default: run a validation-only preview first.
 *   npm run news:replace-2026
 *   npm run news:replace-2026 -- --apply
 */
import 'dotenv/config'

import { constants } from 'node:fs'
import { access, mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { PrismaPg } from '@prisma/adapter-pg'
import { withVerifiedPostgresTls } from '../src/config/postgres-ssl'
import { NewsStatus, Prisma, PrismaClient } from '../src/generated/prisma/client'
import { curatedNewsArticles, legacyNewsSlugs, type CuratedNewsArticle } from '../src/news/content/news-2026'

const NEWS_BUCKET = 'news-images'
const APPLY_FLAG = '--apply'
const DRY_RUN_FLAG = '--dry-run'
const MAX_IMAGE_SIZE_BYTES = 5_242_880
const BACKEND_ROOT = path.resolve(__dirname, '..')
const ASSET_DIRECTORY = path.join(BACKEND_ROOT, 'assets', 'news', '2026')
const BACKUP_DIRECTORY = path.join(BACKEND_ROOT, 'data', 'news-backups')

interface NewsImageAsset {
  article: CuratedNewsArticle
  objectPath: string
  publicUrl: string
  bytes: Buffer
}

interface StorageConfig {
  baseUrl: string
  secretKey: string
}

interface StorageBucket {
  id: string
  name: string
  public: boolean
}

function formatTimestamp(date = new Date()) {
  return date.toISOString().replace(/[:.]/g, '-').replace('T', '_').replace('Z', '')
}

function sameStringSet(actual: readonly string[], expected: readonly string[]) {
  return actual.length === expected.length && actual.every((value) => expected.includes(value))
}

function assertManifest() {
  if (curatedNewsArticles.length !== 15) {
    throw new Error(`Expected exactly 15 curated articles, received ${curatedNewsArticles.length}.`)
  }

  const slugs = curatedNewsArticles.map((article) => article.slug)
  const imageFiles = curatedNewsArticles.map((article) => article.imageFile)
  const sortOrders = curatedNewsArticles.map((article) => article.sortOrder)

  if (new Set(slugs).size !== slugs.length) throw new Error('The curated article list contains duplicate slugs.')
  if (new Set(imageFiles).size !== imageFiles.length) throw new Error('The curated article list contains duplicate image filenames.')
  if (new Set(sortOrders).size !== sortOrders.length) throw new Error('The curated article list contains duplicate sort orders.')

  for (const article of curatedNewsArticles) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(article.slug)) throw new Error(`Invalid slug: ${article.slug}`)
    if (!article.title || !article.summary || article.body.length < 7 || article.highlights.length < 3 || article.tags.length < 3) {
      throw new Error(`Article ${article.slug} is missing required editorial content.`)
    }
    if (!article.imageFile.endsWith('.webp')) throw new Error(`Article ${article.slug} must use a WebP cover image.`)
    if (!Number.isInteger(article.readingMinutes) || article.readingMinutes < 1 || article.readingMinutes > 120) {
      throw new Error(`Article ${article.slug} has an invalid reading time.`)
    }
  }
}

async function validateImageAssets(baseUrl: string): Promise<NewsImageAsset[]> {
  const assets = await Promise.all(curatedNewsArticles.map(async (article) => {
    const filePath = path.join(ASSET_DIRECTORY, article.imageFile)
    await access(filePath, constants.R_OK)
    const bytes = await readFile(filePath)

    if (bytes.byteLength > MAX_IMAGE_SIZE_BYTES) {
      throw new Error(`${article.imageFile} exceeds the ${MAX_IMAGE_SIZE_BYTES} byte Storage limit.`)
    }
    if (bytes.subarray(0, 4).toString('ascii') !== 'RIFF' || bytes.subarray(8, 12).toString('ascii') !== 'WEBP') {
      throw new Error(`${article.imageFile} is not a valid WebP image.`)
    }

    const objectPath = `news/2026/${article.slug}/cover.webp`
    return {
      article,
      objectPath,
      publicUrl: `${baseUrl}/storage/v1/object/public/${NEWS_BUCKET}/${objectPath}`,
      bytes,
    }
  }))

  return assets
}

function getSupabaseBaseUrl() {
  const configuredUrl = process.env.SUPABASE_URL?.trim()
  if (configuredUrl) return configuredUrl.replace(/\/$/, '')

  const connectionString = process.env.DIRECT_URL ?? process.env.DATABASE_URL
  if (!connectionString) throw new Error('DIRECT_URL or DATABASE_URL is required to infer the Supabase project URL.')

  const databaseUser = decodeURIComponent(new URL(connectionString).username)
  const projectReference = databaseUser.match(/^postgres\.([a-z0-9]+)$/i)?.[1]
  if (!projectReference) throw new Error('Unable to infer the Supabase project reference from the database connection.')

  return `https://${projectReference}.supabase.co`
}

function getStorageConfig(): StorageConfig {
  const secretKey = process.env.SUPABASE_SECRET_KEY?.trim()
  if (!secretKey) throw new Error('SUPABASE_SECRET_KEY is required when applying the replacement.')

  return { baseUrl: getSupabaseBaseUrl(), secretKey }
}

function storageHeaders(storage: StorageConfig) {
  return {
    apikey: storage.secretKey,
    Authorization: `Bearer ${storage.secretKey}`,
  }
}

async function assertStorageResponse(response: Response, action: string) {
  if (response.ok) return
  const detail = (await response.text()).slice(0, 500)
  throw new Error(`${action} failed (${response.status} ${response.statusText}): ${detail}`)
}

async function ensureNewsBucket(storage: StorageConfig) {
  const listResponse = await fetch(`${storage.baseUrl}/storage/v1/bucket`, {
    headers: storageHeaders(storage),
  })
  await assertStorageResponse(listResponse, 'Listing Supabase Storage buckets')
  const buckets = await listResponse.json() as StorageBucket[]
  const existingBucket = buckets.find((bucket) => bucket.id === NEWS_BUCKET || bucket.name === NEWS_BUCKET)

  if (existingBucket) {
    if (!existingBucket.public) {
      throw new Error(`The existing ${NEWS_BUCKET} bucket is private. Refusing to publish public article image URLs into it.`)
    }
    return
  }

  const createResponse = await fetch(`${storage.baseUrl}/storage/v1/bucket`, {
    method: 'POST',
    headers: { ...storageHeaders(storage), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: NEWS_BUCKET,
      name: NEWS_BUCKET,
      public: true,
      file_size_limit: MAX_IMAGE_SIZE_BYTES,
      allowed_mime_types: ['image/webp'],
    }),
  })
  await assertStorageResponse(createResponse, `Creating the ${NEWS_BUCKET} bucket`)
}

async function uploadImages(storage: StorageConfig, assets: NewsImageAsset[]) {
  for (const asset of assets) {
    const response = await fetch(`${storage.baseUrl}/storage/v1/object/${NEWS_BUCKET}/${asset.objectPath}`, {
      method: 'POST',
      headers: {
        ...storageHeaders(storage),
        'Content-Type': 'image/webp',
        'Cache-Control': 'public, max-age=31536000, immutable',
        'x-upsert': 'true',
      },
      body: asset.bytes,
    })
    await assertStorageResponse(response, `Uploading ${asset.article.imageFile}`)
  }
}

async function getExactLegacyArticles(prisma: PrismaClient) {
  const articles = await prisma.newsArticle.findMany({ orderBy: { slug: 'asc' } })
  const actualSlugs = articles.map((article) => article.slug).sort()
  const expectedSlugs = [...legacyNewsSlugs].sort()

  if (!sameStringSet(actualSlugs, expectedSlugs)) {
    throw new Error(
      `Safety stop: expected only the ${expectedSlugs.length} legacy news articles, but found ${articles.length} different record(s). No data was changed.`,
    )
  }

  return articles
}

function makeCreateInputs(assets: NewsImageAsset[]): Prisma.NewsArticleCreateManyInput[] {
  return assets.map(({ article, publicUrl }) => ({
    slug: article.slug,
    title: article.title,
    titleEn: null,
    summary: article.summary,
    summaryEn: null,
    body: article.body as Prisma.InputJsonValue,
    bodyEn: Prisma.JsonNull,
    highlights: article.highlights as Prisma.InputJsonValue,
    highlightsEn: Prisma.JsonNull,
    tags: article.tags as Prisma.InputJsonValue,
    tagsEn: Prisma.JsonNull,
    category: article.category,
    imageUrl: publicUrl,
    readingMinutes: article.readingMinutes,
    isFeatured: article.isFeatured,
    status: NewsStatus.PUBLISHED,
    publishedAt: new Date(article.publishedAt),
    sortOrder: article.sortOrder,
  }))
}

async function writeBackup(legacyArticles: unknown[]) {
  await mkdir(BACKUP_DIRECTORY, { recursive: true })
  const backupPath = path.join(BACKUP_DIRECTORY, `news-before-replace-${formatTimestamp()}.json`)
  const backup = {
    createdAt: new Date().toISOString(),
    purpose: 'Backup created before replacing the legacy news collection with 15 curated 2026 articles.',
    legacySlugs: legacyNewsSlugs,
    articles: legacyArticles,
  }
  await writeFile(backupPath, `${JSON.stringify(backup, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' })
  return backupPath
}

async function replaceArticles(prisma: PrismaClient, legacyArticles: Awaited<ReturnType<typeof getExactLegacyArticles>>, createInputs: Prisma.NewsArticleCreateManyInput[]) {
  const expectedLegacySlugs = [...legacyNewsSlugs].sort()
  const expectedCuratedSlugs = curatedNewsArticles.map((article) => article.slug).sort()

  await prisma.$transaction(async (transaction) => {
    const currentArticles = await transaction.newsArticle.findMany({ select: { id: true, slug: true }, orderBy: { slug: 'asc' } })
    const currentSlugs = currentArticles.map((article) => article.slug)
    if (!sameStringSet(currentSlugs, expectedLegacySlugs)) {
      throw new Error('Safety stop: the news collection changed after validation. The transaction was rolled back.')
    }

    const deleted = await transaction.newsArticle.deleteMany({ where: { id: { in: legacyArticles.map((article) => article.id) } } })
    if (deleted.count !== legacyNewsSlugs.length) {
      throw new Error(`Expected to delete ${legacyNewsSlugs.length} legacy articles, deleted ${deleted.count}.`)
    }

    const created = await transaction.newsArticle.createMany({ data: createInputs })
    if (created.count !== curatedNewsArticles.length) {
      throw new Error(`Expected to create ${curatedNewsArticles.length} curated articles, created ${created.count}.`)
    }

    await transaction.auditLog.create({
      data: {
        actorEmail: 'content-migration@cmid.local',
        action: 'content.news.replace_collection',
        module: 'news',
        entityType: 'news-collection',
        beforeData: { count: legacyNewsSlugs.length, slugs: expectedLegacySlugs },
        afterData: { count: curatedNewsArticles.length, slugs: expectedCuratedSlugs },
      },
    })
  }, { timeout: 30_000 })
}

async function verifyPublishedCollection(prisma: PrismaClient, assets: NewsImageAsset[]) {
  const articles = await prisma.newsArticle.findMany({
    select: { slug: true, status: true, imageUrl: true, title: true },
    orderBy: { sortOrder: 'asc' },
  })
  const expectedSlugs = curatedNewsArticles.map((article) => article.slug).sort()
  const expectedImageUrls = new Map(assets.map((asset) => [asset.article.slug, asset.publicUrl]))

  if (!sameStringSet(articles.map((article) => article.slug).sort(), expectedSlugs)) {
    throw new Error('Post-write verification failed: the news collection does not match the 15 curated slugs.')
  }
  for (const article of articles) {
    if (article.status !== NewsStatus.PUBLISHED || article.imageUrl !== expectedImageUrls.get(article.slug)) {
      throw new Error(`Post-write verification failed for ${article.slug}.`)
    }
  }
}

async function main() {
  const argumentsSet = new Set(process.argv.slice(2))
  const isApply = argumentsSet.has(APPLY_FLAG)
  if (argumentsSet.has('--help')) {
    console.log('Usage: npm run news:replace-2026 [-- --dry-run | --apply]')
    return
  }
  if (argumentsSet.has(DRY_RUN_FLAG) && isApply) {
    throw new Error('Use either --dry-run or --apply, not both.')
  }
  for (const argument of argumentsSet) {
    if (![APPLY_FLAG, DRY_RUN_FLAG].includes(argument)) throw new Error(`Unknown argument: ${argument}`)
  }

  assertManifest()
  const baseUrl = getSupabaseBaseUrl()
  const assets = await validateImageAssets(baseUrl)
  const connectionString = process.env.DATABASE_URL
  if (!connectionString) throw new Error('DATABASE_URL is required.')
  const prisma = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: withVerifiedPostgresTls(connectionString),
    }),
  })

  try {
    await prisma.$connect()
    const legacyArticles = await getExactLegacyArticles(prisma)
    console.log(`Validated ${curatedNewsArticles.length} curated articles, ${assets.length} WebP images, and ${legacyArticles.length} exact legacy records.`)

    if (!isApply) {
      console.log('Dry run complete. No Supabase Storage or database records were changed. Run again with --apply to proceed.')
      return
    }

    const backupPath = await writeBackup(legacyArticles)
    console.log(`Backup written to ${backupPath}`)

    const storage = getStorageConfig()
    await ensureNewsBucket(storage)
    await uploadImages(storage, assets)
    console.log(`Uploaded ${assets.length} cover images to the public ${NEWS_BUCKET} bucket.`)

    const createInputs = makeCreateInputs(assets)
    await replaceArticles(prisma, legacyArticles, createInputs)
    await verifyPublishedCollection(prisma, assets)
    console.log(`Success: replaced ${legacyArticles.length} legacy articles with ${curatedNewsArticles.length} published articles.`)
  } finally {
    await prisma.$disconnect()
  }
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
