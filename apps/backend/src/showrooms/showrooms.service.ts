import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SaveShowroomDto } from './dto/save-showroom.dto';

@Injectable()
export class ShowroomsService {
  constructor(private readonly prisma: PrismaService) {}

  findPublished() {
    return this.prisma.showroom.findMany({
      where: { status: 'ACTIVE' },
      orderBy: showroomOrdering,
    });
  }

  findAllForAdmin() {
    return this.prisma.showroom.findMany({ orderBy: showroomOrdering });
  }

  async save(input: SaveShowroomDto) {
    const data = {
      name: input.name.trim(),
      address: input.address.trim(),
      phone: cleanText(input.phone),
      email: cleanText(input.email),
      hours: cleanText(input.hours),
      mapUrl: cleanText(input.mapUrl),
      image: cleanText(input.image),
      status: input.status,
    };

    if (input.id) {
      const existing = await this.prisma.showroom.findUnique({
        where: { id: input.id },
        select: { id: true },
      });
      if (existing) {
        return this.prisma.showroom.update({
          where: { id: existing.id },
          data,
        });
      }
    }

    return this.prisma.showroom.create({ data });
  }

  async remove(id: string) {
    const existing = await this.prisma.showroom.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existing) throw new NotFoundException('Showroom không tồn tại.');

    await this.prisma.showroom.delete({ where: { id } });
  }
}

const showroomOrdering = [
  { sortOrder: 'asc' as const },
  { name: 'asc' as const },
];

function cleanText(value: string | undefined) {
  const normalized = value?.trim();
  return normalized || null;
}
