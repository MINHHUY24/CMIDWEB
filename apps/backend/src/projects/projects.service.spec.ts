import { NotFoundException } from '@nestjs/common';
import { ProjectStatus } from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import type { SaveProjectDto } from './dto/save-project.dto';
import { ProjectsService } from './projects.service';

type PrismaMock = {
  createdProjectInputs: unknown[];
  project: {
    findMany: jest.Mock;
    findFirst: jest.Mock;
    findUnique: jest.Mock;
    create: jest.Mock;
    update: jest.Mock;
    delete: jest.Mock;
  };
};

function createPrismaMock(): PrismaMock {
  const createdProjectInputs: unknown[] = [];

  return {
    createdProjectInputs,
    project: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn((input: unknown) => {
        createdProjectInputs.push(input);
        return input;
      }),
      update: jest.fn(),
      delete: jest.fn(),
    },
  };
}

function projectInput(overrides: Partial<SaveProjectDto> = {}): SaveProjectDto {
  return {
    slug: 'can-ho-thu-nghiem',
    title: 'Căn hộ thử nghiệm',
    location: 'TP. Hồ Chí Minh',
    imageUrl: 'data:image/png;base64,test',
    description: 'Mô tả ngắn',
    content: 'Nội dung chi tiết',
    status: ProjectStatus.PUBLISHED,
    isFeatured: true,
    ...overrides,
  };
}

describe('ProjectsService', () => {
  it('returns only published projects to the public website', async () => {
    const prisma = createPrismaMock();
    const service = new ProjectsService(prisma as unknown as PrismaService);

    await service.findPublished();

    expect(prisma.project.findMany).toHaveBeenCalledWith({
      where: { status: ProjectStatus.PUBLISHED },
      orderBy: [
        { isFeatured: 'desc' },
        { sortOrder: 'asc' },
        { updatedAt: 'desc' },
      ],
    });
  });

  it('stores the complete bilingual content used by the project detail page', async () => {
    const prisma = createPrismaMock();
    const service = new ProjectsService(prisma as unknown as PrismaService);

    await service.save(
      projectInput({
        contentEn: 'Detailed content',
        titleEn: 'Test apartment',
      }),
    );

    const createInput = prisma.createdProjectInputs[0] as
      | {
          data: {
            titleEn: string | null;
            content: string;
            contentEn: string | null;
          };
        }
      | undefined;
    expect(createInput?.data.titleEn).toBe('Test apartment');
    expect(createInput?.data.content).toBe('Nội dung chi tiết');
    expect(createInput?.data.contentEn).toBe('Detailed content');
  });

  it('does not expose a missing or unpublished project detail', async () => {
    const prisma = createPrismaMock();
    prisma.project.findFirst.mockResolvedValue(null);
    const service = new ProjectsService(prisma as unknown as PrismaService);

    await expect(
      service.findPublishedBySlug('ban-nhap'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.project.findFirst).toHaveBeenCalledWith({
      where: { slug: 'ban-nhap', status: ProjectStatus.PUBLISHED },
    });
  });
});
