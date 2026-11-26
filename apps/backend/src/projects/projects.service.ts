import { Injectable, NotFoundException } from '@nestjs/common';
import { ProjectStatus } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SaveProjectDto } from './dto/save-project.dto';

@Injectable()
export class ProjectsService {
  constructor(private readonly prisma: PrismaService) {}

  findPublished() {
    return this.prisma.project.findMany({
      where: { status: ProjectStatus.PUBLISHED },
      orderBy: projectOrdering,
    });
  }

  findAllForAdmin() {
    return this.prisma.project.findMany({ orderBy: projectOrdering });
  }

  async findPublishedBySlug(slug: string) {
    const project = await this.prisma.project.findFirst({
      where: { slug, status: ProjectStatus.PUBLISHED },
    });

    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
    return project;
  }

  async save(input: SaveProjectDto) {
    const data = {
      slug: input.slug.trim(),
      title: input.title.trim(),
      titleEn: cleanText(input.titleEn),
      location: input.location.trim(),
      locationEn: cleanText(input.locationEn),
      imageUrl: input.imageUrl.trim(),
      description: input.description.trim(),
      descriptionEn: cleanText(input.descriptionEn),
      content: input.content.trim(),
      contentEn: cleanText(input.contentEn),
      status: input.status,
      isFeatured: input.isFeatured ?? false,
      sortOrder: input.sortOrder ?? 0,
    };

    if (input.id) {
      const existing = await this.prisma.project.findUnique({
        where: { id: input.id },
        select: { id: true },
      });

      if (existing) {
        return this.prisma.project.update({ where: { id: existing.id }, data });
      }
    }

    return this.prisma.project.create({ data });
  }

  async remove(id: string) {
    const existing = await this.prisma.project.findUnique({
      where: { id },
      select: { id: true },
    });

    if (!existing) throw new NotFoundException('Không tìm thấy dự án.');
    await this.prisma.project.delete({ where: { id: existing.id } });
  }
}

const projectOrdering = [
  { isFeatured: 'desc' as const },
  { sortOrder: 'asc' as const },
  { updatedAt: 'desc' as const },
];

function cleanText(value: string | null | undefined) {
  const normalized = value?.trim();
  return normalized || null;
}
