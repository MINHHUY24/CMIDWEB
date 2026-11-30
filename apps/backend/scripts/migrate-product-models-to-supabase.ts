/**
 * Moves product GLB files from frontend/public/models/generated into a public
 * Supabase Storage bucket and replaces only the corresponding database URLs.
 *
 * Safe by default: validates the exact database records and local GLB files.
 *   npm run models:migrate-to-supabase
 *   npm run models:migrate-to-supabase -- --apply
 */
import 'dotenv/config';

import { constants } from 'node:fs';
import {
  access,
  mkdir,
  open,
  readdir,
  stat,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { withVerifiedPostgresTls } from '../src/config/postgres-ssl';
import { PrismaClient } from '../src/generated/prisma/client';

const APPLY_FLAG = '--apply';
const DRY_RUN_FLAG = '--dry-run';
const DEFAULT_BUCKET = 'product-models';
const MAX_MODEL_SIZE_BYTES = 50 * 1024 * 1024;
const MOBILE_AR_RECOMMENDED_SIZE_BYTES = 15 * 1024 * 1024;
const TUS_RESUMABLE_VERSION = '1.0.0';
const TUS_CHUNK_SIZE_BYTES = 6 * 1024 * 1024;
const UPLOAD_RETRY_DELAYS_MS = [0, 1_000, 3_000, 7_000];
const GENERATED_MODEL_URL =
  /^\/models\/generated\/([a-f0-9]{32})\.glb(?:\?.*)?$/i;
const BACKEND_ROOT = path.resolve(__dirname, '..');
const MODEL_DIRECTORY = path.resolve(
  BACKEND_ROOT,
  '../frontend/public/models/generated',
);
const BACKUP_DIRECTORY = path.join(BACKEND_ROOT, 'data', 'model-backups');

interface StorageConfig {
  baseUrl: string;
  secretKey: string;
}

interface StorageBucket {
  id: string;
  name: string;
  public: boolean;
}

interface ProductModelRecord {
  id: number;
  productId: number;
  modelUrl: string;
  posterUrl: string | null;
  format: string | null;
  version: string | null;
  lodLevel: string | null;
  mobileReady: boolean;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

interface ModelAsset {
  id: number;
  productId: number;
  originalUrl: string;
  fileName: string;
  filePath: string;
  byteLength: number;
  objectPath: string;
  publicUrl: string;
}

interface ModelValidationResult {
  assets: ModelAsset[];
  alreadyHosted: ProductModelRecord[];
  externalModels: ProductModelRecord[];
}

function formatTimestamp(date = new Date()) {
  return date
    .toISOString()
    .replace(/[:.]/g, '-')
    .replace('T', '_')
    .replace('Z', '');
}

function formatBytes(bytes: number) {
  return `${(bytes / 1024 / 1024).toFixed(1)} MiB`;
}

function getSupabaseBaseUrl() {
  const configuredUrl = process.env.SUPABASE_URL?.trim();
  if (configuredUrl) return configuredUrl.replace(/\/$/, '');

  const connectionString = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error(
      'DIRECT_URL or DATABASE_URL is required to infer the Supabase project URL.',
    );
  }

  const databaseUser = decodeURIComponent(new URL(connectionString).username);
  const projectReference = databaseUser.match(/^postgres\.([a-z0-9]+)$/i)?.[1];
  if (!projectReference) {
    throw new Error(
      'Unable to infer the Supabase project reference from the database connection.',
    );
  }

  return `https://${projectReference}.supabase.co`;
}

function getModelBucket() {
  const bucket =
    process.env.SUPABASE_PRODUCT_MODEL_BUCKET?.trim() || DEFAULT_BUCKET;
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)) {
    throw new Error(
      'SUPABASE_PRODUCT_MODEL_BUCKET must be a 3–63 character lowercase bucket ID.',
    );
  }
  return bucket;
}

function getStorageConfig(): StorageConfig {
  const secretKey = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!secretKey) {
    throw new Error(
      'SUPABASE_SECRET_KEY is required when applying the model migration.',
    );
  }

  return { baseUrl: getSupabaseBaseUrl(), secretKey };
}

function storageHeaders(storage: StorageConfig) {
  return {
    apikey: storage.secretKey,
    Authorization: `Bearer ${storage.secretKey}`,
  };
}

function getResumableUploadUrl(baseUrl: string) {
  const parsed = new URL(baseUrl);
  const supabaseHost = /^([a-z0-9-]+)\.supabase\.co$/i.exec(parsed.hostname);
  if (supabaseHost) {
    return `https://${supabaseHost[1]}.storage.supabase.co/storage/v1/upload/resumable`;
  }
  return `${baseUrl}/storage/v1/upload/resumable`;
}

function encodeTusMetadata(value: string) {
  return Buffer.from(value).toString('base64');
}

function describeError(error: unknown) {
  if (!(error instanceof Error)) return String(error);
  const cause = error.cause;
  if (cause instanceof Error) return `${error.message}: ${cause.message}`;
  return error.message;
}

function wait(milliseconds: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, milliseconds));
}

async function retryUploadRequest<T>(
  action: string,
  request: () => Promise<T>,
): Promise<T> {
  let lastError: unknown;
  for (const delay of UPLOAD_RETRY_DELAYS_MS) {
    if (delay) await wait(delay);
    try {
      return await request();
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error(
    `${action} failed after ${UPLOAD_RETRY_DELAYS_MS.length} attempt(s): ${describeError(lastError)}`,
  );
}

async function assertStorageResponse(response: Response, action: string) {
  if (response.ok) return;
  const detail = (await response.text()).slice(0, 500);
  throw new Error(
    `${action} failed (${response.status} ${response.statusText}): ${detail}`,
  );
}

function getGeneratedFileName(modelUrl: string) {
  const match = GENERATED_MODEL_URL.exec(modelUrl);
  return match ? `${match[1].toLowerCase()}.glb` : null;
}

function isAlreadyHosted(modelUrl: string, baseUrl: string, bucket: string) {
  return modelUrl.startsWith(`${baseUrl}/storage/v1/object/public/${bucket}/`);
}

async function assertValidGlb(filePath: string, byteLength: number) {
  const handle = await open(filePath, 'r');
  try {
    const header = Buffer.alloc(12);
    const { bytesRead } = await handle.read(header, 0, header.length, 0);
    const glbMagic = header.subarray(0, 4).toString('ascii');
    const version = header.readUInt32LE(4);
    const declaredLength = header.readUInt32LE(8);

    if (
      bytesRead !== header.length ||
      glbMagic !== 'glTF' ||
      version !== 2 ||
      declaredLength !== byteLength
    ) {
      throw new Error(
        `${path.basename(filePath)} is not a valid, complete GLB 2.0 file.`,
      );
    }
  } finally {
    await handle.close();
  }
}

async function getProductModels(prisma: PrismaClient) {
  return prisma.product3DModel.findMany({
    select: {
      id: true,
      productId: true,
      modelUrl: true,
      posterUrl: true,
      format: true,
      version: true,
      lodLevel: true,
      mobileReady: true,
      isActive: true,
      createdAt: true,
      updatedAt: true,
    },
    orderBy: { productId: 'asc' },
  }) as Promise<ProductModelRecord[]>;
}

async function validateModelAssets(
  records: ProductModelRecord[],
  baseUrl: string,
  bucket: string,
): Promise<ModelValidationResult> {
  const assets: ModelAsset[] = [];
  const alreadyHosted: ProductModelRecord[] = [];
  const externalModels: ProductModelRecord[] = [];
  const missingFiles: string[] = [];

  for (const model of records) {
    const fileName = getGeneratedFileName(model.modelUrl);
    if (!fileName) {
      if (isAlreadyHosted(model.modelUrl, baseUrl, bucket)) {
        alreadyHosted.push(model);
      } else {
        externalModels.push(model);
      }
      continue;
    }

    const filePath = path.join(MODEL_DIRECTORY, fileName);
    try {
      await access(filePath, constants.R_OK);
    } catch {
      missingFiles.push(`product ${model.productId}: ${fileName}`);
      continue;
    }

    const fileStat = await stat(filePath);
    if (fileStat.size > MAX_MODEL_SIZE_BYTES) {
      throw new Error(
        `${fileName} (${formatBytes(fileStat.size)}) exceeds the ${formatBytes(MAX_MODEL_SIZE_BYTES)} Storage limit.`,
      );
    }
    await assertValidGlb(filePath, fileStat.size);

    const objectPath = `products/${model.productId}/${fileName}`;
    assets.push({
      id: model.id,
      productId: model.productId,
      originalUrl: model.modelUrl,
      fileName,
      filePath,
      byteLength: fileStat.size,
      objectPath,
      publicUrl: `${baseUrl}/storage/v1/object/public/${bucket}/${objectPath}`,
    });
  }

  if (missingFiles.length) {
    throw new Error(
      `Safety stop: ${missingFiles.length} database-referenced local GLB file(s) are unavailable. ${missingFiles.join(', ')}. No data was changed.`,
    );
  }

  if (new Set(assets.map((asset) => asset.publicUrl)).size !== assets.length) {
    throw new Error('Safety stop: generated Storage URLs are not unique.');
  }

  return { assets, alreadyHosted, externalModels };
}

async function getUnreferencedLocalModels(assets: ModelAsset[]) {
  const referencedFiles = new Set(assets.map((asset) => asset.fileName));
  const files = await readdir(MODEL_DIRECTORY, { withFileTypes: true });
  return files
    .filter(
      (file) =>
        file.isFile() &&
        /^[a-f0-9]{32}\.glb$/i.test(file.name) &&
        !referencedFiles.has(file.name.toLowerCase()),
    )
    .map((file) => file.name)
    .sort();
}

async function ensureModelBucket(storage: StorageConfig, bucket: string) {
  const listResponse = await fetch(`${storage.baseUrl}/storage/v1/bucket`, {
    headers: storageHeaders(storage),
  });
  await assertStorageResponse(listResponse, 'Listing Supabase Storage buckets');
  const buckets = (await listResponse.json()) as StorageBucket[];
  const existingBucket = buckets.find(
    (candidate) => candidate.id === bucket || candidate.name === bucket,
  );

  if (existingBucket) {
    if (!existingBucket.public) {
      throw new Error(
        `The existing ${bucket} bucket is private. Public model URLs are required for the 3D viewer and AR.`,
      );
    }
    return;
  }

  const createResponse = await fetch(`${storage.baseUrl}/storage/v1/bucket`, {
    method: 'POST',
    headers: { ...storageHeaders(storage), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: bucket,
      name: bucket,
      public: true,
      file_size_limit: MAX_MODEL_SIZE_BYTES,
      allowed_mime_types: ['model/gltf-binary', 'application/octet-stream'],
    }),
  });
  await assertStorageResponse(createResponse, `Creating the ${bucket} bucket`);
}

async function createResumableUpload(
  storage: StorageConfig,
  bucket: string,
  asset: ModelAsset,
) {
  const endpoint = getResumableUploadUrl(storage.baseUrl);
  const response = await retryUploadRequest(
    `Creating resumable upload for ${asset.fileName}`,
    async () => {
      const creation = await fetch(endpoint, {
        method: 'POST',
        headers: {
          ...storageHeaders(storage),
          'Tus-Resumable': TUS_RESUMABLE_VERSION,
          'Upload-Length': String(asset.byteLength),
          'Upload-Metadata': [
            `bucketName ${encodeTusMetadata(bucket)}`,
            `objectName ${encodeTusMetadata(asset.objectPath)}`,
            `contentType ${encodeTusMetadata('model/gltf-binary')}`,
            `cacheControl ${encodeTusMetadata('31536000')}`,
          ].join(','),
          'x-upsert': 'true',
        },
        signal: AbortSignal.timeout(60_000),
      });
      await assertStorageResponse(
        creation,
        `Creating resumable upload for ${asset.fileName}`,
      );
      return creation;
    },
  );
  const location = response.headers.get('location');
  if (!location) {
    throw new Error(
      `Supabase did not return a resumable upload URL for ${asset.fileName}.`,
    );
  }
  return new URL(location, endpoint).toString();
}

async function getResumableUploadOffset(
  storage: StorageConfig,
  uploadUrl: string,
  asset: ModelAsset,
) {
  const response = await fetch(uploadUrl, {
    method: 'HEAD',
    headers: {
      ...storageHeaders(storage),
      'Tus-Resumable': TUS_RESUMABLE_VERSION,
    },
    signal: AbortSignal.timeout(60_000),
  });
  await assertStorageResponse(
    response,
    `Checking resumable upload for ${asset.fileName}`,
  );
  const offset = Number(response.headers.get('upload-offset'));
  if (!Number.isInteger(offset) || offset < 0 || offset > asset.byteLength) {
    throw new Error(
      `Supabase returned an invalid resumable offset for ${asset.fileName}.`,
    );
  }
  return offset;
}

async function uploadModelResumably(
  storage: StorageConfig,
  bucket: string,
  asset: ModelAsset,
) {
  const fileHandle = await open(asset.filePath, 'r');
  try {
    const currentStat = await fileHandle.stat();
    if (currentStat.size !== asset.byteLength) {
      throw new Error(
        `${asset.fileName} changed after validation. Stop and run the migration again.`,
      );
    }

    const uploadUrl = await createResumableUpload(storage, bucket, asset);
    let offset = await getResumableUploadOffset(storage, uploadUrl, asset);
    while (offset < asset.byteLength) {
      const chunkLength = Math.min(
        TUS_CHUNK_SIZE_BYTES,
        asset.byteLength - offset,
      );
      const chunk = Buffer.alloc(chunkLength);
      const { bytesRead } = await fileHandle.read(
        chunk,
        0,
        chunkLength,
        offset,
      );
      if (bytesRead !== chunkLength) {
        throw new Error(
          `Unable to read a complete chunk from ${asset.fileName}.`,
        );
      }

      let completedChunk = false;
      let lastError: unknown;
      for (const delay of UPLOAD_RETRY_DELAYS_MS) {
        if (delay) await wait(delay);
        try {
          const response = await fetch(uploadUrl, {
            method: 'PATCH',
            headers: {
              ...storageHeaders(storage),
              'Tus-Resumable': TUS_RESUMABLE_VERSION,
              'Upload-Offset': String(offset),
              'Content-Type': 'application/offset+octet-stream',
              'Content-Length': String(chunkLength),
            },
            body: chunk as unknown as BodyInit,
            signal: AbortSignal.timeout(120_000),
          });
          await assertStorageResponse(response, `Uploading ${asset.fileName}`);

          const nextOffset = Number(response.headers.get('upload-offset'));
          if (
            !Number.isInteger(nextOffset) ||
            nextOffset !== offset + chunkLength
          ) {
            throw new Error(
              `Supabase returned an unexpected upload offset for ${asset.fileName}.`,
            );
          }
          offset = nextOffset;
          completedChunk = true;
          break;
        } catch (error) {
          lastError = error;
          try {
            const remoteOffset = await getResumableUploadOffset(
              storage,
              uploadUrl,
              asset,
            );
            if (remoteOffset > offset) {
              offset = remoteOffset;
              completedChunk = true;
              break;
            }
          } catch {
            // The retry below will retry both the upload request and the upload URL.
          }
        }
      }
      if (!completedChunk) {
        throw new Error(
          `Uploading ${asset.fileName} failed after ${UPLOAD_RETRY_DELAYS_MS.length} attempt(s): ${describeError(lastError)}`,
        );
      }
    }
  } finally {
    await fileHandle.close();
  }
}

async function uploadModels(
  storage: StorageConfig,
  bucket: string,
  assets: ModelAsset[],
) {
  for (const [index, asset] of assets.entries()) {
    if (await hasMatchingPublicModel(asset)) {
      console.log(
        `Reused ${index + 1}/${assets.length}: product ${asset.productId} is already uploaded.`,
      );
      continue;
    }
    await uploadModelResumably(storage, bucket, asset);
    console.log(
      `Uploaded ${index + 1}/${assets.length}: product ${asset.productId} (${formatBytes(asset.byteLength)}).`,
    );
  }
}

function assertMatchingPublicModel(response: Response, asset: ModelAsset) {
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
  if (
    !contentType.includes('model/gltf-binary') &&
    !contentType.includes('application/octet-stream')
  ) {
    throw new Error(
      `Public ${asset.fileName} has unexpected Content-Type ${contentType || '(missing)'}.`,
    );
  }
  const contentLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength !== asset.byteLength) {
    throw new Error(
      `Public ${asset.fileName} has ${contentLength} bytes; expected ${asset.byteLength}.`,
    );
  }
}

async function hasMatchingPublicModel(asset: ModelAsset) {
  try {
    const response = await fetch(asset.publicUrl, {
      method: 'HEAD',
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) return false;
    assertMatchingPublicModel(response, asset);
    return true;
  } catch {
    return false;
  }
}

async function verifyPublicModels(assets: ModelAsset[]) {
  for (const asset of assets) {
    const response = await retryUploadRequest(
      `Verifying public ${asset.fileName}`,
      async () => {
        const verification = await fetch(asset.publicUrl, {
          method: 'HEAD',
          signal: AbortSignal.timeout(30_000),
        });
        await assertStorageResponse(
          verification,
          `Verifying public ${asset.fileName}`,
        );
        return verification;
      },
    );
    assertMatchingPublicModel(response, asset);
  }
}

async function writeBackup(
  records: ProductModelRecord[],
  assets: ModelAsset[],
  bucket: string,
) {
  await mkdir(BACKUP_DIRECTORY, { recursive: true });
  const backupPath = path.join(
    BACKUP_DIRECTORY,
    `models-before-supabase-migration-${formatTimestamp()}.json`,
  );
  const backup = {
    createdAt: new Date().toISOString(),
    purpose:
      'Backup created before migrating product GLB URLs from local generated assets to Supabase Storage.',
    bucket,
    records,
    plannedChanges: assets.map((asset) => ({
      id: asset.id,
      productId: asset.productId,
      originalUrl: asset.originalUrl,
      publicUrl: asset.publicUrl,
      objectPath: asset.objectPath,
      byteLength: asset.byteLength,
    })),
  };
  await writeFile(backupPath, `${JSON.stringify(backup, null, 2)}\n`, {
    encoding: 'utf8',
    flag: 'wx',
  });
  return backupPath;
}

async function updateModelUrls(prisma: PrismaClient, assets: ModelAsset[]) {
  await prisma.$transaction(
    async (transaction) => {
      const currentRecords = await transaction.product3DModel.findMany({
        where: { id: { in: assets.map((asset) => asset.id) } },
        select: { id: true, modelUrl: true },
      });
      const currentUrlById = new Map(
        currentRecords.map((record) => [record.id, record.modelUrl]),
      );
      if (
        currentRecords.length !== assets.length ||
        assets.some(
          (asset) => currentUrlById.get(asset.id) !== asset.originalUrl,
        )
      ) {
        throw new Error(
          'Safety stop: product model records changed after validation. Database changes were rolled back.',
        );
      }

      for (const asset of assets) {
        await transaction.product3DModel.update({
          where: { id: asset.id },
          data: { modelUrl: asset.publicUrl },
        });
      }

      await transaction.auditLog.create({
        data: {
          actorEmail: 'storage-migration@cmid.local',
          action: 'catalog.product_3d_model.migrate_storage',
          module: 'products',
          entityType: 'product-3d-model-collection',
          beforeData: {
            count: assets.length,
            source: '/models/generated/*.glb',
          },
          afterData: {
            count: assets.length,
            storage: 'supabase',
            bucket: getModelBucket(),
          },
        },
      });
    },
    { timeout: 30_000 },
  );
}

async function verifyDatabaseUrls(prisma: PrismaClient, assets: ModelAsset[]) {
  const records = await prisma.product3DModel.findMany({
    where: { id: { in: assets.map((asset) => asset.id) } },
    select: { id: true, modelUrl: true },
  });
  const urlById = new Map(
    records.map((record) => [record.id, record.modelUrl]),
  );
  if (
    records.length !== assets.length ||
    assets.some((asset) => urlById.get(asset.id) !== asset.publicUrl)
  ) {
    throw new Error(
      'Post-write verification failed: one or more product model URLs were not updated.',
    );
  }
}

function reportValidation(
  records: ProductModelRecord[],
  validation: ModelValidationResult,
  unreferencedFiles: string[],
  bucket: string,
) {
  const totalBytes = validation.assets.reduce(
    (sum, asset) => sum + asset.byteLength,
    0,
  );
  const overMobileRecommendation = validation.assets.filter(
    (asset) => asset.byteLength > MOBILE_AR_RECOMMENDED_SIZE_BYTES,
  );

  console.log(
    `Validated ${records.length} product 3D record(s): ${validation.assets.length} local GLB(s) (${formatBytes(totalBytes)}) will move to the public ${bucket} bucket.`,
  );
  if (validation.alreadyHosted.length) {
    console.log(
      `${validation.alreadyHosted.length} record(s) already use this bucket and will be left unchanged.`,
    );
  }
  if (validation.externalModels.length) {
    console.log(
      `Warning: ${validation.externalModels.length} record(s) use another URL and will be left unchanged: ${validation.externalModels.map((model) => `product ${model.productId}`).join(', ')}.`,
    );
  }
  if (overMobileRecommendation.length) {
    console.log(
      `AR note: ${overMobileRecommendation.length} source GLB(s) exceed ${formatBytes(MOBILE_AR_RECOMMENDED_SIZE_BYTES)} and should be optimized separately for mobile AR.`,
    );
  }
  if (unreferencedFiles.length) {
    console.log(
      `Note: ${unreferencedFiles.length} local GLB(s) are not referenced by the database and will not be uploaded.`,
    );
  }
}

async function main() {
  const argumentsSet = new Set(process.argv.slice(2));
  const isApply = argumentsSet.has(APPLY_FLAG);
  if (argumentsSet.has('--help')) {
    console.log(
      'Usage: npm run models:migrate-to-supabase [-- --dry-run | --apply]',
    );
    return;
  }
  if (argumentsSet.has(DRY_RUN_FLAG) && isApply) {
    throw new Error('Use either --dry-run or --apply, not both.');
  }
  for (const argument of argumentsSet) {
    if (![APPLY_FLAG, DRY_RUN_FLAG].includes(argument)) {
      throw new Error(`Unknown argument: ${argument}`);
    }
  }

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is required.');

  const baseUrl = getSupabaseBaseUrl();
  const bucket = getModelBucket();
  const prisma = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: withVerifiedPostgresTls(connectionString),
    }),
  });

  try {
    await prisma.$connect();
    const records = await getProductModels(prisma);
    const validation = await validateModelAssets(records, baseUrl, bucket);
    const unreferencedFiles = await getUnreferencedLocalModels(
      validation.assets,
    );
    reportValidation(records, validation, unreferencedFiles, bucket);

    if (!validation.assets.length) {
      console.log('No local database-referenced GLBs require migration.');
      return;
    }
    if (!isApply) {
      console.log(
        'Dry run complete. No Supabase Storage objects or database records were changed. Run again with --apply to proceed.',
      );
      return;
    }

    const backupPath = await writeBackup(records, validation.assets, bucket);
    console.log(`Backup written to ${backupPath}`);

    const storage = getStorageConfig();
    await ensureModelBucket(storage, bucket);
    await uploadModels(storage, bucket, validation.assets);
    await verifyPublicModels(validation.assets);
    console.log(
      `Uploaded and verified ${validation.assets.length} GLB(s) in the public ${bucket} bucket.`,
    );

    await updateModelUrls(prisma, validation.assets);
    await verifyDatabaseUrls(prisma, validation.assets);
    console.log(
      `Success: ${validation.assets.length} product model URL(s) now use Supabase Storage.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
