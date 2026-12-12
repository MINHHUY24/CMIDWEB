import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ProductStatus, SaleType } from '../../generated/prisma/client';
import { SaveProductDto } from './save-product.dto';

describe('store stock validation', () => {
  function input(quantity: number) {
    return plainToInstance(SaveProductDto, {
      sku: 'TEST',
      name: 'Sản phẩm',
      slug: 'san-pham',
      saleType: SaleType.DIRECT_ORDER,
      status: ProductStatus.ACTIVE,
      images: [],
      models3D: [],
      stockByStore: [{ storeId: 'store-1', quantity }],
    });
  }

  it('accepts integer quantities, including existing stores with zero stock', async () => {
    expect(await validate(input(1))).toHaveLength(0);
    expect(await validate(input(0))).toHaveLength(0);
  });

  it('accepts two decimal places and rejects finer or negative stock', async () => {
    expect(await validate(input(5.22))).toHaveLength(0);
    expect(await validate(input(5.222))).not.toHaveLength(0);
    expect(await validate(input(-1))).not.toHaveLength(0);
  });
});
