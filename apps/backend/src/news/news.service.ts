import { Injectable, NotFoundException } from '@nestjs/common';
import { NewsStatus, Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SaveNewsArticleDto } from './dto/save-news-article.dto';

@Injectable()
export class NewsService {
  constructor(private readonly prisma: PrismaService) {}

  findPublished() {
    return this.prisma.newsArticle.findMany({
      where: { status: NewsStatus.PUBLISHED },
      orderBy: newsOrdering,
    });
  }

  findAllForAdmin() {
    return this.prisma.newsArticle.findMany({ orderBy: newsOrdering });
  }

  async findPublishedBySlug(slug: string) {
    const article = await this.prisma.newsArticle.findFirst({
      where: { slug, status: NewsStatus.PUBLISHED },
    });

    if (!article) throw new NotFoundException('Không tìm thấy bài viết.');
    return article;
  }

  async save(input: SaveNewsArticleDto) {
    const data: Prisma.NewsArticleUncheckedCreateInput = {
      slug: input.slug.trim(),
      title: input.title.trim(),
      titleEn: cleanText(input.titleEn),
      summary: input.summary.trim(),
      summaryEn: cleanText(input.summaryEn),
      body: cleanArray(input.body),
      bodyEn: cleanOptionalArray(input.bodyEn),
      highlights: cleanArray(input.highlights),
      highlightsEn: cleanOptionalArray(input.highlightsEn),
      tags: cleanArray(input.tags),
      tagsEn: cleanOptionalArray(input.tagsEn),
      category: input.category.trim(),
      imageUrl: input.imageUrl.trim(),
      readingMinutes: input.readingMinutes,
      isFeatured: input.isFeatured,
      status: input.status,
      publishedAt: new Date(input.publishedAt),
      sortOrder: input.sortOrder ?? 0,
    };

    if (input.id) {
      const existing = await this.prisma.newsArticle.findUnique({
        where: { id: input.id },
        select: { id: true },
      });

      if (existing) {
        return this.prisma.newsArticle.update({
          where: { id: existing.id },
          data,
        });
      }
    }

    return this.prisma.newsArticle.create({ data });
  }

  async remove(id: string) {
    const existing = await this.prisma.newsArticle.findUnique({
      where: { id },
      select: { id: true },
    });

    if (!existing) throw new NotFoundException('Không tìm thấy bài viết.');
    await this.prisma.newsArticle.delete({ where: { id: existing.id } });
  }
}

const newsOrdering = [
  { isFeatured: 'desc' as const },
  { sortOrder: 'asc' as const },
  { publishedAt: 'desc' as const },
];

function cleanText(value: string | null | undefined) {
  const normalized = value?.trim();
  return normalized || null;
}

function cleanArray(values: string[]) {
  return values.map((value) => value.trim()).filter(Boolean);
}

function cleanOptionalArray(values: string[] | null | undefined) {
  if (!values) return Prisma.JsonNull;
  const cleaned = cleanArray(values);
  return cleaned.length > 0 ? cleaned : Prisma.JsonNull;
}
