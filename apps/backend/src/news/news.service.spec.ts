import { NotFoundException } from '@nestjs/common';
import { NewsStatus } from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import type { SaveNewsArticleDto } from './dto/save-news-article.dto';
import { NewsService } from './news.service';

type PrismaMock = {
  createdNewsInputs: unknown[];
  newsArticle: {
    findMany: jest.Mock;
    findFirst: jest.Mock;
    findUnique: jest.Mock;
    create: jest.Mock;
    update: jest.Mock;
    delete: jest.Mock;
  };
};

function createPrismaMock(): PrismaMock {
  const createdNewsInputs: unknown[] = [];

  return {
    createdNewsInputs,
    newsArticle: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn((input: unknown) => {
        createdNewsInputs.push(input);
        return input;
      }),
      update: jest.fn(),
      delete: jest.fn(),
    },
  };
}

function articleInput(
  overrides: Partial<SaveNewsArticleDto> = {},
): SaveNewsArticleDto {
  return {
    slug: 'xu-huong-vat-lieu',
    title: 'Xu hướng vật liệu',
    summary: 'Tóm tắt bài viết',
    body: ['Nội dung'],
    highlights: ['Điểm nổi bật'],
    tags: ['Vật liệu'],
    category: 'material-trends',
    imageUrl: 'cmid-asset://news-interior',
    readingMinutes: 5,
    isFeatured: true,
    status: NewsStatus.PUBLISHED,
    publishedAt: '2025-05-08T00:00:00.000Z',
    ...overrides,
  };
}

describe('NewsService', () => {
  it('returns only published news to the public website', async () => {
    const prisma = createPrismaMock();
    const service = new NewsService(prisma as unknown as PrismaService);

    await service.findPublished();

    expect(prisma.newsArticle.findMany).toHaveBeenCalledWith({
      where: { status: NewsStatus.PUBLISHED },
      orderBy: [
        { isFeatured: 'desc' },
        { sortOrder: 'asc' },
        { publishedAt: 'desc' },
      ],
    });
  });

  it('stores bilingual arrays used by the article detail page', async () => {
    const prisma = createPrismaMock();
    const service = new NewsService(prisma as unknown as PrismaService);

    await service.save(
      articleInput({
        titleEn: 'Material trends',
        bodyEn: ['Article body'],
        tags: [' Vật liệu ', ''],
      }),
    );

    const createInput = prisma.createdNewsInputs[0] as
      | {
          data: {
            titleEn: string | null;
            bodyEn: string[];
            tags: string[];
          };
        }
      | undefined;
    expect(createInput?.data.titleEn).toBe('Material trends');
    expect(createInput?.data.bodyEn).toEqual(['Article body']);
    expect(createInput?.data.tags).toEqual(['Vật liệu']);
  });

  it('does not expose a missing or unpublished article detail', async () => {
    const prisma = createPrismaMock();
    prisma.newsArticle.findFirst.mockResolvedValue(null);
    const service = new NewsService(prisma as unknown as PrismaService);

    await expect(
      service.findPublishedBySlug('ban-nhap'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.newsArticle.findFirst).toHaveBeenCalledWith({
      where: { slug: 'ban-nhap', status: NewsStatus.PUBLISHED },
    });
  });
});
