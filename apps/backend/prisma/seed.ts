import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import { withVerifiedPostgresTls } from '../src/config/postgres-ssl';
import { defaultBusinessContact } from '../src/site-settings/business-contact.defaults';

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error('DATABASE_URL is required to seed the database.');
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({
    connectionString: withVerifiedPostgresTls(connectionString),
  }),
});

const categories = [
  { name: 'Xi măng & Bê tông', slug: 'xi-mang-be-tong' },
  { name: 'Gạch ốp lát', slug: 'gach-op-lat' },
  { name: 'Sơn & Chống thấm', slug: 'son-chong-tham' },
  { name: 'Thiết bị vệ sinh', slug: 'thiet-bi-ve-sinh' },
  { name: 'Đá tự nhiên', slug: 'da-tu-nhien' },
  { name: 'Cửa & Phụ kiện', slug: 'cua-phu-kien' },
  { name: 'Trần & Vách', slug: 'tran-vach' },
  { name: 'Nội thất phòng khách', slug: 'noi-that-phong-khach' },
  { name: 'Nội thất phòng ăn', slug: 'noi-that-phong-an' },
  { name: 'Nội thất văn phòng', slug: 'noi-that-van-phong' },
] as const;

const brands = [
  { name: 'INSEE', slug: 'insee' },
  { name: 'Dulux', slug: 'dulux' },
  { name: 'TOTO', slug: 'toto' },
  { name: 'CMID Living', slug: 'cmid-living' },
  { name: 'ErgoPro', slug: 'ergopro' },
] as const;

type ProductSeed = {
  sku: string;
  name: string;
  slug: string;
  price: number;
  unit: string;
  saleType: 'DIRECT_ORDER' | 'REQUEST_QUOTE';
  status: 'ACTIVE';
  categorySlug: string;
  brandSlug: string;
};

const products: ProductSeed[] = [
  {
    sku: 'INSEE-POWER-S-PCB40',
    name: 'Xi măng INSEE Power-S PCB 40',
    slug: 'xi-mang-insee-power-s-pcb-40',
    price: 105000,
    unit: 'bao',
    saleType: 'DIRECT_ORDER',
    status: 'ACTIVE',
    categorySlug: 'xi-mang-be-tong',
    brandSlug: 'insee',
  },
  {
    sku: 'GACH-60120-SG',
    name: 'Gạch porcelain 60x120 Stone Gray',
    slug: 'gach-porcelain-60x120-stone-gray',
    price: 450000,
    unit: 'm²',
    saleType: 'DIRECT_ORDER',
    status: 'ACTIVE',
    categorySlug: 'gach-op-lat',
    brandSlug: 'cmid-living',
  },
  {
    sku: 'DULUX-INSPIRE-EXT',
    name: 'Sơn Dulux Inspire Ngoại thất',
    slug: 'son-dulux-inspire-ngoai-that',
    price: 1150000,
    unit: 'thùng',
    saleType: 'DIRECT_ORDER',
    status: 'ACTIVE',
    categorySlug: 'son-chong-tham',
    brandSlug: 'dulux',
  },
  {
    sku: 'TOTO-MS887RW12',
    name: 'Bồn cầu TOTO MS887RW12',
    slug: 'bon-cau-toto-ms887rw12',
    price: 5850000,
    unit: 'bộ',
    saleType: 'DIRECT_ORDER',
    status: 'ACTIVE',
    categorySlug: 'thiet-bi-ve-sinh',
    brandSlug: 'toto',
  },
  {
    sku: 'SOFA-ITALIA-3S',
    name: 'Sofa da cao cấp Italia',
    slug: 'sofa-da-cao-cap-italia',
    price: 28900000,
    unit: 'bộ',
    saleType: 'REQUEST_QUOTE',
    status: 'ACTIVE',
    categorySlug: 'noi-that-phong-khach',
    brandSlug: 'cmid-living',
  },
  {
    sku: 'DINING-OAK-6',
    name: 'Bộ bàn ăn gỗ sồi 6 ghế',
    slug: 'bo-ban-an-go-soi-6-ghe',
    price: 19500000,
    unit: 'bộ',
    saleType: 'REQUEST_QUOTE',
    status: 'ACTIVE',
    categorySlug: 'noi-that-phong-an',
    brandSlug: 'cmid-living',
  },
  {
    sku: 'ERGO-PRO-01',
    name: 'Ghế công thái học Ergonomic Pro',
    slug: 'ghe-cong-thai-hoc-ergonomic-pro',
    price: 4250000,
    unit: 'cái',
    saleType: 'DIRECT_ORDER',
    status: 'ACTIVE',
    categorySlug: 'noi-that-van-phong',
    brandSlug: 'ergopro',
  },
  {
    sku: 'TOTO-LTS548',
    name: 'Lavabo đặt bàn TOTO LTS548',
    slug: 'lavabo-dat-ban-toto-lts548',
    price: 3250000,
    unit: 'cái',
    saleType: 'DIRECT_ORDER',
    status: 'ACTIVE',
    categorySlug: 'thiet-bi-ve-sinh',
    brandSlug: 'toto',
  },
];

const projects = [
  {
    slug: 'can-ho-anh-duong-riverside',
    title: 'Căn hộ Ánh Dương Riverside',
    titleEn: 'Sunrise Riverside Apartment',
    location: 'TP. Thủ Đức, TP. Hồ Chí Minh',
    locationEn: 'Thu Duc City, Ho Chi Minh City',
    imageUrl: 'cmid-asset://project-tower',
    description: 'Hoàn thiện căn hộ ba phòng ngủ với đá vân mây, gỗ óc chó và hệ chiếu sáng ấm.',
    descriptionEn: 'A three-bedroom apartment completed with cloud-veined stone, walnut timber and warm lighting.',
    content: 'Căn hộ Ánh Dương Riverside được định hình theo tinh thần hiện đại ấm áp, ưu tiên ánh sáng tự nhiên và những bề mặt có chiều sâu. CMID phối hợp đá vân mây tại khu vực sảnh, gỗ óc chó cho hệ tủ và các mảng sơn trung tính để tạo sự liên kết xuyên suốt.\n\nKhu bếp sử dụng gạch porcelain khổ lớn để giảm mạch ghép, đi cùng thiết bị vệ sinh và phụ kiện hoàn thiện đồng bộ. Mỗi lựa chọn vật liệu đều được cân nhắc về độ bền, khả năng vệ sinh và cảm giác sử dụng hằng ngày của gia chủ.',
    contentEn: 'Sunrise Riverside Apartment is shaped around a warm contemporary language, with natural light and tactile surfaces as the priorities. CMID paired cloud-veined stone in the entrance, walnut cabinetry and neutral painted planes for a coherent whole.\n\nThe kitchen uses large-format porcelain to reduce grout lines, alongside coordinated sanitaryware and finishing hardware. Every material was assessed for durability, maintenance and the owner\'s everyday experience.',
    status: 'PUBLISHED' as const,
    isFeatured: true,
    sortOrder: 1,
  },
  {
    slug: 'nha-pho-vuon-an-phu',
    title: 'Nhà phố Vườn An Phú',
    titleEn: 'An Phu Garden Townhouse',
    location: 'An Phú, TP. Thủ Đức',
    locationEn: 'An Phu, Thu Duc City',
    imageUrl: 'cmid-asset://project-riverside',
    description: 'Không gian sống mở kết hợp gạch khổ lớn, lam gỗ ngoài trời và thiết bị vệ sinh đồng bộ.',
    descriptionEn: 'An open living space combining large-format tiles, outdoor timber screens and coordinated sanitaryware.',
    content: 'Nhà phố Vườn An Phú khai thác khoảng xanh ở cả sân trước lẫn sân sau để điều tiết ánh sáng và thông gió. Tầng trệt được tổ chức liên thông giữa phòng khách, bếp và khu ăn uống; hệ cửa lớn kết nối trực tiếp với khu vườn.\n\nCMID đề xuất gạch bề mặt mờ chống trượt cho khu ngoài trời, lam gỗ chịu thời tiết ở mặt đứng và bộ thiết bị vệ sinh có ngôn ngữ thiết kế tối giản. Phương án giúp công trình giữ được sự đồng nhất từ không gian sinh hoạt đến các khu vực riêng tư.',
    contentEn: 'An Phu Garden Townhouse uses planting at both front and rear courtyards to regulate light and ventilation. The ground floor connects living, kitchen and dining areas directly to the garden through large openings.\n\nCMID specified slip-resistant matte tiles outdoors, weather-ready timber screens to the façade and minimalist sanitaryware. The palette keeps the home consistent from shared areas to private rooms.',
    status: 'PUBLISHED' as const,
    isFeatured: true,
    sortOrder: 2,
  },
  {
    slug: 'trung-tam-trai-nghiem-vat-lieu-cmid',
    title: 'Trung tâm trải nghiệm vật liệu CMID',
    titleEn: 'CMID Material Experience Centre',
    location: 'Quận 7, TP. Hồ Chí Minh',
    locationEn: 'District 7, Ho Chi Minh City',
    imageUrl: 'cmid-asset://project-material-showroom',
    description: 'Khu trưng bày vật liệu theo bộ sưu tập, giúp khách hàng phối màu và chọn giải pháp hoàn thiện tại chỗ.',
    descriptionEn: 'A material gallery organised by collection, allowing visitors to compose finishes and colour palettes on site.',
    content: 'Trung tâm trải nghiệm vật liệu CMID được thiết kế như một thư viện vật liệu mở. Không gian chia theo nhóm bề mặt và sắc độ để khách hàng có thể so sánh đá, gạch, gỗ, sơn và thiết bị trong cùng một bối cảnh ánh sáng.\n\nCác bàn mẫu mô-đun cho phép thay đổi tổ hợp hoàn thiện nhanh, hỗ trợ đội ngũ tư vấn xây dựng phương án phù hợp ngân sách và tiến độ. Khu lounge ở trung tâm tạo điểm dừng để trao đổi sâu hơn về nhu cầu sử dụng.',
    contentEn: 'The CMID Material Experience Centre is conceived as an open material library. Areas are arranged by surface and tone so visitors can compare stone, tile, timber, paint and fittings under the same lighting conditions.\n\nModular sample tables make it quick to change finish combinations, supporting the advisory team in tailoring a scheme to budget and timeline. A central lounge creates space for more detailed consultations.',
    status: 'PUBLISHED' as const,
    isFeatured: false,
    sortOrder: 3,
  },
  {
    slug: 'khu-do-thi-xanh-binh-an',
    title: 'Khu đô thị xanh Bình An',
    titleEn: 'Binh An Green District',
    location: 'Dĩ An, Bình Dương',
    locationEn: 'Di An, Binh Duong',
    imageUrl: 'cmid-asset://project-green-district',
    description: 'Giải pháp vật liệu bền vững cho cảnh quan, sảnh đón và các không gian sinh hoạt cộng đồng.',
    descriptionEn: 'Durable, sustainable material solutions for landscape areas, arrival lobbies and shared amenities.',
    content: 'Khu đô thị xanh Bình An đặt trọng tâm vào trải nghiệm ngoài trời và các không gian cộng đồng có tuổi thọ cao. Hệ cảnh quan, lối đi và sảnh đón sử dụng các bề mặt bền màu, chịu được lưu lượng lớn và dễ bảo trì trong điều kiện khí hậu nhiệt đới.\n\nCMID phát triển bộ nguyên tắc phối vật liệu giữa khu công cộng và từng cụm nhà ở nhằm giữ nhận diện đồng nhất, đồng thời tối ưu chi phí vận hành dài hạn cho chủ đầu tư.',
    contentEn: 'Binh An Green District prioritises outdoor experiences and long-lasting shared amenities. Landscape areas, walkways and arrival lobbies use colour-stable, high-traffic surfaces that are simple to maintain in a tropical climate.\n\nCMID developed a material palette for public areas and residential clusters that sustains a coherent identity while supporting long-term operating costs.',
    status: 'PUBLISHED' as const,
    isFeatured: false,
    sortOrder: 4,
  },
];

const newsArticles = [
  {
    slug: 'xu-huong-vat-lieu-2025-tu-nhien-ben-vung-va-tinh-te',
    title: 'Xu hướng vật liệu 2025: Tự nhiên, bền vững và tinh tế',
    titleEn: 'Material trends 2025: Natural, durable and refined',
    summary: 'Khám phá những vật liệu đang được ưa chuộng, tạo nên không gian sống hiện đại và có giá trị lâu dài.',
    summaryEn: 'Explore the materials shaping contemporary spaces with lasting value.',
    body: [
      'Năm 2025 đánh dấu sự trở lại của các bề mặt chân thực, bảng màu trầm ấm và vật liệu có tuổi thọ cao. Đá tự nhiên, gỗ hoàn thiện mờ và kim loại ánh đồng được phối hợp có tiết chế để tạo chiều sâu.',
      'CMID khuyến nghị bắt đầu từ công năng và ánh sáng thực tế, sau đó xây dựng bảng mẫu gồm ba đến năm chất liệu chủ đạo để không gian nhất quán mà vẫn đủ cá tính.',
    ],
    bodyEn: [
      'In 2025, authentic surfaces, warm palettes and long-lasting materials return to the foreground. Natural stone, matte timber and bronze details create depth with restraint.',
      'CMID recommends starting with function and natural light, then building a focused palette of three to five principal materials.',
    ],
    highlights: ['Ưu tiên bề mặt mờ và vân tự nhiên.', 'Kiểm tra nguồn gốc và hướng dẫn bảo trì.', 'Giữ bảng vật liệu chủ đạo thật tinh gọn.'],
    highlightsEn: ['Prefer matte, naturally figured surfaces.', 'Review provenance and maintenance.', 'Keep the principal material palette focused.'],
    tags: ['Xu hướng', 'Đá tự nhiên', 'Nội thất'],
    tagsEn: ['Trends', 'Natural stone', 'Interiors'],
    category: 'material-trends',
    imageUrl: 'cmid-asset://news-interior',
    readingMinutes: 6,
    isFeatured: true,
    status: 'PUBLISHED' as const,
    publishedAt: new Date('2025-05-08T00:00:00.000Z'),
    sortOrder: 1,
  },
  {
    slug: 'khong-gian-bep-hien-dai-voi-da-tu-nhien',
    title: 'Không gian bếp hiện đại với đá tự nhiên',
    titleEn: 'A contemporary kitchen with natural stone',
    summary: 'Chọn bề mặt, tông màu và tỷ lệ phù hợp cho căn bếp sáng, bền và dễ sử dụng.',
    summaryEn: 'Choose surfaces, colours and proportions for a bright, durable kitchen.',
    body: ['Đá tự nhiên mang đến chiều sâu và cảm giác vững chãi cho đảo bếp, backsplash và các mảng nhấn.', 'Hãy xem phiến đá ở kích thước thật, kiểm tra cách xử lý cạnh và lớp bảo vệ phù hợp với cường độ sử dụng.'],
    bodyEn: ['Natural stone brings depth and permanence to islands, backsplashes and feature planes.', 'Review full slabs, edge details and the protection system before confirming a selection.'],
    highlights: ['Xem mẫu dưới đúng điều kiện ánh sáng.', 'Đồng bộ đá với màu tủ.', 'Chọn giải pháp chống bám bẩn phù hợp.'],
    highlightsEn: ['Review samples in the actual light.', 'Coordinate stone with cabinetry.', 'Specify suitable stain protection.'],
    tags: ['Đá tự nhiên', 'Nhà bếp', 'Bề mặt'],
    tagsEn: ['Natural stone', 'Kitchen', 'Surfaces'],
    category: 'material-trends',
    imageUrl: 'cmid-asset://news-material',
    readingMinutes: 5,
    isFeatured: false,
    status: 'PUBLISHED' as const,
    publishedAt: new Date('2025-05-06T00:00:00.000Z'),
    sortOrder: 2,
  },
  {
    slug: 'phong-khach-hien-dai-voi-gach-kho-lon',
    title: 'Phòng khách hiện đại với gạch khổ lớn',
    titleEn: 'A modern living room with large-format tiles',
    summary: 'Một vài nguyên tắc để giữ không gian liền mạch và cân bằng ánh sáng.',
    summaryEn: 'Principles for a seamless living space with balanced light.',
    body: ['Gạch khổ lớn tạo hiệu ứng liền mạch nhờ số lượng đường ron ít hơn và phù hợp với những không gian cần cảm giác rộng.', 'Một sơ đồ lát được chuẩn bị từ đầu sẽ hạn chế mảng cắt nhỏ và giúp đường vân nối tiếp tự nhiên.'],
    bodyEn: ['Large-format tile creates continuity with fewer grout lines and supports a generous sense of space.', 'An early laying plan avoids awkward cuts and preserves natural vein flow.'],
    highlights: ['Chọn quy cách theo tỷ lệ phòng.', 'Lập sơ đồ lát trước thi công.', 'Cân bằng bề mặt cứng bằng vật liệu mềm.'],
    highlightsEn: ['Scale formats to the room.', 'Plan the layout before installation.', 'Balance hard surfaces with soft materials.'],
    tags: ['Gạch ốp lát', 'Phòng khách', 'Thiết kế'],
    tagsEn: ['Tiles', 'Living room', 'Design'],
    category: 'design-insights',
    imageUrl: 'cmid-asset://news-interior',
    readingMinutes: 4,
    isFeatured: false,
    status: 'PUBLISHED' as const,
    publishedAt: new Date('2025-05-01T00:00:00.000Z'),
    sortOrder: 3,
  },
  {
    slug: 'giai-phap-be-mat-cao-cap-cho-khong-gian-song',
    title: 'Giải pháp bề mặt cao cấp cho không gian sống',
    titleEn: 'Premium surface solutions for modern living',
    summary: 'Những lựa chọn vật liệu phù hợp với nhịp sống hiện đại và yêu cầu sử dụng lâu dài.',
    summaryEn: 'Material choices for contemporary lifestyles and long-term use.',
    body: ['Một bề mặt tốt cần đồng thời giải quyết thẩm mỹ, độ bền và việc vệ sinh hằng ngày.', 'Bảng mẫu CMID được tổ chức theo ứng dụng để so sánh trực tiếp quy cách, màu sắc và giải pháp thi công.'],
    bodyEn: ['A good surface balances appearance, durability and everyday maintenance.', 'CMID material boards are organised by application to compare formats, colours and installation solutions.'],
    highlights: ['Phân loại vật liệu theo vị trí.', 'Đánh giá độ phản sáng.', 'Lưu mẫu đã chốt cho giai đoạn thi công.'],
    highlightsEn: ['Classify finishes by application.', 'Review light reflection.', 'Retain approved samples for installation.'],
    tags: ['Vật liệu mới', 'Bề mặt', 'Hoàn thiện'],
    tagsEn: ['New materials', 'Surfaces', 'Finishes'],
    category: 'new-products',
    imageUrl: 'cmid-asset://news-3d',
    readingMinutes: 5,
    isFeatured: false,
    status: 'PUBLISHED' as const,
    publishedAt: new Date('2025-04-25T00:00:00.000Z'),
    sortOrder: 4,
  },
  {
    slug: 'cmid-khai-truong-khong-gian-trung-bay-moi-tai-da-nang',
    title: 'CMID khai trương không gian trưng bày mới tại Đà Nẵng',
    titleEn: 'CMID opens a new material showroom in Da Nang',
    summary: 'Không gian trải nghiệm thực tế giúp khách hàng khám phá trọn vẹn vẻ đẹp và ứng dụng của vật liệu.',
    summaryEn: 'A hands-on space for exploring the beauty and applications of architectural materials.',
    body: ['Showroom mới được tổ chức theo từng bối cảnh sử dụng để khách hàng dễ hình dung vật liệu trong công trình thực tế.', 'Khách tham quan có thể so sánh trực tiếp đá, gạch, gỗ, sơn và thiết bị với sự hỗ trợ của đội ngũ tư vấn.'],
    bodyEn: ['The new showroom is arranged around real use cases so visitors can understand materials in context.', 'Visitors can compare stone, tile, timber, paint and fittings with support from the CMID advisory team.'],
    highlights: ['Trải nghiệm mẫu trong không gian hoàn thiện.', 'Đặt lịch tư vấn bảng vật liệu.', 'Hỗ trợ phối hợp giải pháp đồng bộ.'],
    highlightsEn: ['Experience samples in completed settings.', 'Book a material-board consultation.', 'Coordinate complete finish solutions.'],
    tags: ['CMID', 'Showroom', 'Đà Nẵng'],
    tagsEn: ['CMID', 'Showroom', 'Da Nang'],
    category: 'cmid-news',
    imageUrl: 'cmid-asset://news-city',
    readingMinutes: 3,
    isFeatured: false,
    status: 'PUBLISHED' as const,
    publishedAt: new Date('2025-04-15T00:00:00.000Z'),
    sortOrder: 5,
  },
  {
    slug: 'chon-gach-san-vuon-chong-tron-va-ben-vung',
    title: 'Chọn gạch sân vườn chống trơn và bền vững',
    titleEn: 'Choosing safe, durable outdoor tiles',
    summary: 'Lưu ý về bề mặt, khả năng thoát nước và màu sắc cho khu vực ngoài trời.',
    summaryEn: 'Consider texture, drainage and colour for outdoor areas.',
    body: ['Khu vực ngoài trời cần bề mặt đủ nhám, dễ vệ sinh và phù hợp với độ dốc thoát nước.', 'Mẫu vật liệu nên được thử ở cả điều kiện khô và ướt trước khi quyết định.'],
    bodyEn: ['Outdoor areas need a suitably textured, maintainable surface coordinated with drainage falls.', 'Test material samples in both dry and wet conditions before approval.'],
    highlights: ['Kiểm tra độ bám khi gặp nước.', 'Tính trước độ dốc thoát nước.', 'Phối màu cùng cây xanh và mặt đứng.'],
    highlightsEn: ['Check wet slip resistance.', 'Plan drainage falls early.', 'Coordinate colour with planting and façades.'],
    tags: ['Ngoài trời', 'Gạch ốp lát', 'Sân vườn'],
    tagsEn: ['Outdoor', 'Tiles', 'Landscape'],
    category: 'design-insights',
    imageUrl: 'cmid-asset://news-tower',
    readingMinutes: 4,
    isFeatured: false,
    status: 'PUBLISHED' as const,
    publishedAt: new Date('2025-04-10T00:00:00.000Z'),
    sortOrder: 6,
  },
  {
    slug: 'can-ho-the-skyline-residence-va-nhung-lop-vat-lieu-am',
    title: 'Căn hộ The Skyline Residence và những lớp vật liệu ấm',
    titleEn: 'The Skyline Residence and its warm material palette',
    summary: 'Sự kết hợp của đá, gỗ và ánh sáng tạo nên một tổng thể sống hài hòa.',
    summaryEn: 'Stone, timber and light come together in a harmonious home.',
    body: ['Căn hộ được định hướng là một không gian nghỉ ngơi trong lòng đô thị với đá tông kem, veneer gỗ nâu và bề mặt vải dệt.', 'Các mảng đá có vân mềm được đặt tại vị trí đón sáng, còn gỗ giúp định hình những vùng sinh hoạt riêng tư.'],
    bodyEn: ['The apartment is conceived as an urban retreat using cream stone, walnut veneer and woven textiles.', 'Soft-veined stone catches daylight while timber defines intimate living zones.'],
    highlights: ['Dùng bảng màu ấm xuyên suốt.', 'Tận dụng ánh sáng tự nhiên.', 'Kiểm soát mạch nối từ bản vẽ.'],
    highlightsEn: ['Use a consistent warm palette.', 'Work with natural light.', 'Control joints from the drawing stage.'],
    tags: ['Dự án', 'Căn hộ', 'Nội thất'],
    tagsEn: ['Project', 'Apartment', 'Interiors'],
    category: 'featured-projects',
    imageUrl: 'cmid-asset://news-material',
    readingMinutes: 6,
    isFeatured: false,
    status: 'PUBLISHED' as const,
    publishedAt: new Date('2025-04-03T00:00:00.000Z'),
    sortOrder: 7,
  },
  {
    slug: 'phong-tam-toi-gian-voi-thiet-bi-dong-bo',
    title: 'Phòng tắm tối giản với thiết bị đồng bộ',
    titleEn: 'A minimal bathroom with coordinated fittings',
    summary: 'Cách phối thiết bị, gạch và phụ kiện để phòng tắm gọn, sáng và dễ chăm sóc.',
    summaryEn: 'Coordinate fittings, tile and accessories for a clear, maintainable bathroom.',
    body: ['Sự tối giản trong phòng tắm đến từ tỷ lệ và tính đồng bộ hơn là số lượng chi tiết ít.', 'Hãy chốt cao độ thiết bị và đường ron trên bản vẽ trước khi thi công để kiểm soát tổng thể.'],
    bodyEn: ['Bathroom minimalism comes from proportion and coordination rather than simply using fewer objects.', 'Confirm fitting heights and grout alignments on drawings before installation.'],
    highlights: ['Chọn một hệ hoàn thiện kim loại.', 'Đồng bộ đường ron và thiết bị.', 'Ưu tiên bề mặt dễ bảo trì.'],
    highlightsEn: ['Choose one metal finish family.', 'Coordinate grout and fittings.', 'Prefer maintainable surfaces.'],
    tags: ['Phòng tắm', 'Thiết bị', 'Tối giản'],
    tagsEn: ['Bathroom', 'Fittings', 'Minimalism'],
    category: 'design-insights',
    imageUrl: 'cmid-asset://news-riverside',
    readingMinutes: 4,
    isFeatured: false,
    status: 'PUBLISHED' as const,
    publishedAt: new Date('2025-03-28T00:00:00.000Z'),
    sortOrder: 8,
  },
  {
    slug: 'son-noi-that-chon-mau-theo-anh-sang',
    title: 'Sơn nội thất: Chọn màu theo ánh sáng thực tế',
    titleEn: 'Interior paint: Choosing colour through real light',
    summary: 'Quan sát màu sơn theo từng thời điểm trong ngày trước khi đưa ra lựa chọn cuối cùng.',
    summaryEn: 'Review paint colours throughout the day before making the final selection.',
    body: ['Màu sơn thay đổi rõ rệt theo hướng cửa sổ, nhiệt độ màu của đèn và các bề mặt phản chiếu xung quanh.', 'Nên thử màu trên mảng tường đủ lớn và quan sát vào buổi sáng, chiều và tối.'],
    bodyEn: ['Paint colour changes with window orientation, lamp temperature and surrounding reflective surfaces.', 'Test colour on a generous wall area and observe it morning, afternoon and evening.'],
    highlights: ['Thử màu trên diện tích đủ lớn.', 'Quan sát dưới nhiều nguồn sáng.', 'Phối độ bóng theo chất lượng tường.'],
    highlightsEn: ['Test a generous area.', 'Review under several light sources.', 'Match sheen to wall quality.'],
    tags: ['Sơn', 'Màu sắc', 'Ánh sáng'],
    tagsEn: ['Paint', 'Colour', 'Light'],
    category: 'new-products',
    imageUrl: 'cmid-asset://news-green',
    readingMinutes: 4,
    isFeatured: false,
    status: 'PUBLISHED' as const,
    publishedAt: new Date('2025-03-20T00:00:00.000Z'),
    sortOrder: 9,
  },
  {
    slug: 'da-marble-trong-sanh-don-tiep',
    title: 'Đá marble trong sảnh đón: Sang trọng từ tỷ lệ',
    titleEn: 'Marble in reception areas: Luxury through proportion',
    summary: 'Tạo ấn tượng đầu tiên tinh tế bằng đá marble mà vẫn kiểm soát ngân sách.',
    summaryEn: 'Create a refined first impression with marble while controlling the budget.',
    body: ['Sảnh đón là nơi đá marble có thể tạo dấu ấn rõ nét nếu được dùng đúng tỷ lệ và đúng vị trí đón sáng.', 'Một mảng tường, quầy lễ tân hoặc vùng sàn được đóng khung thường hiệu quả hơn việc phủ kín mọi bề mặt.'],
    bodyEn: ['A reception area lets marble create distinction when used at the right scale and in the right light.', 'A feature wall, reception desk or framed floor zone is often stronger than covering every surface.'],
    highlights: ['Chọn một ứng dụng làm điểm nhấn.', 'Duyệt bố cục vân trước khi cắt.', 'Bảo vệ khu vực lưu lượng cao.'],
    highlightsEn: ['Choose one focal application.', 'Approve vein layout before cutting.', 'Protect high-traffic areas.'],
    tags: ['Marble', 'Sảnh đón', 'Đá tự nhiên'],
    tagsEn: ['Marble', 'Reception', 'Natural stone'],
    category: 'featured-projects',
    imageUrl: 'cmid-asset://news-city',
    readingMinutes: 5,
    isFeatured: false,
    status: 'PUBLISHED' as const,
    publishedAt: new Date('2025-03-12T00:00:00.000Z'),
    sortOrder: 10,
  },
];

const threeDimensionalProductSlugs = new Set([
  'gach-porcelain-60x120-stone-gray',
  'bon-cau-toto-ms887rw12',
  'sofa-da-cao-cap-italia',
  'ghe-cong-thai-hoc-ergonomic-pro',
]);

const demoOrders = [
  {
    id: 'CMID-1024',
    customerName: 'Khách hàng mẫu 1',
    customerEmail: 'order-1@example.test',
    customerPhone: '',
    address: 'Địa chỉ mẫu',
    sku: 'GACH-60120-SG',
    quantity: 50,
    paymentMethod: 'BANK_TRANSFER' as const,
    paymentStatus: 'PAID' as const,
    status: 'PENDING_CONFIRMATION' as const,
    createdAt: new Date('2026-08-18T09:25:00.000Z'),
  },
  {
    id: 'CMID-1023',
    customerName: 'Khách hàng mẫu 2',
    customerEmail: 'order-2@example.test',
    customerPhone: '',
    address: 'Địa chỉ mẫu',
    sku: 'TOTO-MS887RW12',
    quantity: 2,
    paymentMethod: 'BANK_TRANSFER' as const,
    paymentStatus: 'PAID' as const,
    status: 'PROCESSING' as const,
    createdAt: new Date('2026-08-17T11:10:00.000Z'),
  },
  {
    id: 'CMID-1022',
    customerName: 'Khách hàng mẫu 3',
    customerEmail: 'order-3@example.test',
    customerPhone: '',
    address: 'Địa chỉ mẫu',
    sku: 'DULUX-INSPIRE-EXT',
    quantity: 6,
    paymentMethod: 'BANK_TRANSFER' as const,
    paymentStatus: 'PENDING' as const,
    status: 'PENDING_PAYMENT' as const,
    createdAt: new Date('2026-08-16T14:05:00.000Z'),
  },
  {
    id: 'CMID-1021',
    customerName: 'Khách hàng mẫu 4',
    customerEmail: 'order-4@example.test',
    customerPhone: '',
    address: 'Địa chỉ mẫu',
    sku: 'ERGO-PRO-01',
    quantity: 2,
    paymentMethod: 'COD' as const,
    paymentStatus: 'PENDING' as const,
    status: 'SHIPPING' as const,
    createdAt: new Date('2026-08-14T08:40:00.000Z'),
  },
  {
    id: 'CMID-1019',
    customerName: 'Khách hàng mẫu 5',
    customerEmail: 'order-5@example.test',
    customerPhone: '',
    address: 'Địa chỉ mẫu',
    sku: 'SOFA-ITALIA-3S',
    quantity: 1,
    paymentMethod: 'BANK_TRANSFER' as const,
    paymentStatus: 'PAID' as const,
    status: 'AWAITING_PICKUP' as const,
    createdAt: new Date('2026-08-12T10:15:00.000Z'),
  },
  {
    id: 'CMID-1018',
    customerName: 'Khách hàng mẫu 6',
    customerEmail: 'order-6@example.test',
    customerPhone: '',
    address: 'Địa chỉ mẫu',
    sku: 'GACH-60120-SG',
    quantity: 12,
    paymentMethod: 'COD' as const,
    paymentStatus: 'PENDING' as const,
    status: 'AWAITING_DELIVERY' as const,
    createdAt: new Date('2026-08-11T15:30:00.000Z'),
  },
  {
    id: 'CMID-1020',
    customerName: 'Khách hàng mẫu 7',
    customerEmail: 'order-7@example.test',
    customerPhone: '',
    address: 'Địa chỉ mẫu',
    sku: 'TOTO-LTS548',
    quantity: 1,
    paymentMethod: 'BANK_TRANSFER' as const,
    paymentStatus: 'PAID' as const,
    status: 'COMPLETED' as const,
    createdAt: new Date('2026-08-13T16:20:00.000Z'),
  },
];

async function upsertProductImage(productId: number, slug: string) {
  const imageUrl = `/images/products/${slug}.svg`;
  const data = {
    imageUrl,
    isPrimary: true,
    sortOrder: 0,
  };
  const image = await prisma.productImage.findFirst({
    where: { productId, isPrimary: true },
    orderBy: { sortOrder: 'asc' },
  });

  if (image) {
    await prisma.productImage.update({ where: { id: image.id }, data });
    return;
  }

  await prisma.productImage.create({ data: { productId, ...data } });
}

async function upsertProductModel(productId: number, slug: string) {
  const modelUrl = `/models/products/${slug}.glb`;
  const data = {
    modelUrl,
    posterUrl: `/images/products/${slug}.svg`,
    format: 'GLB',
    mobileReady: true,
    isActive: true,
  };
  const model = await prisma.product3DModel.findFirst({
    where: { productId, modelUrl },
  });

  if (model) {
    await prisma.product3DModel.update({ where: { id: model.id }, data });
    return;
  }

  await prisma.product3DModel.create({ data: { productId, ...data } });
}

async function main() {
  await prisma.$connect();

  const categoryIds = new Map<string, number>();
  for (const category of categories) {
    const record = await prisma.category.upsert({
      where: { slug: category.slug },
      update: { name: category.name, isActive: true },
      create: { ...category, isActive: true },
    });
    categoryIds.set(record.slug, record.id);
  }

  const brandIds = new Map<string, number>();
  for (const brand of brands) {
    const record = await prisma.brand.upsert({
      where: { slug: brand.slug },
      update: { name: brand.name, isActive: true },
      create: { ...brand, isActive: true },
    });
    brandIds.set(record.slug, record.id);
  }

  const productsBySku = new Map<
    string,
    { id: number; name: string; sku: string; price: number }
  >();
  for (const product of products) {
    const categoryId = categoryIds.get(product.categorySlug);
    const brandId = brandIds.get(product.brandSlug);

    if (!categoryId || !brandId) {
      throw new Error(`Missing category or brand for product ${product.sku}.`);
    }

    const data = {
      name: product.name,
      slug: product.slug,
      price: product.price,
      unit: product.unit,
      saleType: product.saleType,
      status: product.status,
      categoryId,
      brandId,
    };
    const record = await prisma.product.upsert({
      where: { sku: product.sku },
      update: data,
      create: { sku: product.sku, ...data },
    });
    productsBySku.set(record.sku, {
      id: record.id,
      name: record.name,
      sku: record.sku,
      price: Math.round(Number(record.price)),
    });

    await upsertProductImage(record.id, record.slug);

    if (threeDimensionalProductSlugs.has(record.slug)) {
      await upsertProductModel(record.id, record.slug);
    }
  }

  for (const project of projects) {
    await prisma.project.upsert({
      where: { slug: project.slug },
      update: project,
      create: project,
    });
  }

  for (const article of newsArticles) {
    await prisma.newsArticle.upsert({
      where: { slug: article.slug },
      update: article,
      create: article,
    });
  }

  await prisma.siteSetting.upsert({
    where: { id: 1 },
    update: {},
    create: { id: 1, ...defaultBusinessContact },
  });

  for (const showroom of [
    {
      id: 'showroom-hcm',
      name: 'CMID Showroom TP. Hồ Chí Minh',
      address: '123 Lê Duẩn, Quận 1, TP. Hồ Chí Minh',
      phone: '1800 6868',
      email: 'info@cmid.vn',
      hours: '08:00 đến 17:30, Thứ 2 đến Thứ 7',
      mapUrl: 'https://maps.google.com',
      image: '',
      status: 'ACTIVE',
      sortOrder: 0,
    },
    {
      id: 'showroom-danang',
      name: 'CMID Showroom Đà Nẵng',
      address: '456 Nguyễn Văn Linh, Hải Châu, Đà Nẵng',
      phone: '0236 388 6868',
      email: 'danang@cmid.vn',
      hours: '08:00 đến 17:30, Thứ 2 đến Thứ 7',
      mapUrl: 'https://maps.google.com',
      image: '',
      status: 'ACTIVE',
      sortOrder: 1,
    },
  ]) {
    await prisma.showroom.upsert({
      where: { id: showroom.id },
      update: {},
      create: showroom,
    });
  }

  for (const demoOrder of demoOrders) {
    const existingOrder = await prisma.order.findUnique({
      where: { id: demoOrder.id },
      select: { id: true },
    });
    if (existingOrder) continue;

    const product = productsBySku.get(demoOrder.sku);
    if (!product) {
      throw new Error(`Missing product ${demoOrder.sku} for demo order.`);
    }
    const subtotal = product.price * demoOrder.quantity;
    const vat = Math.round(subtotal * 0.1);

    await prisma.order.create({
      data: {
        id: demoOrder.id,
        customerName: demoOrder.customerName,
        customerEmail: demoOrder.customerEmail,
        customerPhone: demoOrder.customerPhone,
        address: demoOrder.address,
        subtotal,
        vat,
        total: subtotal + vat,
        paymentMethod: demoOrder.paymentMethod,
        paymentStatus: demoOrder.paymentStatus,
        status: demoOrder.status,
        createdAt: demoOrder.createdAt,
        items: {
          create: {
            productId: product.id,
            productName: product.name,
            sku: product.sku,
            unitPrice: product.price,
            quantity: demoOrder.quantity,
            lineTotal: subtotal,
          },
        },
        statusHistory: {
          create: {
            toStatus: demoOrder.status,
            actor: 'system-seed',
            note: 'Dữ liệu mẫu được khởi tạo để kiểm thử quản trị.',
            createdAt: demoOrder.createdAt,
          },
        },
      },
    });
  }

  const [categoryCount, brandCount, productCount, projectCount, newsCount, orderCount] = await Promise.all([
    prisma.category.count(),
    prisma.brand.count(),
    prisma.product.count(),
    prisma.project.count(),
    prisma.newsArticle.count(),
    prisma.order.count(),
  ]);

  console.log(
    `CMID seed complete: ${categoryCount} categories, ${brandCount} brands, ${productCount} products, ${projectCount} projects, ${newsCount} news articles, ${orderCount} orders.`,
  );
}

main()
  .catch((error: unknown) => {
    console.error('CMID seed failed.', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
