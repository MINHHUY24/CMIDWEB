# Báo cáo kiểm tra và chuẩn bị sửa lỗi đồng bộ lưu sản phẩm

## Kiểm tra sản phẩm thực tế CMID-TEST-001 — 12/12/2026

Người dùng xác nhận đã tạo sản phẩm trên Admin localhost. Kiểm tra độc lập Supabase qua kết nối TLS xác minh chứng chỉ và hostname trong transaction chỉ đọc tìm thấy sản phẩm ID `130`, SKU `CMID-TEST-001`, tên `Gạch Porcelain Beige Marble 60×60`. Cả ba trường được lưu: `isComparable = true`, `materialCalculatorEnabled = true`, `materialCalculatorConfig = {"unit":"thùng","method":"AREA","wastePercent":10,"coveragePerUnit":1.44}`. Đơn vị sản phẩm cũng là `thùng`.

`GET http://localhost:3000/api/products/130` trả 200 và đúng cùng SKU và cả ba giá trị như database. Sản phẩm có trạng thái `ACTIVE`, nên xuất hiện qua API công khai. Frontend localhost trả 200 và `.env` cấu hình API `http://localhost:3000/api`; người dùng đã thực hiện tạo thực tế qua Admin. Endpoint quản trị không có phiên xác thực trả 401 như mong đợi; chưa kiểm tra response endpoint quản trị bằng phiên của người dùng, và cấu hình frontend không tự chứng minh Network của từng phiên trình duyệt.

Prisma qua tunnel xác minh CA và hostname: `migrate status` báo 38 migration, database up to date; `migrate diff` báo `No difference detected`. Prisma Client và backend localhost đã generate/build và khởi động trong lượt trước; backend đang nghe cổng 3000, PID 90068 tại thời điểm kiểm tra. Không chạy migration hay thay đổi cấu trúc database trong lượt kiểm tra này. Native Prisma Schema Engine vẫn cần tunnel đã mô tả bên dưới; không bỏ xác minh TLS.

Nhật ký tại thời điểm kiểm tra chỉ ghi `product.create`, thời điểm tạo và cập nhật trùng nhau. **Chưa có bằng chứng sản phẩm này đã được cập nhật sau khi tạo**, nên chưa kết luận ba trường được giữ nguyên sau cập nhật thực tế. Đã đề nghị người dùng mở sản phẩm, lưu lại và tải lại; cần đối chiếu API/database sau thao tác đó. Những kiểm thử cập nhật trên PostgreSQL cô lập được ghi trong các mục bên dưới không thay thế kiểm thử cập nhật thực tế này. Các kết luận ở mục lịch sử bên dưới phản ánh thời điểm tương ứng.

## Cập nhật đồng bộ sau khi người dùng chạy SQL — 12/12/2026

**Đã đồng bộ migration và khởi động backend localhost mới; chưa kết luận sửa lỗi lưu sản phẩm trên giao diện cho đến khi kiểm thử lưu thực tế và đọc lại đạt.** Các mục sau đây chứa lịch sử kiểm tra trước đó; thông tin status-only của tunnel và migration chưa được ghi nhận trong các mục cũ đã được thay thế bởi kết quả bên dưới.

### Xác minh production và lịch sử Prisma

Người dùng tự chạy 01, 02 và 03. Kiểm tra độc lập qua kết nối PostgreSQL xác minh CA và hostname: năm cột, kiểu/null/default, index unique và cấu trúc ledger đều đúng; 885 cột cũ và 37 migration cũ khớp fingerprint. So sánh số dòng với snapshot backup: 87/87 bảng khớp, gồm 70 sản phẩm, 18 người dùng, 31 đơn hàng, 2 showroom và 291 metadata đối tượng Storage. So sánh số dòng không chứng minh mọi giá trị trong mỗi bảng không thay đổi; không ghi hay xóa dữ liệu sản phẩm, đơn hoặc tài khoản trong bước kiểm tra.

Đã dùng chính `prisma migrate resolve --applied 20261210120000_product_planning_config` qua tunnel TLS xác minh sau khi preflight kiểm tra chính xác 03, fingerprint và checksum file SQL. Không chạy lại SQL thêm cột, không chạy `migrate deploy`, không cập nhật thủ công `_prisma_migrations`. Bản ghi Prisma có checksum `001bb99b110117fe9a6d7c2e3bfb39ab870e21307fbcd01dec2b633ab72cb016`, đã hoàn tất. `migrate status` báo 38 migration, database up to date; `migrate diff` báo không có khác biệt.

Native Prisma Schema Engine trực tiếp trên macOS vẫn gặp P1011 với CA Supabase. `apps/backend/scripts/prisma-verified-status.cjs` hỗ trợ status, schema diff và ghi nhận duy nhất migration sản phẩm sau preflight cố định; tunnel chỉ nghe loopback, đầu ra Supabase xác minh CA/hostname, thử CA sai thất bại, không hỗ trợ `migrate deploy`. Không diễn giải kết nối engine trực tiếp là đã sửa tận gốc. Lệnh resolve đã được người dùng yêu cầu sau kiểm tra, và kiểm tra đã đạt trước khi thực hiện.

### Backend và kiểm thử

Đã generate Prisma Client và build backend. Tiến trình cũ PID 95871 không thoát sau SIGTERM do còn kết nối; đã dừng tiến trình cũ và chạy bản build mới trên cổng 3000, PID 90068 tại thời điểm kiểm tra. `GET /api/ready` trả 200, `GET /api/products` trả 200 với 63 sản phẩm công khai và đủ ba trường mới; frontend localhost trả 200 và cấu hình API trỏ `http://localhost:3000/api`. Endpoint sản phẩm của website Render trả 200; không triển khai Render/Vercel. So sánh hai sản phẩm đủ điều kiện qua API localhost trả 200 với hai sản phẩm. API lưu sản phẩm và báo giá không xác thực trả 401.

Trên PostgreSQL cô lập, 5 test tích hợp lưu sản phẩm/báo giá và bảo vệ khóa lịch sử đạt; 33 test Casso/checkout/tồn kho đạt, một test đồng hồ bị bỏ qua. Frontend 6 tệp kiểm thử so sánh, tính vật liệu, dự toán và xem trước in đạt 27 test. Đây không phải kết quả in vật lý hoặc thao tác đặt hàng thực tế trên production. Backend unit 114 test và frontend 145 test đạt trong lượt trước. Không sửa luồng thanh toán, không gửi email.

Công cụ điều khiển trình duyệt không khởi tạo được trong phiên này. Đã đề nghị người dùng dùng phiên admin của mình tạo sản phẩm nháp thử, bật so sánh/cấu hình vật liệu, lưu và tải lại, rồi cung cấp SKU/kết quả. **Đang chờ kết quả đó** để xác nhận thực tế qua API/database; không xin mật khẩu, không xóa sản phẩm thử. Các bước kiểm tra trực tiếp dự toán/báo giá/đặt hàng/in trên phiên người dùng và việc xác nhận thực tế vẫn chưa hoàn tất.


## Cập nhật bàn giao SQL Editor ngày 12/12/2026

**Đã chuẩn bị và thử ba file SQL, chưa chạy SQL trên production.** Backend cổng 3000 vẫn là tiến trình cũ. Các mục bên dưới “Cập nhật bàn giao” là lịch sử các lần kiểm tra; các kết luận chưa đồng bộ schema trong những mục cũ đã được cập nhật bởi kết quả mới ở đây.

### Ba file và thứ tự chạy

1. `01_check_before.sql` chỉ đọc: xác nhận bảng/cột lịch sử, checksum migration tồn kho, 37 migration đã áp dụng, các cột/index mới chưa tồn tại, số lượng bảng và số dòng một số bảng quan trọng. Dấu vân tay metadata `8c139c67651516d10fc7793c7184c293` so sánh 885 cột cũ với snapshot được kiểm tra; fingerprint lịch sử `fe3825ab844b38220f76e21c832ced17` so sánh tên/checksum của 37 migration. Các fingerprint là dấu hiệu thay đổi metadata, không chứng minh tính toàn vẹn mọi index, ACL hoặc dữ liệu. Mục `XAC_NHAN_THU_CONG` yêu cầu tự đối chiếu project; `DOI_CHIEU_BACKUP`/`DOI_CHIEU_TRUOC_SAU` yêu cầu ghi lại để so sánh; mọi mục khác phải `OK`. Nếu có `DUNG` hoặc báo lỗi, không chạy 02.
2. `02_update_product_and_quotation.sql` là transaction duy nhất có thay đổi: preflight kiểm tra điều kiện; `SET LOCAL lock_timeout = '5s'` và `statement_timeout = '60s'`; sau đó chỉ chạy hai `ALTER TABLE ... ADD COLUMN` và `CREATE UNIQUE INDEX` tương đương migration `20261210120000_product_planning_config` (các tên bảng thêm schema `public`). Không sửa `_prisma_migrations`. Nếu lỗi, chạy `ROLLBACK` trong cùng phiên nếu transaction còn mở và chạy lại 01 để kiểm tra; không sửa chữa thủ công hoặc chạy lại mù. Nếu bất kỳ cột/index đã tồn tại, script chủ động dừng, không dùng `IF NOT EXISTS` để che giấu trạng thái một phần.
3. `03_check_after.sql` chỉ đọc, kiểm tra đủ năm cột, kiểu, nullability, default, index unique BTREE đúng thứ tự, không INCLUDE/predicate/expression, sort, opclass và collation mặc định, hợp lệ/sẵn sàng, cấu trúc ledger, số lượng cột cũ và 37 migration đã xác nhận. `CHUA_GHI_NHAN` là trạng thái bình thường sau chạy SQL Editor, vì SQL không thay đổi lịch sử Prisma. `DUNG` nghĩa là dừng xử lý và đối chiếu. Hai mục `DOI_CHIEU_*` cần xem thủ công; số dòng có thể đổi do hoạt động bình thường nên không mặc định coi chênh lệch là mất dữ liệu.

Cả ba file dùng fingerprint cố định của snapshot ngày 12/12/2026. Nếu bất kỳ thay đổi schema hợp lệ nào xảy ra sau snapshot thì kiểm tra sẽ dừng và phải kiểm tra/cập nhật phương án, không sửa fingerprint để bỏ qua. Script không kiểm tra toàn bộ policy, ACL, nội dung tất cả bảng hay file Storage trong lúc chạy. Cần backup mới nhất và kiểm tra project/điều kiện vận hành trước khi sử dụng. Database production có thể vẫn nhận ghi trong khi SQL được chạy.

### Cột và index

| Đối tượng | Kiểu / default / NULL | Vai trò, mức cần thiết và khả năng tái sử dụng |
|---|---|---|
| `products.isComparable` | `BOOLEAN NOT NULL DEFAULT true` | Cờ cho phép sản phẩm tham gia so sánh. Bắt buộc về cấu trúc đối với code hiện tại; dữ liệu cũ nhận true, còn eligibility vẫn phụ thuộc danh mục/trạng thái. Trạng thái bán hiện có không biểu diễn được lựa chọn độc lập này. |
| `products.materialCalculatorEnabled` | `BOOLEAN NOT NULL DEFAULT false` | Bật công cụ tính vật liệu cho sản phẩm, không bắt buộc sofa/bàn ghế phải có tính toán. Code hiện tại dùng riêng cờ này để có thể tắt mà vẫn giữ cấu hình. |
| `products.materialCalculatorConfig` | `JSONB NULL DEFAULT NULL` | Phương pháp, đơn vị, độ phủ, hao hụt và số lớp phục vụ máy tính và dự toán. Chỉ cần cấu hình hợp lệ khi bật tính toán. `unit` đã tồn tại ở Product nhưng hiện JSON lặp lại và backend kiểm tra khớp; thông số kỹ thuật dạng text không thay thế an toàn các giá trị có cấu trúc. |
| `quotation_requests.request_key` | `TEXT NULL DEFAULT NULL` | Khóa idempotency tùy chọn do luồng dự toán gửi khi yêu cầu báo giá; code cho phép request cũ không có key. ID báo giá được server cấp không thay thế được khóa retry từ client. |
| `quotation_requests.request_hash` | `TEXT NULL DEFAULT NULL` | Hash dữ liệu request đi cùng key, để phân biệt retry đúng dữ liệu với việc tái dùng key cho nội dung khác. Nullable cho request cũ; snapshot sản phẩm đã chuẩn hóa không nhất thiết tái tạo đúng payload gốc. |
| `quotation_requests_customer_id_request_key_key` | `UNIQUE BTREE (customer_id, request_key)`, mặc định NULL phân biệt | Ngăn trùng khóa cho cùng khách hàng; nhiều request cũ với NULL vẫn được phép. Cần cho đảm bảo retry đồng thời của code hiện tại. |

Dù nhiều giá trị nullable/tuỳ chọn về nghiệp vụ, code/schema backend mới hiện truy cập các cột, vì vậy cần có đủ cấu trúc trước khi chạy backend mới. Phiếu A4/K80/K58 và so sánh/dự toán không tạo bảng riêng; in tái sử dụng snapshot đơn hàng.

### Kiểm thử và rủi ro

Đã thực hiện SQL trên PostgreSQL 17 cô lập khôi phục từ backup: 01 đạt, 02 commit, 03 xác nhận năm cột/index, lịch sử `CHUA_GHI_NHAN`; 87/87 bảng giữ nguyên hash nội dung cột cũ (bỏ qua 5 cột thêm và bản ghi lịch sử thử nghiệm). Chạy lại 02 và trạng thái đã có một phần đều bị từ chối. Mô phỏng lỗi sau hai ALTER: transaction rollback không để lại cột/index. Giữ khóa độc quyền trên bảng: 02 dừng vì lock timeout sau khoảng 5 giây, không tạo cột. Tạo thử index sai thứ tự sắp xếp trên clone khiến 03 trả DUNG. Trên clone, chỉ sau khi 03 thành công đã thử `prisma migrate resolve --applied` và status/schema diff báo đồng bộ; **không thực hiện resolve hay deploy trên production**.

`ALTER TABLE` lấy khóa `ACCESS EXCLUSIVE`; tạo unique index bình thường có thể chặn ghi báo giá cho đến commit. `lock_timeout` giới hạn thời gian chờ từng lock chứ không giới hạn toàn bộ thời gian giữ lock; `statement_timeout` là từng câu lệnh. Nên chọn cửa sổ ít tải, theo dõi lỗi/lock, có người xử lý rollback và backup. Nếu số liệu hoặc fingerprint khác, dừng để đối chiếu; không bỏ các guard.

### Prisma schema và backend

Đã bổ sung khai báo các bảng ledger hiện có dưới `@@ignore` để không tạo workflow kho mới, giữ cột `orders.idempotency_key`, index role hiện có và các cột quantity `DECIMAL(18,3)`. Trên clone sau SQL, `prisma migrate diff` với schema hiện tại trả `No difference detected`. Tránh phương án `@ignore` trên trường unique vì Prisma 7.10.1 làm yếu kiểu `OrderWhereUniqueInput`; thay vào đó Client biểu diễn trường lịch sử và `PrismaService` global-omit nó khỏi kết quả thông thường. Kiểm thử xác nhận trường không xuất hiện trong truy vấn đơn trực tiếp, include và transaction; TypeScript vẫn từ chối `where: {}`. Cần tiếp tục lưu ý một truy vấn tương lai chọn tường minh trường này có thể vượt global omit; không chọn nó trong API. Client đã generate và backend đã build cục bộ để kiểm thử, nhưng tiến trình cổng 3000 chưa khởi động lại; sẽ generate/build lại sau khi cấu trúc production đã xác minh.

Kiểm thử hiện tại: frontend 145 test, backend 114 unit test và 5 test HTTP/PostgreSQL cô lập đạt; frontend build/typecheck và backend build đạt. Lint toàn frontend còn 3 lỗi; toàn backend 458 lỗi/5 cảnh báo, chủ yếu ngoài phạm vi thay đổi. Lint riêng DTO/service/test sản phẩm đạt; các file order/prisma có lỗi lint tồn tại sẵn. Không tuyên bố kiểm thử thao tác lưu trên production hoặc browser sau cập nhật.

### Backup/PITR và khôi phục

**Thông tin mới từ người dùng:** Dashboard project `cmid-web`, nhánh `main`, môi trường PRODUCTION, gói Free hiển thị không có Scheduled Backups và không hỗ trợ PITR. Đây là kết quả người dùng tự kiểm tra; không yêu cầu thay đổi gói dịch vụ.

Đã kiểm tra lại lúc 16:21 ICT ngày 12/12/2026: dump có SHA-256 khớp, cả 291 tệp Storage khớp SHA-256/size với manifest. Dump được tạo lúc 15:37:40 ICT, trước thời điểm kiểm tra khoảng 44 phút. Vì website vẫn có thể ghi dữ liệu và chưa có PITR, không thể cam kết bản sao đủ mới để khôi phục các thay đổi phát sinh sau 15:37; đối chiếu 01 với snapshot và xác định mức mất dữ liệu có thể chấp nhận trước 02. Nếu cần bảo toàn cả thay đổi mới hơn, phải tạo và kiểm thử bản backup mới trước khi chạy; không thay đổi gói Supabase. Bản cũ không tự lưu mật khẩu PostgreSQL, khóa Vault do Supabase quản lý, secret/API key hay toàn bộ cấu hình nền tảng.

Bản backup cục bộ gần nhất đã kiểm tra ngày 12/12/2026 lúc 15:37 ICT: dump PostgreSQL 17.12 checksum và 291 tệp Storage được mô tả ở mục sau. Đã kiểm tra lại checksum dump; dữ liệu có thể đã thay đổi sau snapshot, nên cần backup mới nhất ngay trước khi chạy 02. Không có quyền truy cập Dashboard/Management API trong phiên này; người dùng đã xác nhận trực tiếp trên Dashboard rằng gói Free không có Scheduled Backups hoặc PITR như ghi phía trên. Không thay đổi gói dịch vụ. Dump không đảm bảo phục hồi khóa Vault quản lý bởi Supabase, secret/API keys, Auth provider, cấu hình platform hoặc phiên bản file Storage; role global dump không chứa mật khẩu. Cần phương án backup platform cho các thành phần đó.

Sau khi người dùng thực sự chạy SQL và cung cấp kết quả 01/03, kiểm tra lại độc lập chính xác toàn bộ năm cột, default/nullability, index, fingerprint, lịch sử và dữ liệu liên quan. Chỉ sau đó mới xem xét `prisma migrate resolve --applied`; chưa sử dụng trên production, không sửa trực tiếp `_prisma_migrations`. TLS trực tiếp của Prisma Schema Engine trên macOS vẫn lỗi P1011. `scripts/prisma-verified-status.cjs` chỉ cho phép status qua tunnel loopback với CA và hostname được xác minh; không hỗ trợ resolve/deploy. Nếu chưa có cách resolve an toàn, lịch sử migration vẫn chưa đồng bộ và không chạy `migrate deploy`. Chỉ sau khi schema/lịch sử an toàn mới generate/build, khởi động backend cổng 3000 và kiểm tra lưu sản phẩm thực tế; chưa deploy frontend/backend production.


## Cập nhật kiểm tra an toàn ngày 12/12/2026

**Chưa đủ điều kiện đề xuất migration production và chưa xin xác nhận cuối cùng.** Database production chưa bị thay đổi; backend đang phục vụ cổng 3000 chưa bị dừng hoặc khởi động lại. Nội dung từ mục “Lỗi và nguyên nhân” trở xuống ghi lại kết quả của lượt kiểm tra trước; các nhận định thiếu migration và chưa sao lưu tại đó được thay thế bởi kết quả cập nhật dưới đây.

### Sao lưu và khôi phục

- Đã dùng PostgreSQL `pg_dump`/`pg_restore` 17.12 cho server PostgreSQL 17.6. Bản dump custom đầy đủ database được tạo từ transaction `REPEATABLE READ READ ONLY` và cùng snapshot với bảng kiểm đếm; SHA-256 dump: `df0bb8029b460cf51dc57dfead18a0e5bd1315573a9750ff6adcdf1d48241acf`. Thư mục lưu: `~/Library/Application Support/CMID/secure-backups/supabase-2026-12-12T08-37-27-657Z/`. Thư mục có mode `700`, file nhạy cảm mode `600`; FileVault của máy đang bật. Đây là dữ liệu nhạy cảm, không đưa vào Git hoặc chia sẻ công khai.
- Khôi phục toàn bộ vào PostgreSQL 17 cô lập sau khi cài extension `supabase_vault` đúng phiên bản 0.3.1. Cả 87 bảng thuộc `public`, `auth`, `storage`, `realtime`, `vault` khớp số dòng với snapshot, và hash nội dung từng bảng khớp nguồn tại lần đối chiếu sau sao lưu. Ràng buộc `realtime.messages_payload_exclusive` chưa validate ở bản khôi phục cũng ở trạng thái chưa validate trên nguồn, không phải phát sinh từ restore.
- Tạo thêm bản dump role toàn cục **không chứa mật khẩu**. Đã dựng lại role trên một PostgreSQL cô lập khác, khôi phục ownership/ACL và so sánh: 87/87 bảng khớp owner và quyền bảng; 14/14 role và 24/24 membership khớp thuộc tính/membership được kiểm tra. Trong bản phục hồi thử, grantor của các membership được thay bằng tài khoản khôi phục để phù hợp quyền PostgreSQL cục bộ; mật khẩu role PostgreSQL và cấu hình/secret do nền tảng quản lý không được khôi phục hoặc xác minh. Quyền ứng dụng trong các bảng roles, permissions và role_permissions nằm trong 87 bảng đã kiểm tra.
- Sao lưu riêng 291 đối tượng Supabase Storage, tổng 687.392.782 byte, do `pg_dump` chỉ lưu metadata. Các đối tượng khớp kích thước và ETag của snapshot; 268 ETag là MD5 và đã khớp nội dung, 23 ETag không phải MD5 được đối chiếu theo ETag và kích thước. Sau tải xuống, metadata hiện tại của cả 291 đối tượng vẫn khớp snapshot. Sao chép thử sang thư mục cô lập và xác minh SHA-256: 291/291 tệp khớp. Chưa thử khôi phục các tệp lên một project Supabase độc lập, chưa xác minh version cũ đã xóa hay chính sách lưu trữ ngoài snapshot.
- Bản dump SQL và tệp Storage là bản sao dữ liệu ứng dụng, **không chứng minh khôi phục đầy đủ Supabase platform**: khóa quản lý Vault, cấu hình Auth/SSO, API secrets, hạ tầng, versions Storage và các thành phần ngoài database có thể cần backup/PITR và quy trình của Supabase. `vault.secrets` có 0 dòng tại snapshot. Cần xác nhận kế hoạch khôi phục platform trước khi coi backup là phương án disaster recovery đầy đủ.

### Migration tồn kho đã khôi phục

Tìm thấy trong lịch sử phiên Codex ngày 18/10/2026, gồm nội dung tạo ban đầu và bốn lần chỉnh sửa. Bản cuối có SHA-256 `55f6833341a4e6136b8c0af048b6cf4d993b1b3c1e9f9a5de0b0675693df5dd2`, **khớp chính xác** `_prisma_migrations.checksum`. Đã khôi phục nguyên văn vào `apps/backend/prisma/migrations/20261018100000_add_manual_inventory_ledger/migration.sql`. Không sửa lịch sử hay checksum trên database. Các nhánh/reflog, stash, 262 dangling blob cục bộ, hai kho GitHub và các ZIP đã kiểm tra không cho bản trùng; Time Machine không có destination được cấu hình. Các báo cáo ngày 17–18/10 cho bối cảnh tồn kho; lịch sử Codex cung cấp SQL khớp checksum.

Migration lịch sử đã áp dụng từ 18/10/2026 và không được chạy lại trên production. Nó từng tạo bốn bảng ledger tồn kho, enum và các quan hệ/index, nhập tồn cũ, thêm `orders.idempotency_key`, và nâng số lượng ở ba bảng chi tiết lên `DECIMAL(18,3)`. Trên bản snapshot có 84 dòng `inventory_balances`; ba bảng ledger còn lại không có dòng. Ba cột quantity trên database đều là `DECIMAL(18,3)`; dữ liệu đang có không có số lẻ ở chữ số thứ ba. Không dùng việc đó để suy đoán rằng có thể thu hẹp kiểu dữ liệu.

### Schema và Prisma

Sau phục hồi file, `prisma migrate status` đọc qua tunnel TLS xác minh chỉ báo duy nhất `20261210120000_product_planning_config` đang chờ. Bản clone production đã áp dụng migration này bằng Prisma và khi lặp lại `migrate deploy` báo không còn migration chờ; sau đó khi có file lịch sử gốc, `migrate status` trên clone báo khớp. Thử toàn bộ 38 migration từ đầu trên một database cục bộ trống cũng thành công. Không chạy `migrate resolve`.

Có **schema drift quan trọng**: schema ứng dụng hiện chưa khai báo bốn bảng ledger, `orders.idempotency_key`, index `users_role_id_idx`, và vẫn khai báo ba quantity `DECIMAL(15,2)`. `prisma migrate diff` từ database sang schema hiện tại đề xuất xóa bốn bảng, xóa cột/index và thu hẹp kiểu số. Chỉ chạy diff ở chế độ đọc trên bản clone; tuyệt đối không chạy SQL diff đó. Migration đang chờ thực tế là additive và không chứa những lệnh xóa này, nhưng drift cần giải pháp riêng trước khi coi schema và hệ thống đã đồng bộ hoàn toàn.

Đã thử một phương án schema cục bộ bảo tồn các bảng bằng `@@ignore`, giữ ba quantity `DECIMAL(18,3)`, và đánh dấu trường lịch sử `@ignore`; diff trên clone rỗng. Tuy nhiên Prisma Client 7.10.1 vẫn đưa unique field bị ignore vào kiểu `OrderWhereUniqueInput`, làm TypeScript chấp nhận `where: {}`; schema hiện tại từ chối trường hợp đó. Để không làm yếu kiểm tra kiểu và tránh ảnh hưởng luồng đơn hàng, phương án thử đã bị loại và **không được áp dụng vào schema dự án**. Cần thiết kế, thử nghiệm và rà soát giải pháp bảo vệ schema cũ mà không thay đổi hợp đồng Client hoặc làm lộ idempotency key.

Prisma Schema Engine mặc định trên macOS trả `P1011: certificate was not trusted` với CA Supabase được chỉ định. OpenSSL và `pg` xác minh đúng CA lẫn hostname. Dùng URL gốc với `sslmode=verify-full` khiến engine đọc được lịch sử nhưng kiểm thử CA không tồn tại vẫn kết nối, nên không coi đó là xác minh TLS an toàn. Đã tạo `apps/backend/scripts/prisma-verified-status.cjs`: chỉ cho phép lệnh **đọc** `migrate status`, Prisma nối tới loopback, tunnel xác thực CA và hostname tới Supabase. CA đúng đọc được lịch sử; CA sai bị từ chối. Đây là biện pháp kiểm tra có kiểm soát, **không phải sửa triệt để native Schema Engine** và chưa phải công cụ triển khai migration. Không hạ chuẩn TLS.

### Kiểm thử migration và backend trên bản sao

Trên bản production đã khôi phục và cách ly: áp dụng migration additive, kiểm tra 87/87 bảng giữ nguyên nội dung các cột cũ; 70/70 sản phẩm cũ nhận default mong muốn. Bản diff tham chiếu bảo tồn ledger chỉ chứa ba cột sản phẩm, hai cột báo giá và index unique. Kiểm thử backend mới qua HTTP/PostgreSQL trên clone: 4 test đạt, bao gồm tạo/cập nhật/đọc lại sản phẩm, so sánh, cấu hình vật liệu, null, sai kiểu, xác thực và tạo/đọc lại yêu cầu báo giá; gửi lại request key chỉ tạo một yêu cầu, payload khác trả 409. Backend cũ đã thử đọc/tạo/cập nhật trên database cô lập sau migration như ghi ở phần trước. Frontend 145 test và backend 114 unit test đã đạt ở lượt trước; chưa có kiểm tra end-to-end trên website production.

### Còn chặn trước khi đề xuất production

1. Hoàn thiện giải pháp schema drift mà không làm yếu `OrderWhereUniqueInput`, không lộ dữ liệu và không tạo lệnh phá hủy; build/generate/test lại toàn bộ.
2. Xử lý dứt điểm hoặc có giải pháp vận hành Prisma deploy với TLS được kiểm thử tương đương và được rà soát; script đã được mở rộng có kiểm soát để xác minh và resolve riêng migration này; native engine trực tiếp vẫn lỗi P1011.
3. Xác minh sao lưu/khôi phục đầy đủ các phần Supabase do nền tảng quản lý, kể cả bí mật và cấu hình ngoài dump; bản sao hiện tại không thay thế cam kết PITR/backup platform.
4. Kiểm tra lại lịch sử, schema, dữ liệu và điều kiện lock ngay trước phát hành; các kết quả snapshot này có thể thay đổi khi website đang chạy. Sau khi đủ điều kiện, trình bày phương án cuối cùng và xin xác nhận riêng. Khi được duyệt, tạo backup mới nhất rồi mới thực hiện các bước production đã thống nhất.


Ngày: 12/12/2026. Trạng thái: **đã kiểm thử sửa mã nguồn trên PostgreSQL cô lập; chưa thay đổi Supabase và chưa xác minh lưu thành công trên môi trường đang dùng**.

## Lỗi và nguyên nhân

Ảnh lỗi báo ba trường `isComparable`, `materialCalculatorEnabled`, `materialCalculatorConfig` bị từ chối với thông báo `property … should not exist`. Frontend luôn đưa chúng vào POST `/api/products`; backend dùng `ValidationPipe` với `transform`, `whitelist` và `forbidNonWhitelisted`.

Cổng 3000 đang do PID 95871 phục vụ: `node --enable-source-maps /Users/leminhhuy/Dev/cmid/apps/backend/dist/main`, thư mục làm việc `apps/backend`, khởi động 05/12/2026. Tiến trình được nạp trước khi các thay đổi hiện tại được bổ sung. Tệp `dist` trên đĩa sau build có trường mới nhưng tiến trình cũ không tự nạp lại tệp đó. Frontend development dùng `http://localhost:3000/api`; `.env.local` không ghi đè URL. Không thể lấy Network request thực tế từ phiên trình duyệt trong lần kiểm tra này. Theo source, ví dụ payload rút gọn tại thời điểm gửi là:

```json
{"sku":"repro","name":"Test","slug":"repro","saleType":"DIRECT_ORDER","status":"ACTIVE","images":[],"models3D":[],"isComparable":true,"materialCalculatorEnabled":false,"materialCalculatorConfig":null}
```

Trên backend cũ dựng từ commit `ece1b33` và chạy với database cô lập, request có xác thực tương đương đã tái hiện HTTP 400:

```json
{"message":["property isComparable should not exist","property materialCalculatorEnabled should not exist","property materialCalculatorConfig should not exist"],"error":"Bad Request","statusCode":400}
```

Kết quả này khớp chính xác lỗi trong ảnh. Backend cũ đang chạy trên cổng 3000 chưa được thay thế, vì database mà nó dùng còn thiếu schema mới.

## Database và phạm vi ảnh hưởng

`DATABASE_URL` và `DIRECT_URL` trong cấu hình local cùng host/database/user, dùng Supabase PostgreSQL 17.6. API Render `https://cmidweb.onrender.com/api/products` trả 63 sản phẩm; cả 63 khớp ID, SKU, slug, tên và thời điểm cập nhật với dữ liệu trong database local đang trỏ tới. Đây là bằng chứng rất mạnh rằng database được dùng chung với website đã triển khai, nhưng không thể xác nhận tuyệt đối vì không có quyền đọc cấu hình bí mật của Render. Phải xử lý nó như production.

Kiểm tra chỉ đọc cho thấy bảng `products` thiếu `isComparable`, `materialCalculatorEnabled`, `materialCalculatorConfig`; bảng `quotation_requests` thiếu `request_key`, `request_hash`; index `quotation_requests_customer_id_request_key_key` chưa có. Database có 70 sản phẩm và 1 yêu cầu báo giá tại thời điểm kiểm tra. Không có migration đang dang dở. Migration local chưa áp dụng là `20261210120000_product_planning_config`.

Tại lần kiểm tra trước, migration `20261018100000_add_manual_inventory_ledger` đã áp dụng trên database nhưng thiếu trong workspace. Tệp gốc hiện đã được khôi phục và khớp checksum như phần cập nhật phía trên. Các migration đã áp dụng mà có file tương ứng đều khớp checksum.

Prisma `migrate status` trực tiếp hiện trả `P1011: certificate was not trusted`; `pg` và tunnel kiểm tra riêng xác minh TLS thành công. Tunnel hiện chỉ hỗ trợ status; chưa thể coi đường triển khai Prisma đã sẵn sàng. Không bỏ xác minh TLS.

## SQL migration chờ duyệt

File `apps/backend/prisma/migrations/20261210120000_product_planning_config/migration.sql` bổ sung:

1. `products.isComparable BOOLEAN NOT NULL DEFAULT true`.
2. `products.materialCalculatorEnabled BOOLEAN NOT NULL DEFAULT false`.
3. `products.materialCalculatorConfig JSONB`, cho phép NULL.
4. `quotation_requests.request_key TEXT` và `request_hash TEXT`, đều cho phép NULL.
5. Index unique trên `(customer_id, request_key)`.

Không có `DROP`, `DELETE`, `TRUNCATE`, đổi tên hay sửa giá trị cột hiện có. Các dòng cũ nhận hai default và ba NULL; PostgreSQL cho phép nhiều NULL trong unique index. Dù chỉ bổ sung, `ALTER TABLE` và tạo index vẫn cần khóa và có thể gây chờ request; không thể cam kết không có gián đoạn. Không thể kết luận an toàn tuyệt đối chỉ từ SQL và dữ liệu test. Migration bao gồm thay đổi báo giá ngoài ba trường sản phẩm; cần duyệt toàn bộ migration, không chỉ phần sản phẩm.

## Công việc mã nguồn

- `apps/backend/src/products/dto/save-product.dto.ts`: thêm validation lồng cho cấu hình tính vật liệu (phương pháp, đơn vị, độ phủ, hao hụt và số lớp); không tắt whitelist.
- `apps/backend/src/products/products.service.ts`: chuyển `materialCalculatorConfig: null` thành `Prisma.DbNull`, xử lý xóa cấu hình JSON rõ ràng; tiếp tục giữ validation đối chiếu đơn vị và số lớp khi bật tính toán.
- `apps/backend/test/product-save-postgres.e2e-spec.ts`: kiểm thử HTTP với xác thực/RBAC và PostgreSQL thật, chỉ chấp nhận URL localhost với tên database kiểm thử riêng.
- Các trường frontend, schema Prisma, service và migration liên quan vốn đã có thay đổi trong workspace trước lượt này; không tạo migration bổ sung và không xóa các thay đổi đó.

## Kiểm thử cô lập

Tạo PostgreSQL cục bộ riêng trên `127.0.0.1:55432`, database `cmid_product_before_test` và `cmid_product_save_test`. Áp dụng lịch sử cũ, tạo sẵn sản phẩm và yêu cầu báo giá mẫu, rồi áp dụng migration mới. Các trường cũ của cả hai bản ghi được so sánh trước/sau và khớp; các trường mới có đúng default/NULL. Database cô lập không phải bản sao Supabase, nên không chứng minh được mọi trường hợp trên dữ liệu thật.

Backend cũ ở commit `ece1b33` chạy trên schema sau migration: GET danh sách 200, tạo sản phẩm nhận đúng default, cập nhật sản phẩm không ghi đè ba trường mới. Đây là kiểm thử khả năng tương thích mẫu, không chứng minh mọi luồng của backend triển khai. Backend cũ vẫn từ chối payload mới cho đến khi được cập nhật.

Kiểm thử backend mới qua HTTP + PostgreSQL cục bộ: 3 test đạt, gồm tạo và đọc lại sản phẩm đầy đủ ba trường, ảnh, 3D, đơn vị và thông số; so sánh sản phẩm; cập nhật rồi đọc trực tiếp database và API; chuyển cấu hình về NULL; tạo/cập nhật kiểu payload cũ/một phần; từ chối cấu hình sai và trường thừa; không đăng nhập trả 401. `NODE_OPTIONS=--experimental-vm-modules` là cần thiết cho Prisma/Jest trong môi trường này.

Bộ frontend hiện có 43 tệp/145 test đạt, gồm so sánh, tính vật liệu, dự toán, giỏ, sản phẩm và liên quan. Backend 25 suite/114 unit test đạt. Build frontend và backend đạt; frontend test typecheck đạt. Backend e2e thông thường 1 suite/17 test đạt, các suite cần database khác bị bỏ qua. Không coi test bị bỏ qua hoặc chưa thực hiện là đã kiểm chứng. Lint các file backend liên quan đạt. Lint toàn frontend còn 3 lỗi trong các tệp khác; lint toàn backend có nhiều lỗi sẵn có, kết quả chạy trước khi format test mới là 506 lỗi và 5 cảnh báo. Chưa kiểm thử trình duyệt thật, Network của phiên người dùng, tạo/cập nhật qua UI trên database đang dùng, hoặc đầy đủ hồi quy production.

## Phương án sao lưu và áp dụng — chưa thực hiện

1. Xác nhận với chủ hệ thống chính xác project/database Supabase đang nối với Render, môi trường, người chịu trách nhiệm, cửa sổ bảo trì và quyền triển khai. Lấy migration tồn kho thất lạc từ đúng bản phát hành; đối chiếu checksum và schema, không giả định có thể bỏ qua.
2. Xác nhận đã có bản sao lưu/PITR Supabase còn sử dụng được, thời điểm khôi phục, phạm vi bao gồm dữ liệu ứng dụng và thành phần liên quan, cùng thời gian khôi phục dự kiến. Thử khôi phục vào project/database cô lập và kiểm tra dữ liệu, không ghi đè production. Nếu dùng `pg_dump`, cần `pg_dump` 17 hoặc mới hơn vì server là PostgreSQL 17.6; máy hiện có 16.14. Cần lưu backup mã hóa, kiểm soát quyền truy cập và kiểm tra restore. `pg_dump` chỉ là bản sao bổ sung phù hợp phạm vi đã chọn, không mặc định thay thế sao lưu toàn bộ Supabase.
3. Giải quyết lỗi Prisma schema engine, chạy `migrate status` thành công với `DIRECT_URL` đúng và TLS được xác minh. Đối chiếu lại toàn bộ lịch sử và schema ngay trước khi áp dụng. Rà soát quyền DB, tài nguyên, lock và chuẩn bị giám sát; xác định nhóm xử lý nếu xảy ra lỗi. Không sửa lịch sử migration thủ công để vượt lỗi.
4. Chỉ sau khi người dùng xác nhận, có backup/restore được kiểm tra và giải quyết các điểm trên: chạy `prisma migrate deploy` đúng database, một lần, trong cửa sổ đã thống nhất; kiểm tra migration history, cột, index và dữ liệu trước/sau. Không dùng `migrate reset`, `db push`, SQL phá hủy hay xóa dữ liệu.
5. Generate Prisma Client, build và khởi động backend đúng phiên bản trỏ đúng database. Kiểm tra API, tạo/cập nhật sản phẩm thử có kiểm soát, đọc lại dữ liệu, so sánh, tính vật liệu, dự toán và các luồng liên quan; sau đó mới đồng bộ frontend mới. Không tự deploy Render/Vercel nếu chưa được ủy quyền cho hành động đó.
6. Nếu migration thất bại: dừng phát hành, ghi lại lỗi và trạng thái migration, giữ backend cũ nếu còn tương thích; đánh giá dữ liệu trước khi dùng quy trình khôi phục được phê duyệt. Không tự chạy rollback phá hủy hay ghi đè database production. Nếu phải khôi phục, xác minh bản backup trên môi trường cô lập và thực hiện theo kế hoạch đã duyệt.

## Kết luận và hạn chế

Nguyên nhân lỗi validation đã được tái hiện; bản sửa mã nguồn và migration được thử thành công trên môi trường cô lập. **Lỗi trên môi trường đang sử dụng chưa được sửa và chưa thể kết luận lưu thực tế thành công**. Chưa thay đổi Supabase, deploy website hay khởi động lại tiến trình cổng 3000. Chờ xác nhận sau khi chủ hệ thống xem phương án; trước khi áp dụng vẫn phải xử lý các điểm chặn về migration thất lạc, Prisma CLI và backup.
