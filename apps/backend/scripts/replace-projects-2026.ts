/**
 * Replaces the four legacy project records with eight curated 2026 project case studies.
 *
 * Safe by default: this command validates local assets and the exact legacy collection.
 *   npm run projects:replace-2026
 *   npm run projects:replace-2026 -- --apply
 */
import 'dotenv/config';

import { constants } from 'node:fs';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { withVerifiedPostgresTls } from '../src/config/postgres-ssl';
import {
  Prisma,
  PrismaClient,
  ProjectStatus,
} from '../src/generated/prisma/client';
import {
  curatedProjects2026,
  legacyProjectSlugs,
  type CuratedProject,
} from '../src/projects/content/projects-2026';

const PROJECT_BUCKET = 'project-images';
const APPLY_FLAG = '--apply';
const DRY_RUN_FLAG = '--dry-run';
const MAX_IMAGE_SIZE_BYTES = 5_242_880;
const BACKEND_ROOT = path.resolve(__dirname, '..');
const ASSET_DIRECTORY = path.join(BACKEND_ROOT, 'assets', 'projects', '2026');
const BACKUP_DIRECTORY = path.join(BACKEND_ROOT, 'data', 'project-backups');

interface ProjectImageAsset {
  project: CuratedProject;
  objectPath: string;
  publicUrl: string;
  bytes: Buffer;
}

interface StorageConfig {
  baseUrl: string;
  secretKey: string;
}

interface StorageBucket {
  id: string;
  name: string;
  public: boolean;
}

function formatTimestamp(date = new Date()) {
  return date
    .toISOString()
    .replace(/[:.]/g, '-')
    .replace('T', '_')
    .replace('Z', '');
}

function sameStringSet(actual: readonly string[], expected: readonly string[]) {
  return (
    actual.length === expected.length &&
    actual.every((value) => expected.includes(value))
  );
}

function assertManifest() {
  if (curatedProjects2026.length !== 8) {
    throw new Error(
      `Expected exactly 8 curated projects, received ${curatedProjects2026.length}.`,
    );
  }

  const slugs = curatedProjects2026.map((project) => project.slug);
  const imageFiles = curatedProjects2026.map((project) => project.imageFile);
  const sortOrders = curatedProjects2026.map((project) => project.sortOrder);

  if (new Set(slugs).size !== slugs.length)
    throw new Error('The curated project list contains duplicate slugs.');
  if (new Set(imageFiles).size !== imageFiles.length)
    throw new Error(
      'The curated project list contains duplicate image filenames.',
    );
  if (new Set(sortOrders).size !== sortOrders.length)
    throw new Error('The curated project list contains duplicate sort orders.');

  for (const project of curatedProjects2026) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(project.slug))
      throw new Error(`Invalid slug: ${project.slug}`);
    if (
      !project.title ||
      !project.location ||
      !project.description ||
      project.content.length < 3_500
    ) {
      throw new Error(
        `Project ${project.slug} is missing substantial editorial content.`,
      );
    }
    if (project.description.length < 120 || project.description.length > 180) {
      throw new Error(
        `Project ${project.slug} has an invalid SEO description length.`,
      );
    }
    if (!project.imageFile.endsWith('.webp'))
      throw new Error(`Project ${project.slug} must use a WebP cover image.`);
    if (
      !Number.isInteger(project.sortOrder) ||
      project.sortOrder < 1 ||
      project.sortOrder > curatedProjects2026.length
    ) {
      throw new Error(`Project ${project.slug} has an invalid sort order.`);
    }
  }
}

async function validateImageAssets(
  baseUrl: string,
): Promise<ProjectImageAsset[]> {
  return Promise.all(
    curatedProjects2026.map(async (project) => {
      const filePath = path.join(ASSET_DIRECTORY, project.imageFile);
      await access(filePath, constants.R_OK);
      const bytes = await readFile(filePath);

      if (bytes.byteLength > MAX_IMAGE_SIZE_BYTES) {
        throw new Error(
          `${project.imageFile} exceeds the ${MAX_IMAGE_SIZE_BYTES} byte Storage limit.`,
        );
      }
      if (
        bytes.subarray(0, 4).toString('ascii') !== 'RIFF' ||
        bytes.subarray(8, 12).toString('ascii') !== 'WEBP'
      ) {
        throw new Error(`${project.imageFile} is not a valid WebP image.`);
      }

      const objectPath = `projects/2026/${project.slug}/cover.webp`;
      return {
        project,
        objectPath,
        publicUrl: `${baseUrl}/storage/v1/object/public/${PROJECT_BUCKET}/${objectPath}`,
        bytes,
      };
    }),
  );
}

function getSupabaseBaseUrl() {
  const configuredUrl = process.env.SUPABASE_URL?.trim();
  if (configuredUrl) return configuredUrl.replace(/\/$/, '');

  const connectionString = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
  if (!connectionString)
    throw new Error(
      'DIRECT_URL or DATABASE_URL is required to infer the Supabase project URL.',
    );

  const databaseUser = decodeURIComponent(new URL(connectionString).username);
  const projectReference = databaseUser.match(/^postgres\.([a-z0-9]+)$/i)?.[1];
  if (!projectReference)
    throw new Error(
      'Unable to infer the Supabase project reference from the database connection.',
    );

  return `https://${projectReference}.supabase.co`;
}

function getStorageConfig(): StorageConfig {
  const secretKey = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!secretKey)
    throw new Error(
      'SUPABASE_SECRET_KEY is required when applying the replacement.',
    );

  return { baseUrl: getSupabaseBaseUrl(), secretKey };
}

function storageHeaders(storage: StorageConfig) {
  return {
    apikey: storage.secretKey,
    Authorization: `Bearer ${storage.secretKey}`,
  };
}

async function assertStorageResponse(response: Response, action: string) {
  if (response.ok) return;
  const detail = (await response.text()).slice(0, 500);
  throw new Error(
    `${action} failed (${response.status} ${response.statusText}): ${detail}`,
  );
}

async function ensureProjectBucket(storage: StorageConfig) {
  const listResponse = await fetch(`${storage.baseUrl}/storage/v1/bucket`, {
    headers: storageHeaders(storage),
  });
  await assertStorageResponse(listResponse, 'Listing Supabase Storage buckets');
  const buckets = (await listResponse.json()) as StorageBucket[];
  const existingBucket = buckets.find(
    (bucket) => bucket.id === PROJECT_BUCKET || bucket.name === PROJECT_BUCKET,
  );

  if (existingBucket) {
    if (!existingBucket.public) {
      throw new Error(
        `The existing ${PROJECT_BUCKET} bucket is private. Refusing to publish public project image URLs into it.`,
      );
    }
    return;
  }

  const createResponse = await fetch(`${storage.baseUrl}/storage/v1/bucket`, {
    method: 'POST',
    headers: { ...storageHeaders(storage), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: PROJECT_BUCKET,
      name: PROJECT_BUCKET,
      public: true,
      file_size_limit: MAX_IMAGE_SIZE_BYTES,
      allowed_mime_types: ['image/webp'],
    }),
  });
  await assertStorageResponse(
    createResponse,
    `Creating the ${PROJECT_BUCKET} bucket`,
  );
}

async function uploadImages(
  storage: StorageConfig,
  assets: ProjectImageAsset[],
) {
  for (const asset of assets) {
    const response = await fetch(
      `${storage.baseUrl}/storage/v1/object/${PROJECT_BUCKET}/${asset.objectPath}`,
      {
        method: 'POST',
        headers: {
          ...storageHeaders(storage),
          'Content-Type': 'image/webp',
          'Cache-Control': 'public, max-age=31536000, immutable',
          'x-upsert': 'true',
        },
        body: asset.bytes,
      },
    );
    await assertStorageResponse(
      response,
      `Uploading ${asset.project.imageFile}`,
    );
  }
}

async function getExactLegacyProjects(prisma: PrismaClient) {
  const projects = await prisma.project.findMany({ orderBy: { slug: 'asc' } });
  const actualSlugs = projects.map((project) => project.slug).sort();
  const expectedSlugs = [...legacyProjectSlugs].sort();

  if (!sameStringSet(actualSlugs, expectedSlugs)) {
    throw new Error(
      `Safety stop: expected only the ${expectedSlugs.length} legacy projects, but found ${projects.length} different record(s). No data was changed.`,
    );
  }

  return projects;
}

function makeCreateInputs(
  assets: ProjectImageAsset[],
): Prisma.ProjectCreateManyInput[] {
  return assets.map(({ project, publicUrl }) => ({
    slug: project.slug,
    title: project.title,
    titleEn: null,
    location: project.location,
    locationEn: null,
    imageUrl: publicUrl,
    description: project.description,
    descriptionEn: null,
    content: project.content,
    contentEn: null,
    status: ProjectStatus.PUBLISHED,
    isFeatured: project.isFeatured,
    sortOrder: project.sortOrder,
  }));
}

async function writeBackup(legacyProjects: unknown[]) {
  await mkdir(BACKUP_DIRECTORY, { recursive: true });
  const backupPath = path.join(
    BACKUP_DIRECTORY,
    `projects-before-replace-${formatTimestamp()}.json`,
  );
  const backup = {
    createdAt: new Date().toISOString(),
    purpose:
      'Backup created before replacing the legacy project collection with 8 curated 2026 case studies.',
    legacySlugs: legacyProjectSlugs,
    projects: legacyProjects,
  };
  await writeFile(backupPath, `${JSON.stringify(backup, null, 2)}\n`, {
    encoding: 'utf8',
    flag: 'wx',
  });
  return backupPath;
}

async function replaceProjects(
  prisma: PrismaClient,
  legacyProjects: Awaited<ReturnType<typeof getExactLegacyProjects>>,
  createInputs: Prisma.ProjectCreateManyInput[],
) {
  const expectedLegacySlugs = [...legacyProjectSlugs].sort();
  const expectedCuratedSlugs = curatedProjects2026
    .map((project) => project.slug)
    .sort();

  await prisma.$transaction(
    async (transaction) => {
      const currentProjects = await transaction.project.findMany({
        select: { id: true, slug: true },
        orderBy: { slug: 'asc' },
      });
      if (
        !sameStringSet(
          currentProjects.map((project) => project.slug),
          expectedLegacySlugs,
        )
      ) {
        throw new Error(
          'Safety stop: the project collection changed after validation. The transaction was rolled back.',
        );
      }

      const deleted = await transaction.project.deleteMany({
        where: { id: { in: legacyProjects.map((project) => project.id) } },
      });
      if (deleted.count !== legacyProjectSlugs.length) {
        throw new Error(
          `Expected to delete ${legacyProjectSlugs.length} legacy projects, deleted ${deleted.count}.`,
        );
      }

      const created = await transaction.project.createMany({
        data: createInputs,
      });
      if (created.count !== curatedProjects2026.length) {
        throw new Error(
          `Expected to create ${curatedProjects2026.length} curated projects, created ${created.count}.`,
        );
      }

      await transaction.auditLog.create({
        data: {
          actorEmail: 'content-migration@cmid.local',
          action: 'content.project.replace_collection',
          module: 'projects',
          entityType: 'project-collection',
          beforeData: {
            count: legacyProjectSlugs.length,
            slugs: expectedLegacySlugs,
          },
          afterData: {
            count: curatedProjects2026.length,
            slugs: expectedCuratedSlugs,
          },
        },
      });
    },
    { timeout: 30_000 },
  );
}

async function verifyPublishedCollection(
  prisma: PrismaClient,
  assets: ProjectImageAsset[],
) {
  const projects = await prisma.project.findMany({
    select: { slug: true, status: true, imageUrl: true },
    orderBy: { sortOrder: 'asc' },
  });
  const expectedSlugs = curatedProjects2026
    .map((project) => project.slug)
    .sort();
  const expectedImageUrls = new Map(
    assets.map((asset) => [asset.project.slug, asset.publicUrl]),
  );

  if (
    !sameStringSet(
      projects.map((project) => project.slug).sort(),
      expectedSlugs,
    )
  ) {
    throw new Error(
      'Post-write verification failed: the project collection does not match the 8 curated slugs.',
    );
  }
  for (const project of projects) {
    if (
      project.status !== ProjectStatus.PUBLISHED ||
      project.imageUrl !== expectedImageUrls.get(project.slug)
    ) {
      throw new Error(`Post-write verification failed for ${project.slug}.`);
    }
  }
}

async function main() {
  const argumentsSet = new Set(process.argv.slice(2));
  const isApply = argumentsSet.has(APPLY_FLAG);
  if (argumentsSet.has('--help')) {
    console.log(
      'Usage: npm run projects:replace-2026 [-- --dry-run | --apply]',
    );
    return;
  }
  if (argumentsSet.has(DRY_RUN_FLAG) && isApply) {
    throw new Error('Use either --dry-run or --apply, not both.');
  }
  for (const argument of argumentsSet) {
    if (![APPLY_FLAG, DRY_RUN_FLAG].includes(argument))
      throw new Error(`Unknown argument: ${argument}`);
  }

  assertManifest();
  const baseUrl = getSupabaseBaseUrl();
  const assets = await validateImageAssets(baseUrl);
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is required.');
  const prisma = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: withVerifiedPostgresTls(connectionString),
    }),
  });

  try {
    await prisma.$connect();
    const legacyProjects = await getExactLegacyProjects(prisma);
    console.log(
      `Validated ${curatedProjects2026.length} curated projects, ${assets.length} WebP images, and ${legacyProjects.length} exact legacy records.`,
    );

    if (!isApply) {
      console.log(
        'Dry run complete. No Supabase Storage or database records were changed. Run again with --apply to proceed.',
      );
      return;
    }

    const backupPath = await writeBackup(legacyProjects);
    console.log(`Backup written to ${backupPath}`);

    const storage = getStorageConfig();
    await ensureProjectBucket(storage);
    await uploadImages(storage, assets);
    console.log(
      `Uploaded ${assets.length} cover images to the public ${PROJECT_BUCKET} bucket.`,
    );

    await replaceProjects(prisma, legacyProjects, makeCreateInputs(assets));
    await verifyPublishedCollection(prisma, assets);
    console.log(
      `Success: replaced ${legacyProjects.length} legacy projects with ${curatedProjects2026.length} published projects.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
