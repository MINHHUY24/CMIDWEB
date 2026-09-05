import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class ProductsService {
  constructor(private readonly prisma: PrismaService) {}

  findAll() {
    return this.prisma.product.findMany({
      include: {
        category: true,
        brand: true,
        images: true,
        models3D: true,
      },
      orderBy: {
        createdAt: 'desc',
      },
    });
  }
}
