/*
 * Publishes the reviewed white-background product PNGs from the frontend worktree
 * to Supabase Storage and points the matching production records at those objects.
 *
 * The upload path is versioned on purpose: browser/CDN caches can never serve an
 * older gray-background asset after the database records have been updated.
 *
 * Usage:
 *   npx tsx scripts/migrate-white-product-images-to-supabase.ts --dry-run
 *   npx tsx scripts/migrate-white-product-images-to-supabase.ts --apply
 */

import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { access, mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { config } from 'dotenv'
import { Client } from 'pg'
import { withVerifiedPostgresTls } from '../src/config/postgres-ssl'

config({ quiet: true })

const execFileAsync = promisify(execFile)
const SCRIPT_DIRECTORY = path.dirname(new URL(import.meta.url).pathname)
const BACKEND_ROOT = path.resolve(SCRIPT_DIRECTORY, '..')
const FRONTEND_ROOT = path.resolve(BACKEND_ROOT, '../frontend')
const FRONTEND_PUBLIC_ROOT = path.join(FRONTEND_ROOT, 'public')
const PRODUCT_IMAGE_ROOT = path.join(
  FRONTEND_PUBLIC_ROOT,
  'images/products/generated',
)
const BACKUP_DIRECTORY = path.join(BACKEND_ROOT, 'data/product-image-backups')
const STORAGE_BUCKET = 'product-images'
const STORAGE_PREFIX = 'catalog/white-background-20261012'
const MAX_IMAGE_BYTES = 6 * 1024 * 1024
const APPLY_FLAG = '--apply'
const DRY_RUN_FLAG = '--dry-run'

interface ImageRow {
  id: number
  productId: number
  imageUrl: string
}

interface ModelPosterRow {
  id: number
  productId: number
  posterUrl: string
}

interface ProductImageAsset {
  localPath: string
  legacyUrl: string
  objectPath: string
  publicUrl: string
  byteLength: number
  sha256: string
  imageRows: ImageRow[]
  modelPosterRows: ModelPosterRow[]
}

interface StorageBucket {
  id: string
  name: string
  public: boolean
}

function getArgumentMode() {
  const argumentsSet = new Set(process.argv.slice(2))
  for (const argument of argumentsSet) {
    if (![APPLY_FLAG, DRY_RUN_FLAG].includes(argument)) {
      throw new Error(`Unknown argument: ${argument}`)
    }
  }
  if (argumentsSet.has(APPLY_FLAG) && argumentsSet.has(DRY_RUN_FLAG)) {
    throw new Error('Use either --dry-run or --apply, not both.')
  }
  return argumentsSet.has(APPLY_FLAG) ? 'apply' : 'dry-run'
}

function getSupabaseBaseUrl() {
  const configuredUrl = process.env.SUPABASE_URL?.trim()
  if (configuredUrl) return configuredUrl.replace(/\/$/, '')

  const connectionString = process.env.DIRECT_URL ?? process.env.DATABASE_URL
  if (!connectionString) {
    throw new Error('DIRECT_URL or DATABASE_URL is required.')
  }
  const databaseUser = decodeURIComponent(new URL(connectionString).username)
  const projectReference = databaseUser.match(/^postgres\.([a-z0-9]+)$/i)?.[1]
  if (!projectReference) {
    throw new Error('Unable to infer the Supabase project reference from DATABASE_URL.')
  }
  return `https://${projectReference}.supabase.co`
}

function getStorageHeaders() {
  const secretKey = process.env.SUPABASE_SECRET_KEY?.trim()
  if (!secretKey) throw new Error('SUPABASE_SECRET_KEY is required.')
  return {
    apikey: secretKey,
    Authorization: `Bearer ${secretKey}`,
  }
}

function encodePath(value: string) {
  return value.split('/').map(encodeURIComponent).join('/')
}

function isInsideDirectory(filePath: string, directory: string) {
  const relative = path.relative(directory, filePath)
  return relative && !relative.startsWith(`..${path.sep}`) && relative !== '..'
}

async function getChangedImagePaths() {
  const { stdout } = await execFileAsync(
    'git',
    ['-C', FRONTEND_ROOT, 'diff', '--name-only', '--', 'public/images/products/generated'],
    { maxBuffer: 1024 * 1024 },
  )

  const files = stdout
    .split('\n')
    .map((file) => file.trim())
    .filter(Boolean)
    .map((file) => path.resolve(FRONTEND_ROOT, file))

  if (!files.length) {
    throw new Error('No modified product images were found in the frontend worktree.')
  }

  for (const filePath of files) {
    if (!isInsideDirectory(filePath, PRODUCT_IMAGE_ROOT) || !filePath.endsWith('.png')) {
      throw new Error(`Unexpected product image path: ${filePath}`)
    }
    await access(filePath)
  }
  return files.sort()
}

async function getImageMetadata(localPath: string) {
  const fileStat = await stat(localPath)
  if (!fileStat.isFile()) throw new Error(`${localPath} is not a file.`)
  if (fileStat.size <= 0 || fileStat.size > MAX_IMAGE_BYTES) {
    throw new Error(`${localPath} is outside the allowed image size limit.`)
  }
  const contents = await readFile(localPath)
  const pngSignature = '89504e470d0a1a0a'
  if (contents.subarray(0, 8).toString('hex') !== pngSignature) {
    throw new Error(`${localPath} is not a PNG file.`)
  }
  return {
    byteLength: fileStat.size,
    sha256: createHash('sha256').update(contents).digest('hex'),
  }
}

async function listMatchingDatabaseRows(client: Client, legacyUrls: string[]) {
  const [images, posters] = await Promise.all([
    client.query<ImageRow>(
      `SELECT id, "productId", "imageUrl"
       FROM product_images
       WHERE "imageUrl" = ANY($1::text[])
       ORDER BY "productId", "sortOrder", id`,
      [legacyUrls],
    ),
    client.query<ModelPosterRow>(
      `SELECT id, "productId", "posterUrl"
       FROM product_3d_models
       WHERE "posterUrl" = ANY($1::text[])
       ORDER BY "productId", id`,
      [legacyUrls],
    ),
  ])
  return { imageRows: images.rows, modelPosterRows: posters.rows }
}

async function buildAssets(client: Client, baseUrl: string) {
  const changedPaths = await getChangedImagePaths()
  const legacyUrls = changedPaths.map(
    (localPath) => `/${path.relative(FRONTEND_PUBLIC_ROOT, localPath).split(path.sep).join('/')}`,
  )
  const rows = await listMatchingDatabaseRows(client, legacyUrls)
  const imageRowsByUrl = new Map<string, ImageRow[]>()
  const modelRowsByUrl = new Map<string, ModelPosterRow[]>()

  for (const row of rows.imageRows) {
    imageRowsByUrl.set(row.imageUrl, [...(imageRowsByUrl.get(row.imageUrl) ?? []), row])
  }
  for (const row of rows.modelPosterRows) {
    modelRowsByUrl.set(row.posterUrl, [...(modelRowsByUrl.get(row.posterUrl) ?? []), row])
  }

  const assets: ProductImageAsset[] = []
  let alreadyHosted = 0
  for (const localPath of changedPaths) {
    const relativeFromPublic = path
      .relative(FRONTEND_PUBLIC_ROOT, localPath)
      .split(path.sep)
      .join('/')
    const legacyUrl = `/${relativeFromPublic}`
    const imageRows = imageRowsByUrl.get(legacyUrl) ?? []
    const modelPosterRows = modelRowsByUrl.get(legacyUrl) ?? []

    if (!imageRows.length && !modelPosterRows.length) {
      alreadyHosted += 1
      continue
    }

    const metadata = await getImageMetadata(localPath)
    const objectPath = `${STORAGE_PREFIX}/${relativeFromPublic.replace('images/products/generated/', '')}`
    assets.push({
      localPath,
      legacyUrl,
      objectPath,
      publicUrl: `${baseUrl}/storage/v1/object/public/${STORAGE_BUCKET}/${encodePath(objectPath)}`,
      ...metadata,
      imageRows,
      modelPosterRows,
    })
  }

  if (!assets.length) throw new Error('No database-linked product images are available to migrate.')
  if (new Set(assets.map((asset) => asset.publicUrl)).size !== assets.length) {
    throw new Error('Generated Supabase public URLs are not unique.')
  }

  return { assets, changedCount: changedPaths.length, alreadyHosted }
}

async function assertPublicImageBucket(baseUrl: string) {
  const response = await fetch(`${baseUrl}/storage/v1/bucket`, {
    headers: getStorageHeaders(),
    signal: AbortSignal.timeout(30_000),
  })
  if (!response.ok) throw new Error(`Could not list Supabase buckets (${response.status}).`)
  const buckets = (await response.json()) as StorageBucket[]
  const bucket = buckets.find(({ id, name }) => id === STORAGE_BUCKET || name === STORAGE_BUCKET)
  if (!bucket) throw new Error(`Supabase bucket ${STORAGE_BUCKET} does not exist.`)
  if (!bucket.public) throw new Error(`Supabase bucket ${STORAGE_BUCKET} must be public.`)
}

async function uploadAsset(baseUrl: string, asset: ProductImageAsset) {
  const contents = await readFile(asset.localPath)
  const response = await fetch(
    `${baseUrl}/storage/v1/object/${STORAGE_BUCKET}/${encodePath(asset.objectPath)}`,
    {
      method: 'POST',
      headers: {
        ...getStorageHeaders(),
        'Content-Type': 'image/png',
        'Cache-Control': 'public, max-age=31536000, immutable',
        'x-upsert': 'true',
      },
      body: contents,
      signal: AbortSignal.timeout(60_000),
    },
  )
  if (!response.ok) {
    throw new Error(`Could not upload ${asset.objectPath} (${response.status}): ${await response.text()}`)
  }
}

async function verifyPublicAsset(asset: ProductImageAsset) {
  const response = await fetch(asset.publicUrl, {
    method: 'HEAD',
    signal: AbortSignal.timeout(30_000),
  })
  if (!response.ok) throw new Error(`Public image check failed for ${asset.objectPath} (${response.status}).`)
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? ''
  if (!contentType.includes('image/png')) {
    throw new Error(`Public image ${asset.objectPath} has unexpected Content-Type ${contentType || '(missing)'}.`)
  }
  const length = Number(response.headers.get('content-length'))
  if (Number.isFinite(length) && length !== asset.byteLength) {
    throw new Error(`Public image ${asset.objectPath} has an unexpected byte length.`)
  }
}

async function writeBackup(assets: ProductImageAsset[]) {
  await mkdir(BACKUP_DIRECTORY, { recursive: true })
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').replace('Z', '')
  const backupPath = path.join(BACKUP_DIRECTORY, `white-image-migration-${timestamp}.json`)
  const payload = {
    createdAt: new Date().toISOString(),
    storageBucket: STORAGE_BUCKET,
    assets: assets.map((asset) => ({
      localPath: path.relative(FRONTEND_ROOT, asset.localPath),
      legacyUrl: asset.legacyUrl,
      publicUrl: asset.publicUrl,
      sha256: asset.sha256,
      productImages: asset.imageRows,
      modelPosters: asset.modelPosterRows,
    })),
  }
  await writeFile(backupPath, `${JSON.stringify(payload, null, 2)}\n`)
  return backupPath
}

async function updateDatabaseUrls(client: Client, assets: ProductImageAsset[]) {
  await client.query('BEGIN')
  try {
    for (const asset of assets) {
      for (const row of asset.imageRows) {
        const result = await client.query(
          `UPDATE product_images
           SET "imageUrl" = $1
           WHERE id = $2 AND "imageUrl" = $3`,
          [asset.publicUrl, row.id, asset.legacyUrl],
        )
        if (result.rowCount !== 1) throw new Error(`Product image ${row.id} changed during migration.`)
      }
      for (const row of asset.modelPosterRows) {
        const result = await client.query(
          `UPDATE product_3d_models
           SET "posterUrl" = $1
           WHERE id = $2 AND "posterUrl" = $3`,
          [asset.publicUrl, row.id, asset.legacyUrl],
        )
        if (result.rowCount !== 1) throw new Error(`3D poster ${row.id} changed during migration.`)
      }
    }
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  }
}

async function verifyDatabaseUrls(client: Client, assets: ProductImageAsset[]) {
  const imageIds = assets.flatMap((asset) => asset.imageRows.map((row) => row.id))
  const posterIds = assets.flatMap((asset) => asset.modelPosterRows.map((row) => row.id))
  const expectedUrlById = new Map(
    assets.flatMap((asset) => [
      ...asset.imageRows.map((row) => [row.id, asset.publicUrl] as const),
      ...asset.modelPosterRows.map((row) => [row.id, asset.publicUrl] as const),
    ]),
  )
  const [images, posters] = await Promise.all([
    imageIds.length
      ? client.query<{ id: number; imageUrl: string }>(
          `SELECT id, "imageUrl" FROM product_images WHERE id = ANY($1::int[])`,
          [imageIds],
        )
      : Promise.resolve({ rows: [] as { id: number; imageUrl: string }[] }),
    posterIds.length
      ? client.query<{ id: number; posterUrl: string }>(
          `SELECT id, "posterUrl" FROM product_3d_models WHERE id = ANY($1::int[])`,
          [posterIds],
        )
      : Promise.resolve({ rows: [] as { id: number; posterUrl: string }[] }),
  ])
  for (const row of images.rows) {
    if (row.imageUrl !== expectedUrlById.get(row.id)) throw new Error(`Product image ${row.id} was not updated.`)
  }
  for (const row of posters.rows) {
    if (row.posterUrl !== expectedUrlById.get(row.id)) throw new Error(`3D poster ${row.id} was not updated.`)
  }
  if (images.rows.length !== imageIds.length || posters.rows.length !== posterIds.length) {
    throw new Error('Database verification returned an unexpected number of records.')
  }
}

async function main() {
  const mode = getArgumentMode()
  const connectionString = process.env.DATABASE_URL
  if (!connectionString) throw new Error('DATABASE_URL is required.')
  const baseUrl = getSupabaseBaseUrl()
  const client = new Client({
    connectionString: withVerifiedPostgresTls(connectionString),
    connectionTimeoutMillis: 15_000,
    query_timeout: 30_000,
  })

  await client.connect()
  try {
    const { assets, changedCount, alreadyHosted } = await buildAssets(client, baseUrl)
    const imageReferences = assets.reduce((count, asset) => count + asset.imageRows.length, 0)
    const posterReferences = assets.reduce((count, asset) => count + asset.modelPosterRows.length, 0)
    console.log(JSON.stringify({
      mode,
      changedLocalImages: changedCount,
      databaseLinkedAssets: assets.length,
      productImageReferences: imageReferences,
      modelPosterReferences: posterReferences,
      alreadyHostedOrUnreferenced: alreadyHosted,
      destination: `${baseUrl}/storage/v1/object/public/${STORAGE_BUCKET}/${STORAGE_PREFIX}/…`,
    }, null, 2))

    if (mode === 'dry-run') {
      console.log('Dry run complete. No Supabase Storage objects or database records were changed.')
      return
    }

    await assertPublicImageBucket(baseUrl)
    for (const [index, asset] of assets.entries()) {
      await uploadAsset(baseUrl, asset)
      await verifyPublicAsset(asset)
      if ((index + 1) % 20 === 0 || index + 1 === assets.length) {
        console.log(`Uploaded and verified ${index + 1}/${assets.length} image assets.`)
      }
    }

    const backupPath = await writeBackup(assets)
    await updateDatabaseUrls(client, assets)
    await verifyDatabaseUrls(client, assets)
    console.log(`Success: ${imageReferences} product image record(s) and ${posterReferences} 3D poster record(s) now use Supabase Storage.`)
    console.log(`Database backup: ${backupPath}`)
  } finally {
    await client.end()
  }
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
