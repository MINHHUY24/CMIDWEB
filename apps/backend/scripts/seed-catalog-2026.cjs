/*
 * Adds the 50-product CMID catalog requested for the ten active categories.
 * Each record has four generated catalog views saved under frontend/public.
 * Run from backend: node scripts/seed-catalog-2026.cjs
 */
require('dotenv').config();
const { Client } = require('pg');
require('tsx/cjs');
const { withVerifiedPostgresTls } = require('../src/config/postgres-ssl.ts');

const root = '/images/products/generated/catalog-2026';

const catalog = [
  {
    category: 'xi-mang-be-tong', brand: 'insee', supplier: 'SUP-CMID-CONSTRUCTION', unit: 'bao', material: 'Xi măng Portland và phụ gia khoáng',
    products: [
      ['Xi măng Portland CMID Standard 50 kg', 'CMID-CEM-STD-50', 'xi-mang-be-tong-1', 112000, '50 kg', 'Xám xi măng / xanh xám'],
      ['Xi măng Portland CMID ProBuild 50 kg', 'CMID-CEM-PRO-50', 'xi-mang-be-tong-2', 128000, '50 kg', 'Xám ấm / terracotta'],
      ['Gạch bê tông nhẹ CMID Block 100', 'CMID-BLOCK-100', 'xi-mang-be-tong-3', 38000, '390 × 190 × 100 mm', 'Xám bê tông'],
      ['Vữa sửa chữa bê tông CMID Repair Fine', 'CMID-REPAIR-FINE', 'xi-mang-be-tong-4', 165000, '25 kg', 'Xám nhạt / xanh rêu'],
      ['Vữa xây tô đa dụng CMID Mortar 40', 'CMID-MORTAR-40', 'xi-mang-be-tong-5', 92000, '40 kg', 'Xám than / cam đất'],
    ],
  },
  {
    category: 'gach-op-lat', brand: 'cmid-living', supplier: 'SUP-CMID-SURFACES', unit: 'm²', material: 'Porcelain / ceramic nung kết',
    products: [
      ['Gạch porcelain Travertine Ivory 60×120', 'CMID-TILE-TRV-60120', 'gach-op-lat-1', 535000, '600 × 1200 mm', 'Ivory travertine'],
      ['Gạch terrazzo mềm Fog 60×60', 'CMID-TILE-TER-6060', 'gach-op-lat-2', 390000, '600 × 600 mm', 'Xám ấm terrazzo'],
      ['Gạch porcelain Slate Charcoal 60×120', 'CMID-TILE-SLT-60120', 'gach-op-lat-3', 560000, '600 × 1200 mm', 'Slate charcoal'],
      ['Gạch lục giác Sage Matte 20×23', 'CMID-TILE-SAGE-2023', 'gach-op-lat-4', 480000, '200 × 230 mm', 'Xanh sage mờ'],
      ['Gạch vân gỗ Oak Light 20×120', 'CMID-TILE-OAK-20120', 'gach-op-lat-5', 495000, '200 × 1200 mm', 'Gỗ sồi sáng'],
    ],
  },
  {
    category: 'son-chong-tham', brand: 'dulux', supplier: 'SUP-CMID-COATINGS', unit: 'thùng', material: 'Sơn gốc nước / polymer bảo vệ',
    products: [
      ['Sơn nội thất CMID Silk Warm White 18 L', 'CMID-PAINT-SILK-18', 'son-chong-tham-1', 1450000, '18 L', 'Trắng ấm'],
      ['Sơn ngoại thất CMID Weather Guard 18 L', 'CMID-PAINT-WEATHER-18', 'son-chong-tham-2', 1890000, '18 L', 'Xám lạnh'],
      ['Chống thấm CMID FlexShield 20 kg', 'CMID-WATER-FLEX-20', 'son-chong-tham-3', 1280000, '20 kg', 'Charcoal / amber'],
      ['Chống thấm mái CMID RoofSeal 18 kg', 'CMID-WATER-ROOF-18', 'son-chong-tham-4', 1190000, '18 kg', 'Xám nhạt / đỏ gạch'],
      ['Lớp phủ bảo vệ CMID ClearCoat 5 L', 'CMID-COAT-CLEAR-5', 'son-chong-tham-5', 680000, '5 L', 'Trắng ngà'],
    ],
  },
  {
    category: 'thiet-bi-ve-sinh', brand: 'toto', supplier: 'SUP-CMID-BATH', unit: 'cái', material: 'Sứ vệ sinh / kim loại hoàn thiện',
    products: [
      ['Bồn cầu treo tường CMID Rimless', 'CMID-BATH-WC-WALL', 'thiet-bi-ve-sinh-1', 8750000, '520 × 360 × 340 mm', 'Trắng bóng'],
      ['Lavabo đặt bàn CMID Round Ivory', 'CMID-BATH-BASIN-IV', 'thiet-bi-ve-sinh-2', 3180000, 'Ø 420 × 135 mm', 'Ivory mờ'],
      ['Vòi lavabo CMID Cylindrical Brushed', 'CMID-BATH-FAUCET-BR', 'thiet-bi-ve-sinh-3', 2850000, 'Cao 285 mm', 'Inox xước'],
      ['Sen cây nhiệt độ CMID Rain Brushed', 'CMID-BATH-SHOWER-BR', 'thiet-bi-ve-sinh-4', 6950000, 'Cao 1100 mm', 'Nickel xước'],
      ['Bidet treo tường CMID Compact', 'CMID-BATH-BIDET', 'thiet-bi-ve-sinh-5', 4200000, '520 × 360 × 320 mm', 'Trắng bóng'],
    ],
  },
  {
    category: 'da-tu-nhien', brand: 'cmid-living', supplier: 'SUP-CMID-STONE', unit: 'm²', material: 'Đá tự nhiên tuyển chọn',
    products: [
      ['Đá marble Calacatta Cloud', 'CMID-STONE-CALACATTA', 'da-tu-nhien-1', 2850000, 'Slab 1800 × 3000 × 20 mm', 'Trắng vân xám'],
      ['Đá travertine Walnut Honed', 'CMID-STONE-TRAV-WAL', 'da-tu-nhien-2', 1950000, 'Slab 1800 × 3000 × 20 mm', 'Be nâu hạt dẻ'],
      ['Đá granite Black Mist', 'CMID-STONE-GRAN-BLK', 'da-tu-nhien-3', 1680000, 'Slab 1800 × 3000 × 20 mm', 'Đen hạt mịn'],
      ['Đá quartzite Sage Vein', 'CMID-STONE-QUARTZ-SG', 'da-tu-nhien-4', 3250000, 'Slab 1800 × 3000 × 20 mm', 'Xanh sage vân sáng'],
      ['Đá limestone Cream Fine', 'CMID-STONE-LIME-CR', 'da-tu-nhien-5', 1420000, 'Slab 1800 × 3000 × 18 mm', 'Kem tự nhiên'],
    ],
  },
  {
    category: 'cua-phu-kien', brand: 'cmid-living', supplier: 'SUP-CMID-DOORS', unit: 'bộ', material: 'Gỗ kỹ thuật / nhôm / thép không gỉ',
    products: [
      ['Cửa gỗ veneer Oak Line', 'CMID-DOOR-OAK-LINE', 'cua-phu-kien-1', 9800000, '900 × 2200 × 45 mm', 'Sồi tự nhiên'],
      ['Cửa nhôm kính Frost Black', 'CMID-DOOR-FROST-BLK', 'cua-phu-kien-2', 12500000, '900 × 2200 mm', 'Đen mờ / kính mờ'],
      ['Cửa phẳng Minimal Warm White', 'CMID-DOOR-FLUSH-WW', 'cua-phu-kien-3', 7200000, '900 × 2200 × 45 mm', 'Trắng ấm'],
      ['Cửa ngoại thất Composite Charcoal', 'CMID-DOOR-COMP-CH', 'cua-phu-kien-4', 14800000, '1000 × 2400 × 50 mm', 'Charcoal'],
      ['Khóa cửa thông minh CMID Lock S1', 'CMID-LOCK-S1', 'cua-phu-kien-5', 4650000, '310 × 72 mm', 'Đen mờ'],
    ],
  },
  {
    category: 'tran-vach', brand: 'cmid-living', supplier: 'SUP-CMID-PANELS', unit: 'm²', material: 'Thạch cao / sợi khoáng / gỗ tiêu âm',
    products: [
      ['Tấm trần tiêu âm CMID Micro White', 'CMID-CEIL-MICRO', 'tran-vach-1', 365000, '600 × 600 × 15 mm', 'Trắng ấm'],
      ['Tấm thạch cao CMID Board Edge', 'CMID-WALL-GYPSUM', 'tran-vach-2', 185000, '1200 × 2400 × 12.5 mm', 'Trắng xám'],
      ['Vách nan gỗ tiêu âm CMID Oak Felt', 'CMID-WALL-SLAT-OAK', 'tran-vach-3', 920000, '600 × 2400 × 21 mm', 'Sồi sáng / nỉ đen'],
      ['Tấm trần sợi khoáng CMID Soft Speckle', 'CMID-CEIL-MINERAL', 'tran-vach-4', 290000, '600 × 600 × 15 mm', 'Trắng hạt mịn'],
      ['Tấm ốp tường Flute Ivory', 'CMID-WALL-FLUTE-IV', 'tran-vach-5', 560000, '600 × 2400 × 18 mm', 'Ivory mờ'],
    ],
  },
  {
    category: 'noi-that-phong-khach', brand: 'cmid-living', supplier: 'SUP-CMID-LIVING', unit: 'cái', material: 'Gỗ tự nhiên / veneer / vải boucle',
    products: [
      ['Sofa ba chỗ CMID Arc Boucle', 'CMID-LIV-SOFA-ARC', 'noi-that-phong-khach-1', 28900000, '235 × 96 × 76 cm', 'Oatmeal / sồi'],
      ['Bàn trà CMID Walnut Flute Oval', 'CMID-LIV-TABLE-WAL', 'noi-that-phong-khach-2', 10900000, '110 × 65 × 38 cm', 'Walnut'],
      ['Kệ TV CMID Oak Line 180', 'CMID-LIV-TV-OAK', 'noi-that-phong-khach-3', 16500000, '180 × 42 × 52 cm', 'Sồi sáng / đen'],
      ['Ghế lounge CMID Oak Boucle', 'CMID-LIV-CHAIR-OAK', 'noi-that-phong-khach-4', 8950000, '76 × 80 × 75 cm', 'Ivory / sồi'],
      ['Kệ sách CMID Open Oak 80', 'CMID-LIV-SHELF-OAK', 'noi-that-phong-khach-5', 7800000, '80 × 32 × 190 cm', 'Sồi / trắng ấm'],
    ],
  },
  {
    category: 'noi-that-phong-an', brand: 'cmid-living', supplier: 'SUP-CMID-DINING', unit: 'cái', material: 'Gỗ tự nhiên / đá tự nhiên / thép sơn',
    products: [
      ['Bàn ăn CMID Travertine Round 120', 'CMID-DIN-TABLE-TRV', 'noi-that-phong-an-1', 19800000, 'Ø 120 × 75 cm', 'Travertine ivory'],
      ['Ghế ăn CMID Ash Curve', 'CMID-DIN-CHAIR-ASH', 'noi-that-phong-an-2', 4300000, '48 × 54 × 80 cm', 'Tần bì / oatmeal'],
      ['Tủ sideboard CMID Walnut Stone 160', 'CMID-DIN-SIDE-WAL', 'noi-that-phong-an-3', 21800000, '160 × 45 × 78 cm', 'Walnut / ivory'],
      ['Bàn ăn CMID Oak Taper 180', 'CMID-DIN-TABLE-OAK', 'noi-that-phong-an-4', 17200000, '180 × 90 × 75 cm', 'Sồi tự nhiên'],
      ['Ghế bar CMID Cognac Steel', 'CMID-DIN-STOOL-CG', 'noi-that-phong-an-5', 3950000, '48 × 52 × 98 cm', 'Cognac / đen'],
    ],
  },
  {
    category: 'noi-that-van-phong', brand: 'ergopro', supplier: 'SUP-CMID-OFFICE', unit: 'cái', material: 'Thép sơn / gỗ veneer / lưới kỹ thuật',
    products: [
      ['Bàn nâng hạ CMID FlexDesk Oak 140', 'CMID-OFF-DESK-FLEX', 'noi-that-van-phong-1', 13900000, '140 × 70 cm; cao 72–118 cm', 'Sồi / trắng'],
      ['Ghế công thái học CMID Mesh Air', 'CMID-OFF-CHAIR-MESH', 'noi-that-van-phong-2', 8450000, '68 × 68 × 118–128 cm', 'Trắng / xám nhạt'],
      ['Tủ hồ sơ CMID Low Oak 160', 'CMID-OFF-CREDENZA', 'noi-that-van-phong-3', 10900000, '160 × 45 × 74 cm', 'Xám nhạt / sồi'],
      ['Bàn làm việc CMID Compact Mono', 'CMID-OFF-DESK-MONO', 'noi-that-van-phong-4', 5400000, '120 × 60 × 75 cm', 'Trắng / charcoal'],
      ['Bàn họp CMID Oak Forum 240', 'CMID-OFF-MEET-OAK', 'noi-that-van-phong-5', 18900000, '240 × 110 × 75 cm', 'Sồi / đen'],
    ],
  },
];

function images(slug, name) {
  return ['front', 'left', 'right', 'back'].map((view, sortOrder) => ({
    url: `${root}/${slug}/${view}.png`,
    alt: `${name} – ${['Mặt trước', 'Mặt trái', 'Mặt phải', 'Mặt sau'][sortOrder]}`,
    primary: sortOrder === 0, sortOrder, view,
  }));
}

function description(name, material, color) {
  return `${name} là sản phẩm thuộc bộ sưu tập CMID 2026, hoàn thiện ${material.toLowerCase()} với sắc độ ${color.toLowerCase()}. Sản phẩm được chọn cho công trình hiện đại, ưu tiên độ bền, tính thẩm mỹ và khả năng phối hợp linh hoạt.`;
}

(async () => {
  const client = new Client({ connectionString: withVerifiedPostgresTls(process.env.DATABASE_URL), connectionTimeoutMillis: 10000, query_timeout: 20000 });
  await client.connect();
  try {
    const expected = catalog.flatMap((group) => group.products.map((item) => item[1]));
    const duplicate = await client.query('SELECT sku FROM products WHERE sku = ANY($1::text[])', [expected]);
    if (duplicate.rowCount) throw new Error(`The catalog is already partly seeded: ${duplicate.rows.map((row) => row.sku).join(', ')}`);
    const categories = await client.query('SELECT id, slug FROM categories WHERE slug = ANY($1::text[])', [catalog.map((group) => group.category)]);
    const brands = await client.query('SELECT id, slug FROM brands WHERE slug = ANY($1::text[])', [[...new Set(catalog.map((group) => group.brand))]]);
    const categoryIds = new Map(categories.rows.map((row) => [row.slug, row.id]));
    const brandIds = new Map(brands.rows.map((row) => [row.slug, row.id]));
    if (categoryIds.size !== 10 || brandIds.size !== 5) throw new Error('Missing category or brand references. No records were added.');

    await client.query('BEGIN');
    const inserted = [];
    for (const group of catalog) {
      for (const [name, sku, slug, price, dimensions, color] of group.products) {
        const now = new Date();
        const desc = description(name, group.material, color);
        const result = await client.query(
          `INSERT INTO products (sku,name,"nameEn",slug,description,"descriptionEn","descriptionHighlights","technicalSpecifications","usageGuide","usageGuidePoints","salesPolicy","salesPolicyPoints",price,unit,stock,"isFeatured","materialIds","supplierId","saleType",status,"categoryId","brandId","createdAt","updatedAt")
           VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9,$10::jsonb,$11,$12::jsonb,$13,$14,$15,$16,$17::jsonb,$18,'DIRECT_ORDER'::"SaleType",'ACTIVE'::"ProductStatus",$19,$20,$21,$21) RETURNING id, sku, name`,
          [sku, name, name, `cmid-${slug}`, desc, desc,
            JSON.stringify(['Thiết kế thuộc bộ sưu tập CMID 2026', `Hoàn thiện ${color.toLowerCase()}`, `Chất liệu ${group.material.toLowerCase()}`, 'Có bộ ảnh sản phẩm đủ bốn góc']),
            JSON.stringify([{ label: 'Kích thước / quy cách', value: dimensions }, { label: 'Vật liệu', value: group.material }, { label: 'Màu hoàn thiện', value: color }, { label: 'Bảo hành', value: '12 tháng' }]),
            'Lắp đặt và sử dụng theo đúng hướng dẫn kỹ thuật của từng hạng mục. Bảo quản sản phẩm ở nơi khô ráo, sạch và ổn định.',
            JSON.stringify(['Kiểm tra ngoại quan trước khi lắp đặt hoặc sử dụng', 'Dùng dụng cụ và vật tư phù hợp với từng hạng mục', 'Vệ sinh bằng vật liệu mềm, không dùng chất tẩy ăn mòn', 'Liên hệ CMID để được hỗ trợ kỹ thuật khi cần']),
            'CMID kiểm tra ngoại quan, đóng gói và bàn giao theo chính sách hiện hành. Sản phẩm được bảo hành cho lỗi kỹ thuật của nhà sản xuất.',
            JSON.stringify(['Bảo hành 12 tháng theo điều kiện áp dụng', 'Hỗ trợ đổi sản phẩm nếu lỗi kỹ thuật hoặc hư hỏng vận chuyển', 'Không bảo hành hư hỏng do lắp đặt, bảo quản hoặc sử dụng sai hướng dẫn', 'Vui lòng kiểm tra sản phẩm ngay khi nhận hàng']),
            String(price), group.unit, 8 + (inserted.length % 13), inserted.length % 10 === 0, JSON.stringify([group.category, group.material.toLowerCase().replaceAll(' ', '-')]), group.supplier, categoryIds.get(group.category), brandIds.get(group.brand), now],
        );
        const row = result.rows[0];
        for (const image of images(slug, name)) {
          await client.query('INSERT INTO product_images ("productId","imageUrl","altText","isPrimary","sortOrder",view,"createdAt") VALUES ($1,$2,$3,$4,$5,$6,$7)', [row.id, image.url, image.alt, image.primary, image.sortOrder, image.view, now]);
        }
        inserted.push(row);
      }
    }
    await client.query('COMMIT');
    console.log(JSON.stringify({ inserted: inserted.length, productIds: inserted.map((row) => row.id) }));
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally { await client.end(); }
})().catch((error) => { console.error(`SUPABASE_CATALOG_SEED_FAILED: ${error.message}`); process.exitCode = 1; });
