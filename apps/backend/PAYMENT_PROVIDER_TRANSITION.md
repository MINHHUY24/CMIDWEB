# CMID — chuyển đổi SePay và cấu hình thanh toán

Ngày: 12/12/2026. Trạng thái mới nhất: **người dùng đã áp dụng SQL đúng Supabase; migration đã được ghi nhận bằng Prisma; Backend localhost đã build và khởi động lại, API cấu hình hoạt động**. Chưa deploy Render/Vercel. Việc bật VietQR SePay dùng chung còn phụ thuộc Backend Render giai đoạn 2 và webhook có bằng chứng khóa hiện tại; xem phần cập nhật cuối tài liệu.

## Nguyên nhân và kết quả thay đổi

Checkout trước đây bị chặn tại `OrdersService.createCheckoutOrder()` bởi `isCassoLive()`. Bước hoàn thành đơn chuyển khoản cũng chỉ chấp nhận bằng chứng Casso. Bản webhook SePay trước đó chỉ lưu biên nhận nên HTTP 200 chưa thể mở khóa hoặc xác nhận tiền.

Bản này dùng một cấu hình Backend cho đơn mới, gồm `provider: SEPAY | CASSO | MANUAL`, bật/tắt VietQR, bật/tắt COD, mã BIN, ngân hàng, tài khoản và chủ tài khoản. Cấu hình được lưu trong `site_settings.payment_config`, có kiểm tra quyền `settings.manage`, validation và Audit Log trong cùng transaction với việc lưu. Secret chỉ lấy từ biến môi trường Backend; API chỉ trả cờ đã cấu hình, không trả giá trị hoặc fingerprint của secret.

Khi cấu hình mới chưa tồn tại, Backend giữ mặc định tương thích: provider CASSO, chuyển khoản phụ thuộc cấu hình Casso hiện hữu, COD được bật. Migration không tự chọn SePay hoặc kích hoạt chuyển khoản.

## Đối soát và an toàn tồn kho

- Mỗi đơn mới có một payment intent với provider cụ thể. Mã, tài khoản, chủ tài khoản, ngân hàng/BIN và cấu hình liên quan được chốt trong `payment_transactions` khi tạo đơn. Đổi provider hoặc tài khoản chỉ ảnh hưởng đơn mới.
- SePay tạo mã `SEVQR` + 18 ký tự hex ngẫu nhiên, QR đúng tổng tiền đã tính ở Backend. Tiền tố này đáp ứng yêu cầu VietinBank cá nhân theo [hướng dẫn SePay](https://developer.sepay.vn/vi/tien-ich-khac/tao-qr-code).
- Dùng guard HMAC-SHA256/body gốc/timestamp đã có, đối chiếu thêm tiền vào, tài khoản, ngân hàng, mã duy nhất, số tiền chính xác, thời gian giao dịch, hạn thanh toán và reservation hợp lệ. `payload.code`, nếu có, phải khớp mã duy nhất trong nội dung chuyển khoản. [Quy tắc chữ ký chính thức](https://developer.sepay.vn/vi/sepay-webhooks/xac-thuc).
- SePay và Casso gọi chung `reconcileBankTransfer()`, dùng đúng `consumeLocalReservation()` hiện có. Biên nhận, khóa chống trùng, trừ kho, trạng thái payment/order và lịch sử trạng thái cùng commit hoặc rollback. Savepoint bảo đảm một lỗi tồn kho không để lại cập nhật kho từng phần hoặc chiếm mã tham chiếu ngân hàng.
- Giữ cơ chế khóa order/reservation/products hiện tại. Không sửa file trong `src/warehouse`, không kích hoạt ledger cũ, không xây dựng kho song song.
- Webhook SePay trùng dùng cùng transaction ID và cùng fingerprint, khóa row biên nhận và không trừ kho lại. Cùng ID nhưng dữ liệu khác bị trả 409.
- Chống trùng giữa hai nhà cung cấp bằng dấu nhận `bank.transfer.claimed` có primary key xác định từ ngân hàng/tài khoản/mã tham chiếu trong **audit_logs hiện có**. Một mã tham chiếu ngân hàng không được xác nhận hai đơn dù hai provider dùng ID riêng. Đồng thời kiểm tra lịch sử Casso đã PAID trước khi cơ chế dấu nhận này tồn tại; không sửa/backfill lịch sử đó. Nội dung chứa hai mã thanh toán Casso/SePay bị giữ để đối soát.
- Đơn tự động mới thiếu mã tham chiếu ngân hàng ổn định được ghi `BANK_REFERENCE_REQUIRED` để nhân viên đối soát, không tự xác nhận. SePay cho phép trường reference rỗng trong payload; vì vậy đây là điều kiện an toàn của CMID, không phải lỗi HMAC. Với VietinBank cần kiểm tra giao dịch thật có referenceCode. Đơn Casso cũ không có snapshot vẫn giữ quy tắc tương thích cũ.
- HTTP 200 nghĩa webhook đã được xử lý/lưu; chỉ outcome `PAID` sau toàn bộ đối chiếu mới cập nhật thanh toán. ID mẫu 0 không xác nhận tiền. Các outcome `UNDERPAID`, `OVERPAID`, `WRONG_RECIPIENT`, `INVALID_PAYMENT_CODE`, `EXPIRED`, `BANK_TRANSACTION_ALREADY_USED`… giữ bằng chứng để đối soát, không trừ kho.
- Hoàn thành đơn chuyển khoản kiểm tra bằng chứng phù hợp provider: Casso event PAID, SePay receipt PAID, hoặc xác nhận thực thu thủ công có Audit Log và payment receipt. Không trừ kho lần nữa ở bước giao hàng/hoàn thành. COD vẫn trừ ở xuất giao và yêu cầu xác nhận đã thu tiền khi hoàn thành.

Không ghi đè secret, tài khoản hoặc mã của các đơn đang chờ. Việc tắt phương thức chỉ chặn tạo đơn mới; không vô hiệu hóa một QR đang chờ hợp lệ. Idempotent retry trả đúng đơn cũ, không tạo thêm đơn.

## Admin và Checkout

Nhóm **Admin → Cấu hình hệ thống → Thanh toán và đối soát** được thêm vào màn hình hiện có, không tạo trang cấu hình trùng. Có chọn provider, hai công tắc độc lập, thông tin ngân hàng, tiền tố, URL/copy, loại xác thực, trạng thái secret, thời điểm webhook hợp lệ/gửi thử nhận diện được/thanh toán đã xác minh, kiểm tra kết nối và lưu. Có thể tắt VietQR và dùng COD dù chưa có thông tin tài khoản.

API:

| Endpoint                                  | Quyền / mục đích                                             |
| ----------------------------------------- | ------------------------------------------------------------ |
| GET `/api/site-settings/payments/methods` | Công khai; chỉ trả phương thức khả dụng và lý do trung tính  |
| GET `/api/site-settings/payments`         | `settings.manage`; cấu hình và trạng thái quan sát được      |
| PATCH `/api/site-settings/payments`       | `settings.manage`; lưu cấu hình + Audit Log nguyên tử        |
| POST `/api/site-settings/payments/check`  | `settings.manage`; kiểm tra thật, có rate limit và Audit Log |

Checkout giữ CSS, bố cục, màu và typography. Hai lựa chọn dùng kết quả Backend, tắt đúng radio/nút đặt hàng, không lộ tên provider cho khách. Nếu không tải được cấu hình thì chặn tạo đơn mới. Backend kiểm tra lại phương thức trong transaction, nên gọi API trực tiếp cũng không vượt được công tắc. Cơ chế polling trạng thái hiện có nhận PAID từ Backend rồi mới hiện thanh toán thành công.

**Phân biệt các trạng thái:**

1. Đã cấu hình secret: chỉ là có giá trị trong môi trường Backend.
2. Đã nhận webhook hợp lệ từ bên ngoài: có biên nhận HMAC dùng khóa hiện tại. Chỉ cho bật VietQR SePay sau bước này. Probe nội bộ không đạt điều kiện thay thế.
3. Kiểm tra callback: nút kiểm tra thực hiện SQL `SELECT 1` và HTTP callback có chữ ký tới origin Backend cấu hình. SePay yêu cầu đúng HTTP/body và biên nhận nonce vừa tạo; Casso thử chữ ký sai (401) rồi chữ ký đúng. Không gán cứng HTTP 200. Phương thức thủ công chỉ kiểm tra database, không có webhook.
4. Đã xác minh thanh toán thực tế: chỉ khi giao dịch khớp intent và outcome PAID. Callback nội bộ/HTTP 200 không chứng minh tài khoản ngân hàng đang liên kết hoặc gói dịch vụ của provider còn hiệu lực.

Thời điểm gửi thử riêng được nhận diện theo ID mẫu 0; nếu Dashboard dùng ID mock khác, xem thời điểm webhook hợp lệ/khóa hiện tại. Không suy đoán một payload là giao dịch ngân hàng thật chỉ vì ID dương. Live và Test mode có cùng định dạng theo [SePay](https://developer.sepay.vn/vi/sepay-webhooks/test-mode/so-sanh-voi-live); dùng khóa/endpoint riêng cho sandbox, không đưa khóa production vào webhook mô phỏng. Chưa thực hiện chuyển tiền thật hoặc nghiệm thu tài khoản ngân hàng production trong phiên này.

## Migration tối thiểu — cần phê duyệt trước production

Tên: `20261212150000_payment_provider_settings`.

| Thay đổi                                                      | Lý do                                                                     | Ảnh hưởng dữ liệu                           |
| ------------------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------- |
| Thêm `SEPAY` vào enum `PaymentProvider`                       | Phân biệt provider thật, không giả danh CASSO/MANUAL, chống callback nhầm | Giữ nguyên CASSO/MANUAL và mọi dòng lịch sử |
| Thêm `site_settings.payment_config JSONB NULL`, không default | Lưu một cấu hình thanh toán có cấu trúc trong bảng settings hiện hữu      | Không cập nhật giá trị trên bản ghi cũ      |

Hai thay đổi chỉ bổ sung; không UPDATE, DELETE, DROP, đổi kiểu cột cũ hoặc tạo bảng. Schema-to-schema diff bằng Prisma xác nhận chỉ đúng enum và cột này. Không đổi migration tồn kho/lịch sử cũ.

Các file để xem xét:

- `prisma/migrations/20261212150000_payment_provider_settings/migration.sql`: migration source.
- `sql/payments/01_check_before.sql`: đọc enum/cột hiện có và số bản ghi thanh toán.
- `sql/payments/02_update_payment_provider.sql`: **nội dung giống hệt migration source**, có transaction, `lock_timeout=5s`, `statement_timeout=30s`.
- `sql/payments/03_check_after.sql`: kiểm tra enum, cột JSONB nullable không default, số bản ghi và bản ghi migration.

Chỉ chạy sau khi người dùng phê duyệt, trên đúng project. Không chạy lại SQL bổ sung sản phẩm/báo giá của giai đoạn trước. Nếu cột đã tồn tại với kiểu khác hoặc check không đạt, dừng để xử lý; không sửa/xóa cột.

ALTER TABLE lấy khóa schema ngắn hạn; cột nullable không default không cần điền lại từng row. Giao dịch đang giữ khóa lâu có thể làm lệnh chờ; sau 5 giây thất bại, toàn transaction rollback, không tiếp tục cố thêm/xóa dữ liệu. Enum mới được sử dụng sau COMMIT. Nếu số bản ghi production tăng do đơn mới trong lúc kiểm tra, đối chiếu phát sinh; không yêu cầu ghi đè database để số đếm bằng nhau.

Đã thử SQL trên PostgreSQL localhost dành riêng; chưa chạy lên Supabase. Không tạo database mới. Không làm lại audit TLS/backup/lịch sử đã giải quyết. Trước triển khai thực tế, sử dụng phương án sao lưu đã được phê duyệt và kiểm tra độ mới của bản hiện có, không tự nâng gói hoặc đổi cấu hình Supabase.

Nếu người dùng chạy SQL thủ công: sau khi kiểm tra đúng enum/cột/source SQL và bảo toàn dữ liệu, mới ghi nhận migration bằng Prisma `migrate resolve --applied 20261212150000_payment_provider_settings`, rồi `migrate status`. Chưa thực hiện các lệnh đó trên production; không chỉnh trực tiếp `_prisma_migrations`, không chạy `migrate deploy` để chạy lại SQL thủ công. Nếu Prisma không kết nối an toàn thì dừng bước ghi lịch sử, không hạ xác minh TLS.

## Kích hoạt và biến môi trường Render

Sau khi migration được phê duyệt/applied và lịch sử đồng bộ, build/generate/deploy đúng Backend mới; sau đó đưa Frontend mới lên khi người dùng cho phép. Không deploy Frontend trước một Backend chưa có API phương thức thanh toán.

| Biến Backend               | Sử dụng                                                                                                               |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `SEPAY_WEBHOOK_SECRET`     | Đã được người dùng cấu hình; phải trùng webhook **Live** trên Dashboard; không đưa vào `VITE_*`                       |
| `BACKEND_PUBLIC_URL`       | Origin HTTPS, ví dụ `https://cmidweb.onrender.com`; có thể bỏ trống nếu Render đã cung cấp `RENDER_EXTERNAL_URL` đúng |
| `RENDER_EXTERNAL_URL`      | Biến do Render cung cấp; fallback cho URL hiển thị và kiểm tra callback                                               |
| Các biến `CASSO_*` hiện có | Giữ lại để xử lý đơn Casso cũ; không thay secret/tài khoản chỉ vì chuyển provider mới                                 |

Không cần API token SePay cho luồng webhook này. Nút kiểm tra không khẳng định trạng thái kết nối tài khoản ngân hàng trên Dashboard vì chưa gọi API quản trị ngân hàng.

Trình tự nghiệm thu sau khi được phép triển khai:

1. Xác minh backend/các worker cũ, kể cả localhost nối production, được bàn giao quyền ghi theo kế hoạch; tránh hai phiên bản cùng xử lý thanh toán. Giữ lịch sử webhook và phương án retry/replay trong thời gian chuyển dịch vụ.
2. Trong Admin chọn SePay, nhập BIN `970415`, tên VietinBank, số tài khoản và chủ tài khoản thật. Ban đầu có thể để VietQR tắt và COD bật rồi lưu.
3. Giữ URL `https://cmidweb.onrender.com/api/payments/sepay/webhook`, tiền vào, JSON, HMAC-SHA256 trên SePay **Live**. Gửi thử lại sau bản cập nhật để ghi nhận khóa hiện tại, kể cả lần gửi thử cũ đã HTTP 200. Bản mới hỗ trợ nâng biên nhận cũ khi payload được ký/gửi lại, không xóa lịch sử.
4. Tải lại Admin, kiểm tra các thời điểm/trạng thái. Nút kiểm tra kết nối phải báo mã HTTP thực nhận và biên nhận callback; không coi đây là đã thu tiền.
5. Bật VietQR, giữ COD theo lựa chọn và lưu. Tải lại để xác nhận cấu hình giữ nguyên.
6. Trên SePay cấu hình nhận diện mã: tiền tố `SEVQR`, hậu tố 18 ký tự. Nếu bật bộ lọc mã, dùng đúng mẫu này; `code` có thể null khi chưa cấu hình nhưng CMID vẫn đối chiếu mã duy nhất trong nội dung. Xem [tài liệu nhận diện mã](https://developer.sepay.vn/vi/sepay-webhooks/cau-hinh-ma-thanh-toan).
7. Checkout lấy phương thức từ Backend; tạo đơn mới phải có QR đúng tổng tiền, tài khoản và `SEVQR...`. Theo dõi trạng thái chờ rồi thực hiện giao dịch thật nhỏ do người dùng cho phép để nghiệm thu ngân hàng. Chỉ sau callback khớp đầy đủ mới PAID; kiểm tra stock giảm một lần và hold CONSUMED.
8. Gửi lại webhook, giao hoàn thành: tồn không giảm thêm. Tắt từng phương thức, kiểm tra radio và thử API không tạo được đơn mới bằng phương thức tắt. Kiểm tra một đơn đang chờ trước chuyển đổi vẫn giữ QR cũ.

Chưa tự làm bất kỳ bước production nào trong danh sách này. Không có chức năng email, chứng từ hoặc máy in trong thay đổi.

## Đơn cũ, giao dịch đến muộn và rollback

- Casso cũ vẫn do Casso đối soát theo intent đã chốt; lựa chọn SePay cho đơn mới không đổi provider của đơn cũ. Giữ credential Casso khi còn đơn chờ. Nếu dịch vụ Casso không nhận callback nữa, giữ bằng chứng để nhân viên đối soát thực thu; không chuyển provider của đơn cũ bằng SQL.
- SePay cũ vẫn xử lý theo snapshot kể cả khi đơn mới chuyển MANUAL/CASSO hoặc tắt VietQR.
- Tiền đến sau hạn, đơn đã hủy, thiếu reference, sai số tiền/tài khoản: lưu outcome để đối soát. Không mở lại đơn đã hết giữ hàng, không tự giữ/trừ kho mới. Xác minh sao kê trước khi chọn hoàn tiền thực tế hoặc tạo đơn mới với giữ hàng mới. Hoàn tiền không hoàn tồn tự động.
- Đổi cấu hình không hoàn tiền, không xóa lịch sử, không sửa pending intent. Dấu nhận webhook/bank transfer là dữ liệu chống trùng cần giữ nguyên khi rollback.
- Nếu migration thất bại, transaction rollback; điều tra lỗi rồi mới thử lại. Không dùng reset/db push chấp nhận mất dữ liệu.
- Nếu cần dừng nhận đơn SePay mới, tắt VietQR hoặc chọn phương thức khác bằng Admin; tiếp tục dùng Backend có hỗ trợ enum SEPAY để xử lý đơn SePay còn chờ. Sau khi đã tạo dòng SEPAY, **không rollback về Prisma Client cũ không biết enum SEPAY**. Ưu tiên sửa tiến hoặc dùng bản tương thích giữ enum/snapshot. Không chuyển các dòng SEPAY thành CASSO để làm code cũ chạy.

## Kiểm thử và file thay đổi

Source chính: `src/payments/payment-configuration.ts`, `payment-settings.service.ts`, `payment-settings.controller.ts`, `dto/update-payment-configuration.dto.ts`, `bank-reconciliation.ts`, service SePay/Casso và parser mã Casso; `src/orders/orders.service.ts`; đăng ký controller settings. Prisma Schema/Client và migration bổ sung tương ứng.

Frontend: `services/payment-settings.service.ts`, `PaymentSettingsPanel.tsx`, tab trong `GiaoDienVanHanhQuanTri.tsx`, lấy phương thức tại `TrangThanhToan.tsx`. Không sửa CSS hoặc thuật toán kho.

Kiểm thử gồm 135 unit Backend, các suite PostgreSQL SePay/Casso/checkout-inventory/product-save/payment-provider, và 157 test Frontend. Suite provider mới kiểm tra phân quyền, cấm gửi secret qua API, kích hoạt sau webhook ngoài hệ thống, probe nội bộ không mở khóa, lưu/tải lại, các công tắc, QR/SEVQR, snapshot khi chuyển đổi, xác nhận thực thu thủ công, COD, giả mạo/sai tiền/sai ngân hàng/đến muộn, webhook đồng thời, bằng chứng trước hoàn thành, kiểm tra callback thật và chống dùng lại giao dịch giữa providers. Suite chức năng tăng riêng ngân sách request tạo đơn trong test rồi khôi phục metadata; guard xác thực/phân quyền vẫn hoạt động.

Kết quả kiểm tra cuối:

| Kiểm tra                                          | Kết quả                                                                                                     |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Backend unit                                      | 28 suites, 135 tests đạt                                                                                    |
| PostgreSQL integration                            | 5 suites, 69 tests đạt, 1 test clock theo thời gian thực giữ chế độ skip sẵn có                             |
| Frontend toàn bộ                                  | 46 files, 157 tests đạt; sau chỉnh giao diện cuối, 8 test tập trung Checkout/settings tiếp tục đạt          |
| Typecheck                                         | Backend source, Frontend app và Frontend tests đạt                                                          |
| Build                                             | Nest đạt; Frontend đạt, còn cảnh báo chunk lớn sẵn có                                                       |
| Prisma Schema / diff                              | Generate và validate đạt; diff chỉ thêm SEPAY và payment_config                                             |
| Lint phần mới / thay đổi thanh toán được kiểm tra | Đạt; không tuyên bố đã dọn toàn bộ lint tồn đọng của repository                                             |
| SQL                                               | Đã thử trên localhost; file 02 và migration source giống từng byte                                          |
| Bảo toàn workspace                                | `git diff --check` đạt; không có diff trong src/warehouse, không chứa secret production trong file thay đổi |

Build xuất vào `/tmp/cmid-inventory-backend-build` và `/tmp/cmid-payment-provider-frontend-build`; không ghi đè backend đang chạy trên cổng 3000. Lỗi body quá lớn/lỗi lưu receipt được chủ động mô phỏng trong test âm, không phải lỗi production. Bài expiry trực tiếp, hủy đơn và hồi quy kho đã chạy; chưa chạy lại riêng bài chờ scheduler theo đồng hồ thực.

Chưa áp dụng migration hoặc cấu hình lên production, chưa ghi nhận migration production bằng Prisma, chưa nghiệm thu chuyển tiền thật hoặc deploy. Source đang ở workspace để review; chưa tạo commit mới cho giai đoạn chuyển đổi này.

## Kiểm tra lỗi API localhost `Cannot GET` trước cập nhật đúng schema — 12/12/2026

- Vite đang phục vụ `VITE_API_URL=http://localhost:3000/api`, đã đối chiếu cả file môi trường và module thực tế Frontend nhận. Không sửa base URL sang Vercel/Render hoặc API proxy khác.
- GET và PATCH `/api/site-settings/payments` tại cổng 3000 đều trả 404 trên tiến trình PID 90068, khởi chạy 16:33. Source và file đã build có controller mới nhưng process cũ chưa nạp lại. Đây không phải lỗi thiếu quyền 401/403.
- GET/PATCH khai báo tại `PaymentSettingsController`, đăng ký trong `SiteSettingsModule`, module đã import trong `AppModule`; global prefix là `api`. GET/PATCH yêu cầu JWT và `settings.manage`.
- Prisma Client source và bản build đều có SEPAY; source model SiteSetting có paymentConfig. Tuy nhiên hai kết nối DATABASE_URL và DIRECT_URL cùng trỏ tới Supabase project reference `jdlruolluxceoacsgkyb`, và kiểm tra độc lập trong transaction READ ONLY vẫn cho thấy enum chỉ MANUAL/CASSO, chưa có payment_config.
- Người dùng đã phản hồi đã chạy SQL và hai check đều true, nhưng kết quả đọc trực tiếp chưa khớp. Đã yêu cầu đối chiếu reference của đúng project và đúng file `sql/payments/03_check_after.sql`; không tự chạy lại migration hoặc khởi động Backend mới khi hai check độc lập còn false.
- Native Prisma Schema Engine vẫn có hạn chế đã ghi nhận trước đây. Dùng công cụ có sẵn `scripts/prisma-verified-status.cjs --status` qua tunnel xác minh CA/hostname đọc thành công: 39 migration, chỉ `20261212150000_payment_provider_settings` đang chờ. Không điều tra lại TLS từ đầu, không tắt xác minh chứng chỉ, không chạy migrate deploy.
- Giao diện bổ sung thông báo rõ khi Backend cũ trả 404 và nút Thử tải lại. Ba test component settings và typecheck Frontend đạt; 12 test API/payment configuration trên PostgreSQL cô lập đạt, gồm quyền truy cập và lưu/tải lại.

Trạng thái ở thời điểm kiểm tra: giữ nguyên process cổng 3000; chưa ghi cấu hình thử lên Supabase. Chỉ tiếp tục generate/build/restart sau khi đọc độc lập enum SEPAY và cột JSONB nullable không default thành công trên đúng project. Khi đó kiểm tra GET/PATCH không còn 404, đọc Admin bằng phiên đăng nhập thật; việc thử lưu cấu hình dùng database cô lập để tránh đổi cấu hình production ngoài ý muốn.

## Cập nhật sau khi người dùng áp dụng đúng SQL — hoàn tất API localhost

1. Kiểm tra trực tiếp project `jdlruolluxceoacsgkyb`: `sepay_enum_ok=true`, `nullable_configuration_ok=true`. Schema tương thích trước khi thay process.
2. Số lượng trước/sau ghi lịch sử và restart: 71 sản phẩm, 18 người dùng, 32 đơn, 2 showroom, 8 payment transactions, 10 Casso events. Không chạy lại SQL thêm enum/cột, không reset hoặc xóa dữ liệu.
3. Mở rộng công cụ TLS hiện có với hai lệnh cố định `--preflight-payment-settings`, `--resolve-payment-settings`. Preflight kiểm tra checksum cả migration và file SQL (`c030db5b8df4f7103e778c34fdf91333c5f3e230fbe166688fce40fee71c55c9`), đủ ba enum, JSONB nullable không default và lịch sử tương ứng trước khi cho phép resolve duy nhất migration này.
4. Đã chạy `migrate resolve --applied 20261212150000_payment_provider_settings` qua tunnel xác minh CA/hostname. Bản ghi finished, không rolled back, checksum đúng. Status: **39 migration, database up to date**. Schema diff: **No difference detected**. Không sửa trực tiếp `_prisma_migrations`, không chạy migrate deploy.
5. Đã generate Prisma Client 7.10.1, build Nest và đóng gói CA. Dừng PID 90068 bằng SIGTERM, xác nhận kết thúc rồi mới chạy phiên bản mới PID **89375** trên cổng **3000**; không để process localhost cũ/mới chạy chồng.
6. `/api/health`, `/api/ready` trả 200. GET/PATCH `/api/site-settings/payments` trả 401 khi thiếu đăng nhập, xác nhận route và guard đang chạy; không còn 404. GET `/api/site-settings/payments/methods` trả 200. Đọc service settings trong transaction READ ONLY qua Prisma thành công.
7. Người dùng xác nhận sau tải lại Admin localhost đã hiện đầy đủ biểu mẫu. Công cụ Browser không khởi tạo được nên không tuyên bố agent đã tự điều khiển phiên Admin; kiểm tra UI thực tế dựa trên phản hồi này. Ba test component settings, typecheck Frontend và 12 test API/payment configuration PostgreSQL cô lập tiếp tục đạt.

**Phần kích hoạt cần chú ý:** Render `https://cmidweb.onrender.com/api/site-settings/payments` vẫn trả 404, tức chưa có Backend giai đoạn 2. Supabase hiện có một biên nhận SePay từ bản receiver cũ, chưa có metadata chứng minh khóa hiện tại (`currentKeyVerifiedAt=null`). Không dùng callback nội bộ hoặc sửa receipt cũ để giả bằng chứng đó. Sau khi cập nhật Render bằng source giai đoạn 2 và gửi thử từ SePay Dashboard, biên nhận mới/được gửi lại sẽ có metadata đúng để bật VietQR. Trước đó có thể lưu chọn SEPAY với VietQR tắt, giữ COD, rồi tải lại để kiểm tra lưu bền vững. Không đổi cấu hình thanh toán dùng chung trong quá trình kiểm thử tự động.

## Bàn giao ngày 13/12/2026

- Người dùng đã trực tiếp chọn SePay, tắt VietQR, giữ COD, lưu và tải lại Admin; đã xác nhận giá trị giữ nguyên. Kiểm tra database độc lập cũng trả `SEPAY / false / true` và có Audit Log `payments.configuration.updated`.
- Đã đặt riêng biến BACKEND_PUBLIC_URL trong `.env` cục bộ về `https://cmidweb.onrender.com`; không đổi secret. API Frontend vẫn là localhost:3000/api; URL copy webhook hiện đúng Render. `.env` không được commit.
- Backend đang phục vụ cổng 3000 là process mới PID 94767 do người dùng khởi chạy ngày 12/12 lúc 23:48; giữ nguyên process này sau khi kiểm tra đúng route, dữ liệu và public webhook origin. GET ready/methods trả 200; cấu hình có guard nên request không đăng nhập trả 401. Không còn Cannot GET.
- Người dùng yêu cầu tạo commit và hướng dẫn để tự deploy Render. Hướng dẫn cụ thể tại [RENDER_SEPAY_PHASE2_DEPLOY.md](RENDER_SEPAY_PHASE2_DEPLOY.md). Không push hoặc deploy Render/Vercel trong phiên này.
- Bật VietQR SePay trên database chung chờ Render giai đoạn 2 và webhook hợp lệ bằng khóa hiện tại. Không chuyển về Casso hoặc nới validation để làm trạng thái xanh.
