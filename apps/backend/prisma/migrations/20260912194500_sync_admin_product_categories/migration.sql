-- Keep the server-side product relations aligned with the categories exposed
-- by the admin catalogue. Product assignments are moved before removing the
-- legacy cement category, so no existing product loses its relation.
INSERT INTO "categories" ("name", "slug", "isActive", "createdAt", "updatedAt")
VALUES ('Xi măng & Bê tông', 'xi-mang-be-tong', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("slug") DO UPDATE
SET "name" = EXCLUDED."name", "isActive" = true, "updatedAt" = CURRENT_TIMESTAMP;

UPDATE "products"
SET "categoryId" = (SELECT "id" FROM "categories" WHERE "slug" = 'xi-mang-be-tong')
WHERE "categoryId" = (SELECT "id" FROM "categories" WHERE "slug" = 'xi-mang-vat-lieu-tho');

DELETE FROM "categories" WHERE "slug" = 'xi-mang-vat-lieu-tho';

INSERT INTO "categories" ("name", "slug", "isActive", "createdAt", "updatedAt")
VALUES
  ('Gạch ốp lát', 'gach-op-lat', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('Sơn & Chống thấm', 'son-chong-tham', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('Thiết bị vệ sinh', 'thiet-bi-ve-sinh', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('Đá tự nhiên', 'da-tu-nhien', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('Cửa & Phụ kiện', 'cua-phu-kien', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('Trần & Vách', 'tran-vach', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('Nội thất phòng khách', 'noi-that-phong-khach', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('Nội thất phòng ăn', 'noi-that-phong-an', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('Nội thất văn phòng', 'noi-that-van-phong', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("slug") DO UPDATE
SET "name" = EXCLUDED."name", "isActive" = true, "updatedAt" = CURRENT_TIMESTAMP;
