# CMID — Audit tải dữ liệu khi mở nhiều tab

Ngày đo: 03/12/2026, giờ Việt Nam. Mã nguồn kiểm tra: `7d145fb`. Phạm vi: quan sát phiên local hiện có, truy vấn thống kê PostgreSQL chỉ đọc và kiểm thử trình duyệt trên frontend CMID với API giả lập cô lập. Không sửa mã ứng dụng, phiên đăng nhập thật, dữ liệu, cấu hình hay tiến trình CMID đang chạy.

## 1. Tóm tắt hiện tượng

Người dùng mở được hai tab admin. Tab thứ ba có lúc đứng ở skeleton Khách hàng, rồi tải ngay khi đóng một tab khác. Chrome trên máy đã được quan sát giữ đúng **6 kết nối TCP tới `localhost:3000`** trước khi đóng tab và **4 kết nối** ở lần kiểm tra sau. Backend HTTP/1.1 vẫn trả lời các request trực tiếp trong cùng phiên làm việc.

**Kết luận:** nguyên nhân được xác nhận trong thử nghiệm kiểm soát là hàng chờ kết nối HTTP/1.1 của Chromium khi các luồng SSE giữ hết sáu kết nối có thể dùng cho API cùng host. Trên CMID thật, số kết nối, đường đi của request và hành vi khi đóng tab đều khớp với kết quả này. Chưa có bản ghi Network Timing của request Khách hàng cụ thể trong phiên thật, nên báo cáo phân biệt phép đo trên phiên thật với kết quả tái hiện. Ngưỡng phụ thuộc số luồng đang mở và thứ tự request, không cố định ở ba tab.

## 2. Kiến trúc kết nối hiện tại

```text
Chrome ── HTTP/1.1 + HMR ──► Vite localhost:5173
       ├─ REST, preflight ─► NestJS localhost:3000/api
       └─ SSE dài hạn ─────► NestJS localhost:3000/api
                              └─ PrismaPg / pg.Pool ─► Supavisor :5432 ─► PostgreSQL
```

REST và SSE cùng dùng API origin, còn Vite HMR dùng cổng `5173`. Một socket HTTP/SSE của Chrome, một kết nối từ `pg.Pool` tới Supavisor và một backend process của PostgreSQL là ba đối tượng khác nhau. SSE giữ socket HTTP trong suốt vòng đời stream, nhưng việc đọc phiên và quyền diễn ra lúc mở stream. Heartbeat sau đó không giữ một kết nối DB riêng cho mỗi tab.

## 3. Frontend

Đã rà soát cây nguồn frontend gồm 244 file được Git theo dõi, sau đó truy vết client HTTP, auth, bootstrap, quản lý khách hàng, thông báo, hỗ trợ, báo giá, các bộ hẹn giờ và nơi tạo kết nối. Các đường tải này dùng `fetch`; phần realtime admin dùng `EventSource`. Không thấy Axios, WebSocket riêng cho cập nhật nghiệp vụ này, Supabase Realtime, Service Worker được đăng ký, SharedWorker, Web Locks hay `BroadcastChannel` điều phối các tab.

| Luồng | Khi chạy | Vòng đời và tác động |
|---|---|---|
| SSE Hỗ trợ IT từ layout | Mọi màn admin có quyền `helpdesk.access` | 1 stream cho thông báo. `source.close()` khi effect được dọn. |
| SSE Liên hệ & Báo giá | Workspace có quyền xem báo giá | 1 stream, kể cả khi đang xem Khách hàng. Nghe sự kiện và tải lại khi SSE mở, có fallback 15 giây cho tab hiển thị. |
| SSE Hỗ trợ IT từ màn ticket | Mở riêng view Hỗ trợ IT | Mở cùng endpoint với stream của layout một lần nữa. Dọn khi rời màn, đăng xuất hoặc thay dependency. |
| REST bootstrap | Khi vào admin | Refresh, `/auth/admin/me`, thông báo nếu có quyền, báo giá nếu có quyền, sản phẩm, workspace và đơn hàng nếu có quyền. Một số request chạy song song dù màn đầu không hiển thị dữ liệu đó. |
| REST Khách hàng | Khi mount view Khách hàng | GET `/admin/access/customers` một lần mỗi lần vào view. Skeleton chờ Promise; client chung không đặt hạn chờ phản hồi. View không có polling, hủy được timer chưa chạy nhưng không hủy fetch đã bắt đầu. |

- Trong lab, mỗi tab Khách hàng có đủ hai quyền realtime mở **2 SSE**. Một tab Hỗ trợ IT mở **3 SSE**. Các stream đóng khi tab đóng, vì vậy dấu hiệu chính là nhiều kết nối hợp lệ tồn tại đồng thời, chưa thấy bằng chứng rò stream sau khi đóng tab.
- Trong Chromium cô lập, một tab Khách hàng phát **20 yêu cầu API do trình duyệt quan sát** trên Vite dev và **13** trong production build local. Thuộc cùng fixture và cùng quyền; số này bao gồm auth/bootstrap/SSE, không tính asset, HMR hay CORS preflight. Có GET `/auth/admin/me`, đơn hàng, sản phẩm, workspace, thông báo và cấu hình website bị gọi hai lần trong dev. `<StrictMode>` và effect không hủy fetch đang chạy làm tăng số gọi lúc mount. Báo giá còn refetch khi SSE phát `open`, nên có thể có thêm request bị hủy hoặc gọi lại ngay sau bootstrap.
- Polling đơn hàng chạy theo chu kỳ 8 giây trên Đơn hàng, Dashboard, Báo cáo; effect luôn có lần đọc đầu nếu có quyền và bỏ đọc định kỳ khi `document.visibilityState` là `hidden`. Báo giá bỏ lượt fallback 15 giây ở tab ẩn, nhưng **sự kiện SSE vẫn có thể kích hoạt refetch ở tab ẩn**. Cấu hình website có interval 60 giây, không có điều kiện visibility. SSE của tab nền tiếp tục giữ socket. Polling thanh toán và TRELLIS là các luồng khác, chỉ chạy theo trạng thái của màn tương ứng.
- `apiFetch` chỉ refresh và gửi lại tối đa một lần sau `401` có access token. Promise refresh dùng chung theo scope trong một tab; access token giữ trong bộ nhớ, ID tab nằm trong `sessionStorage`, cookie refresh phía backend có tên theo ID tab. Không có mutex hay hàng đợi auth dùng chung giữa các tab trong mã được rà soát. Cuộc đua refresh vẫn có thể xảy ra nếu hai cửa sổ thực sự dùng cùng ID/phiên, cần test cách mở/nhân bản tab để xác nhận. Hiện tượng tái hiện vẫn xảy ra với fixture cấp phiên riêng cho từng tab, nên cuộc đua refresh không phải điều kiện để lỗi xảy ra.
- `EventSource` tự thử nối lại khi bị ngắt và repo không giới hạn số lần reconnect. Đây có thể làm tăng lưu lượng khi API gián đoạn; không thấy vòng lặp retry vô hạn trong GET Khách hàng hay `apiFetch` thông thường.

## 4. Backend

- NestJS + Express nhận nhiều request đồng thời. `main.ts` cấu hình prefix `/api`, Helmet, parser cookie/body, validation, CORS theo nguồn, và shutdown hooks. Mã bootstrap không cài `requestTimeout`, `keepAliveTimeout` hoặc hạn trả response riêng. Các giá trị mặc định kiểm tra được với Node `22.14.0` là keep-alive `5 s`, headers `60 s`, request `300 s`, socket timeout `0`. Hạn nhận HTTP request không chấm dứt một SSE response đang mở.
- Throttle chung `100/60 s` theo cơ chế Nest Throttler; đăng nhập `5/60 s`, refresh `20/60 s`, có override khác theo route. Lab bị chặn dù fixture không có throttle. Không quan sát `429` trong các phép dò local thật. Không có khóa toàn cục theo tab. Refresh dùng update có điều kiện trên session cụ thể để xoay token; SSE chỉ xác thực cookie HttpOnly tại lúc mở và giữ bộ lọc quyền/phạm vi của actor.
- Hai controller SSE trả RxJS Observable trong bộ nhớ, heartbeat `25 s`. Đọc mã phiên bản Nest đang cài cho thấy socket close hủy subscription và stream. Không thấy Prisma transaction bao quanh thời gian stream hoạt động. Một số thao tác ghi dùng row lock hoặc transaction, nhưng không nằm trên đường GET Khách hàng.
- GET Khách hàng sau JWT và kiểm quyền chạy hai truy vấn `findMany` song song, rồi tổng hợp đơn theo email trong Node. Cách đọc toàn bộ tập đơn có thể chậm khi dữ liệu lớn, nhưng không phải N+1 theo khách. Không thấy request này gọi dịch vụ ngoài hay đợi mutex. Các đường Google, kho từ xa, webhook thanh toán và TRELLIS nằm ở luồng riêng. Quét hết hạn đơn/kho chạy theo interval 2 giây, tránh sweep chồng nhau, dọn timer khi shutdown.
- Tại snapshot thật, Nest khoảng `1,1% CPU` và `86,5 MiB RSS`, Vite `0,1% CPU` và `69,7 MiB RSS`. Một mẫu không đủ kết luận CPU/event loop luôn khỏe. Không gắn profiler vào Nest đang chạy. Event loop p95 của **tiến trình fixture kiêm orchestration và build** là `11,19 ms`, max `828,9 ms`; số này không đại diện Nest thật.

## 5. Prisma ORM và pool kết nối

| Hạng mục | Kết quả |
|---|---|
| Phiên bản thực cài | `prisma`, `@prisma/client`, `@prisma/adapter-pg` đều `7.10.1`; `pg 8.23.1`, `pg-pool 3.14.0`. |
| Khởi tạo runtime | `PrismaService` kế thừa `PrismaClient`, provider singleton mặc định trong `PrismaModule` global. Adapter tạo một pool cho instance, `$connect()`/`$disconnect()` theo vòng đời Nest. Không thấy `new PrismaClient` trong handler/request. |
| Instance ngoài runtime | `prisma/seed.ts`, integration test tồn kho và các script migrate/replace ảnh, model, tin tức, dự án có client riêng cho tiến trình của chúng. Hai script `.cjs` thao tác catalogue và script migrate ảnh còn dùng `pg.Client`. Không có bằng chứng chúng chạy theo mỗi tab. |
| Pool ứng dụng | Cấu hình runtime chỉ truyền `connectionString` đã xác minh TLS. Mặc định kiểm tra từ `pg.Pool`: `max=10`, `idleTimeoutMillis=10000`, `connectionTimeoutMillis=0` (không áp hạn chờ/acquire hoặc tạo kết nối của pool mặc định). Không có tham số `connection_limit`, `pool_timeout` hay `connect_timeout` kiểu v6 trong cấu hình runtime đang đo. |
| Interactive transaction | Mặc định của Prisma Client cài trong repo: `maxWait=2000 ms`, `timeout=5000 ms`. Checkout có override `12000/15000 ms`; webhook Casso có `1000/3000 ms`. Đây là hạn transaction của Prisma, khác với pool và hạn HTTP. |
| Dấu hiệu bão hòa | Tại snapshot, tiến trình Nest có **3 socket outbound :5432** và **4 socket HTTP đã accept**. Không truy cập được `waitingCount` của pool trong tiến trình thật mà không thêm đo đạc. Không ghi nhận `P2024`, `P2028`, `too many connections`, pool/connection/transaction timeout ở probe; không có log lịch sử đủ để khẳng định chúng chưa từng xảy ra. |

`GET /products/admin` ở commit kiểm tra đã gom catalogue thành một truy vấn. Catalogue công khai và một số luồng tồn kho còn dùng transaction, nhưng không phát sinh N+1 ở chính GET Khách hàng. Cảnh báo `pg` về truy vấn cùng kết nối từng tái hiện trên luồng catalogue cũ, khác với request bị xếp hàng trước khi vào backend. Không lấy cảnh báo đó làm bằng chứng pool cạn.

Nguồn: [Prisma v7 và driver pool](https://www.prisma.io/docs/orm/v7/prisma-client/setup-and-configuration/databases-connections/connection-pool). Giá trị cụ thể đối chiếu thêm từ runtime và driver được cài trong dự án.

## 6. Supabase PostgreSQL

- `DATABASE_URL` và `DIRECT_URL` đang đặt đều nhận dạng là **Supabase Session Pooler, cổng 5432**, có xác minh TLS. `DIRECT_URL` dùng cho CLI và tên biến không chứng minh đây là kết nối direct. Cổng 6543 của Transaction Pooler không được dùng trong cấu hình đã đọc. Gói Supabase và giới hạn kích thước pooler không xác minh được từ quyền SQL hiện có. [Phân biệt các chế độ kết nối Supabase](https://supabase.com/docs/guides/database/connecting-to-postgres)
- PostgreSQL `17.6`; `max_connections=60`, `superuser_reserved_connections=3`, `reserved_connections=0`. Đây là thông số của PostgreSQL, không phải giới hạn client kết nối vào Supavisor.
- Snapshot `pg_stat_activity` của database hiện tại, loại phiên audit, có **12 client backend**: 9 nhóm ứng dụng hạ tầng nhận dạng được, 1 nhóm khác, 2 không đặt `application_name`. Cả 12 ở `idle` / `ClientRead`. Có **0 active**, **0 idle in transaction**, **0 bị block**, **0 transaction quá 5 giây** tại lúc chụp. Không quy toàn bộ 12 phiên cho Nest. Snapshot đọc bằng `BEGIN READ ONLY` và hạn thời gian cục bộ trên phiên audit, không đổi cấu hình máy chủ.
- `pg_stat_statements` sẵn dùng. Với các SELECT được phân nhóm theo bảng, trung bình thời gian thực thi phía DB có trọng số theo lượt gọi là `2,44 ms` cho nhóm auth sessions (2.250 lượt), `0,51 ms` cho nhóm order items (1.916 lượt) và `2,29 ms` cho nhóm products (7.996 lượt). Max tương ứng `35,19`, `81,01`, `482,06 ms`. Đây là số liệu tích lũy của nhiều dạng query; không phải thời gian tải trang, chờ pool hay ping Supabase.

## 7. Vite, proxy và chế độ chạy

Vite đang lắng nghe `5173`, Nest `3000`; mỗi cổng một listener. `vite.config.ts` chỉ proxy `/trellis-api`, với rewrite tới dịch vụ tùy chọn cổng `7861`. REST `/api` và SSE admin của local gọi thẳng API origin, không qua Vite proxy. Gọi `GET /api/ready` kèm `Accept: application/json` trên `5173` trả `404`; gọi thẳng `3000` trả JSON `200`, giao thức HTTP/1.1. Không thấy HTTPS/HTTP2, tùy chỉnh agent/socket hoặc timeout proxy cho API admin trong Vite. HMR không sử dụng pool của cổng `3000`.

Production build chạy local qua Vite preview đã tái hiện ở cùng ngưỡng 6 stream với API HTTP/1.1. Build production giảm request mount trùng, nhưng giữ hai SSE nghiệp vụ mỗi tab. Chưa thử trên Vercel/Render thật. `vercel.json` và `api.ts` có cơ chế riêng để rewrite auth và SSE với hostname/URL được cấu hình, nên cần kiểm tra protocol, buffering và các origin trên môi trường triển khai trước khi suy diễn từ localhost.

## 8. Tái hiện A–G

- **A:** một tab Khách hàng ở Chromium cô lập, hai SSE, GET Khách hàng `200`; response nhận sau `1.336 ms` từ lúc bắt đầu điều hướng. Không bắt được mốc DOM đáng tin trong lượt cold này.
- **B:** mở đồng thời hai tab Khách hàng bằng hai điều hướng song song. Cả hai GET trả `200`, sau `1.017` và `1.027 ms` tính từ từng điều hướng; thấy bốn SSE. Lượt mở nối tiếp khác xác nhận giao diện hết skeleton ở `1.018` và `997 ms` khi hai tab cùng tồn tại.
- **C:** cả ba tab Khách hàng trong lượt mở nối tiếp có thể tải xong lần đầu vì GET đến trước khi đủ sáu stream. Khi sáu SSE đã mở, chuyển tab thứ ba qua Thông tin cá nhân rồi về Khách hàng. Chromium ghi nhận GET mới ở tab thứ ba, server fixture vẫn chỉ thấy ba GET ban đầu tại lần kiểm tra sau `1.249 ms` tính từ thao tác chuyển view. Thử thêm hai tab Hỗ trợ IT, mỗi tab giữ ba SSE: mở tab Khách hàng thứ ba, **không request nào của tab thứ ba tới fixture** trong cửa sổ `2.194 ms`; tab còn ở bước khôi phục phiên, chưa tạo được GET Khách hàng. Tổ hợp Hỗ trợ IT + hai tab Khách hàng có lần tải được cả hai danh sách khách trước khi đủ 6 luồng; thứ tự mở request quyết định màn hình kẹt.
- **D:** đóng tab đầu trong kịch bản chuyển view ở C. GET đang đợi nhận `200`; từ lúc đóng tab tới khi xác nhận DOM hết loading là **24 ms**. Tổng thời gian của GET qua trình duyệt là `1.972 ms`, gồm thời gian chờ người kiểm thử đóng tab. Với hai tab Hỗ trợ IT, GET ở tab thứ ba mới hoàn tất sau khoảng `82 ms` kể từ khi đóng một tab, gồm bootstrap auth trong fixture. Người dùng đã xác nhận cùng hành vi trên phiên thật.
- **E:** giữ nguyên context đang có sáu SSE, mở Khách hàng trong một context Chromium riêng. GET hoàn tất sau `5 ms` kể từ request và DOM tải sau `1.015 ms` kể từ điều hướng. Context cũ vẫn đang chờ cho đến khi đóng tab. Sau khi mở context riêng, fixture quan sát **8 SSE tổng cộng**, cho thấy giới hạn không phải mức sáu kết nối của server fixture.
- **F:** cấu hình Vite thật không có proxy REST nên không thể đo cặp direct/proxy có xác thực trên CMID thật mà thay cấu hình. Đã so cùng GET Khách hàng, cùng bearer token hợp lệ của fixture, qua một proxy Vite tạm trong bộ nhớ và gọi thẳng fixture. Cả sáu lượt `200`, payload cùng cấu trúc; direct `0,86–1,45 ms`, qua proxy `3,23–4,22 ms`. Đây là đối chứng fixture, không phải độ trễ hậu kiểm của Nest/Supabase.
- **G:** ghép dấu thời gian request/browser với nhật ký nhận request của fixture và số SSE đang mở. GET đã được trình duyệt khởi tạo nhưng chưa hiện ở server cho tới khi đóng tab. Trên localhost thật, ba GET `/api/ready` chạy song song đều `200` với `63`, `454`, `454 ms`; GET Khách hàng thử không có bearer token trả `401` trong khoảng `1 ms`. DB được lấy snapshot chỉ đọc riêng và không có lock contention tại lúc đo. Chưa có trace đồng thời Chrome thật → log request Nest → log Prisma của GET Khách hàng được xác thực. Không trích xuất token/cookie, không tạo phiên thật để lấy trace vì refresh thật cập nhật database.

## 9. Bảng số liệu thực tế

Bảng dưới đây là **Vite dev của mã CMID với API fixture HTTP/1.1**, không phải tải vào Supabase. Cột HTTP ghi số browser request do Playwright quan sát, rồi số đã vào fixture, gồm preflight. Chênh lệch giữa hai số còn do request bị hủy lúc StrictMode và cách đếm preflight; không lấy hiệu hai số để suy ra số request chờ. Tất cả dòng giữ các tab đang mở cùng lúc; dòng 2 dùng lần điều hướng song song. Kết nối DB bằng 0 vì fixture không có DB. Mốc loading lấy từ lúc bắt đầu điều hướng đến response header hoặc tới lúc xác nhận DOM; hai mốc được ghi riêng.

| Số tab | Số HTTP request | Kết nối lâu dài | Kết nối DB | API response time | Thời gian loading | Kết quả |
|---|---|---|---|---|---|---|
| 1 | 20 browser; 33 tại fixture, 13 preflight | 2 SSE | 0 | GET Khách hàng `6 ms` | Response `1.336 ms`; chưa ghi mốc DOM | GET `200` |
| 2 | 40 browser; 61 tại fixture, 21 preflight | 4 SSE | 0 | `1 / 13 ms` | Responses `1.017 / 1.027 ms`; DOM tab thứ hai `1.106 ms` | 2/2 GET `200` |
| 3 | 60 browser; 82 tại fixture, 23 preflight ở lượt mở. Sau chuyển view: 63 browser; 84 tại fixture, 25 preflight | 6 SSE | 0 | Lần đầu `5 / 6 / 3 ms`; GET tiếp theo `1.972 ms` sau khi giải phóng slot | DOM lần đầu `1.015 / 997 / 990 ms`; GET chuyển view hết skeleton `24 ms` sau đóng tab | Lần đầu 3/3; request mới xếp hàng khi đủ 6 SSE |
| 5 | 68 browser; 82 tại fixture, 23 preflight | 6 SSE đang mở | 0 | 3 GET đáp ứng `4 / 3 / 5 ms` | DOM 3 tab đầu `1.003 / 1.001 / 993 ms`; 2 tab sau chưa có dữ liệu khi chốt lượt `5.199 ms` | 3/5 GET tới fixture |
| 10 | 88 browser; 82 tại fixture, 23 preflight | 6 SSE đang mở | 0 | 3 GET đáp ứng `4 / 1 / 3 ms` | DOM 3 tab đầu `1.013 / 999 / 999 ms`; 7 tab sau chưa có dữ liệu khi chốt lượt `8.403 ms` | 3/10 GET tới fixture |

Hai cửa sổ `5.199/8.403 ms` tính từ đầu cả lượt, không phải mỗi tab đều đã đợi lâu đến vậy. Các tab 5/10 chỉ được thử trong fixture, không gửi workload vào database hay production.

Đối chứng production build local: ba tab gửi **39** request do Chromium quan sát và giữ **6 SSE**. Khi quay lại Khách hàng, GET mới chưa tới fixture ở mốc `1.265 ms` tính từ thao tác chuyển view. Đóng một tab giải phóng request, UI xác nhận hết loading sau **24 ms**. Context riêng nối thêm hai SSE và đọc Khách hàng bình thường. Production **build** và production **deployment** là hai phép kiểm tra khác nhau; chỉ build local đã chạy thử.

## 10. Nguyên nhân gốc rễ

Pool HTTP/1.1 bình thường của Chromium mặc định tối đa sáu kết nối cho cùng nhóm host. Một luồng SSE giữ một slot trong suốt thời gian stream mở. Với hai SSE ở Khách hàng và tối đa ba SSE ở Hỗ trợ IT, số tab có thể mở thành công thay đổi theo view, quyền và thứ tự phục vụ. Khi hết slot, GET/refresh/CORS preflight tiếp theo bị xếp hàng **ở Chromium**, trước Vite/Nest/Prisma/Supabase. Màn dùng `fetch` chưa có response nên skeleton vẫn hiện. [Mã nguồn Chromium](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/net/socket/client_socket_pool_manager.cc)

Chứng cứ nhân quả là fixture nhận thêm GET đúng sau khi đóng tab, UI thoát loading trong cùng lượt, còn context độc lập nhận dữ liệu ngay dù context cũ vẫn bị chặn. Fixture không kết nối DB và không dùng middleware auth hay throttle của Nest thật, nên các yếu tố đó không cần thiết để kích hoạt lỗi.

## 11. Các nguyên nhân đã loại trừ hoặc chưa xác minh

| Giả thuyết | Kết quả |
|---|---|
| Prisma tạo pool theo từng tab/request, database hết slot hoặc bị khóa | Không có khởi tạo theo request; fixture không có DB vẫn tái hiện; snapshot DB không có phiên chờ lock. Chưa loại trừ bão hòa DB ở thời điểm hoặc tải khác. |
| API chết, Nest chỉ phục vụ được hai request đồng thời | Ba `/api/ready` song song đều trả `200`. Một context riêng vẫn đọc được khi context cũ bão hòa. |
| Vite proxy sai hoặc HMR chiếm socket API | REST/SSE local đi thẳng `3000`; HMR ở `5173`. Tái hiện production build local không có HMR. |
| Chỉ do StrictMode, `429` hoặc refresh token | Production build vẫn tái hiện; fixture không throttle và cấp token giả riêng cho từng tab. StrictMode làm tăng số GET lúc bootstrap; race thực khi nhân bản tab còn cần bài test riêng. |
| Mạng Supabase hoặc API Khách hàng chậm | Có thể tăng thời gian xử lý khi request vào server. Trong lần tái hiện, GET chưa tới fixture trước khi giải phóng slot, nên không giải thích được mẫu treo này. |
| Stream mất cleanup sau khi tab đóng | Có cleanup ở frontend/Nest; quan sát socket giảm ngay khi đóng tab. Chưa chạy thử mất mạng dài, khôi phục laptop hoặc chấm dứt cứng browser. |

## 12. Điểm mã liên quan

| File và dòng | Vai trò |
|---|---|
| [api.ts:12](apps/frontend/src/services/api.ts#L12), [api.ts:82](apps/frontend/src/services/api.ts#L82) | Chọn origin, gửi request, xử lý refresh và retry. |
| [auth-tab.ts:24](apps/frontend/src/services/auth-tab.ts#L24), [auth.service.ts:84](apps/frontend/src/services/auth.service.ts#L84), [QuanTriContext.tsx:50](apps/frontend/src/controllers/state/QuanTriContext.tsx#L50) | ID tab, gộp refresh trong tab, khôi phục phiên. |
| [main.tsx:37](apps/frontend/src/main.tsx#L37), [TrangQuanTri.tsx:137](apps/frontend/src/views/pages/admin/TrangQuanTri.tsx#L137), [TrangQuanTri.tsx:246](apps/frontend/src/views/pages/admin/TrangQuanTri.tsx#L246), [TrangQuanTri.tsx:344](apps/frontend/src/views/pages/admin/TrangQuanTri.tsx#L344) | StrictMode, cổng kiểm quyền, bootstrap workspace và polling đơn. |
| [BoCucQuanTri.tsx:199](apps/frontend/src/views/pages/admin/BoCucQuanTri.tsx#L199), [GiaoDienHoTroQuanTri.tsx:258](apps/frontend/src/views/pages/admin/GiaoDienHoTroQuanTri.tsx#L258) | Hai subscriber có thể mở trùng endpoint Helpdesk trong cùng tab. |
| [useManagedInquiries.ts:36](apps/frontend/src/controllers/state/useManagedInquiries.ts#L36), [inquiry.service.ts:70](apps/frontend/src/services/inquiry.service.ts#L70), [admin-event-stream.ts:4](apps/frontend/src/services/admin-event-stream.ts#L4) | SSE báo giá, fallback, tạo EventSource. |
| [GiaoDienVanHanhQuanTri.tsx:789](apps/frontend/src/views/pages/admin/GiaoDienVanHanhQuanTri.tsx#L789), [admin-customer.service.ts:21](apps/frontend/src/services/admin-customer.service.ts#L21), [admin-access.controller.ts:185](apps/backend/src/auth/admin-access.controller.ts#L185) | Skeleton, GET Khách hàng và truy vấn backend. |
| [helpdesk-realtime.controller.ts:27](apps/backend/src/helpdesk/helpdesk-realtime.controller.ts#L27), [inquiries.controller.ts:126](apps/backend/src/inquiries/inquiries.controller.ts#L126), [admin-event-stream.ts:11](apps/backend/src/auth/admin-event-stream.ts#L11) | Hai tuyến SSE, xác thực cookie và kiểm quyền. |
| [auth.service.ts:311](apps/backend/src/auth/auth.service.ts#L311), [auth.service.ts:406](apps/backend/src/auth/auth.service.ts#L406), [prisma.service.ts:18](apps/backend/src/prisma/prisma.service.ts#L18) | Xác thực stream không xoay refresh, cập nhật session có điều kiện, adapter PrismaPg. |
| [vite.config.ts:8](apps/frontend/vite.config.ts#L8), [main.ts:20](apps/backend/src/main.ts#L20), [app.module.ts:24](apps/backend/src/app.module.ts#L24) | Proxy TRELLIS, cấu hình HTTP và rate limit. |

## 13. Giải pháp đề xuất

1. **Ưu tiên ngăn chiếm nhiều socket:** dùng một `EventSource` cho mỗi phiên/tab admin, phân loại sự kiện Helpdesk, thông báo và báo giá qua cùng kết nối. Layout và màn Hỗ trợ IT dùng chung subscriber cục bộ. Backend xác thực theo cookie HttpOnly và phạm vi tab hiện hành, rồi áp riêng quyền Helpdesk và báo giá trước khi đăng ký từng nhánh. Giữ bộ lọc người nhận, ticket/team và người phụ trách; chỉ truyền dữ liệu ưu tiên hiện có, không gộp mọi quyền vì cùng dùng một endpoint. Giữ cơ chế đọc lại sau reconnect và thử cleanup khi sign-out hoặc user/role đổi. Một stream/tab tạo chỗ trống với ba tab, nhưng vẫn có thể chạm trần khi mở nhiều hơn trên HTTP/1.1.
2. **Nếu yêu cầu 10 tab hoạt động ổn định:** thử frontend và API qua một gateway HTTP/2 cho trình duyệt, xác minh ALPN `h2`, stream concurrency, CORS/cookie của các tài khoản, SSE flush, buffering và idle timeout. Phương án WebSocket/single stream hợp nhất có thể cân nhắc nếu hạ tầng không hỗ trợ SSE qua HTTP/2. Chia sẻ stream giữa các tab chỉ nên làm nếu xác định và ràng buộc cùng phiên/principal; không phát payload ticket hoặc thông báo nhạy cảm qua `BroadcastChannel` dùng chung origin. Các tab CMID có thể đăng nhập nhiều tài khoản khác nhau.
3. **Giảm tải phụ:** gộp GET quyền đang chạy trùng trong dev, tránh đọc sản phẩm/đơn/workspace ngoài nhu cầu có kiểm tra phụ thuộc badge và view, gom refetch báo giá do `open` khớp với lần tải đầu. Có thể thêm hủy request và thông báo thử lại cho GET Khách hàng khi điều hướng hoặc quá hạn để tránh skeleton vô hạn. Các bước này làm giảm request ngắn, nhưng một mình chúng không giải phóng slot SSE.

Không có bằng chứng cần thêm Prisma Client, tăng pool/số kết nối PostgreSQL, đổi Session Pooler, chuyển Redis hoặc cache chéo tài khoản. Proxy HTTP/1.1 chỉ đổi nơi các stream tập trung nếu mọi thứ vẫn vào cùng một origin; phải đo giao thức phía trình duyệt và số stream để chọn nó làm giải pháp.

## 14. Các file dự kiến chỉnh sau phê duyệt

| Phần | File và phạm vi |
|---|---|
| API realtime | Thêm controller ghép stream trong `apps/backend/src/auth`, `helpdesk` hoặc module admin thích hợp. Dùng lại `auth/admin-event-stream.ts`, `helpdesk/helpdesk-realtime.service.ts`, `inquiries/inquiries-realtime.service.ts`; giữ các route cũ trong giai đoạn tương thích nếu còn consumer. |
| Frontend realtime | `services/admin-event-stream.ts`, `services/helpdesk-realtime.service.ts`, `services/inquiry.service.ts`, `controllers/state/useManagedInquiries.ts`, `BoCucQuanTri.tsx`, `GiaoDienHoTroQuanTri.tsx`. Quản lý vòng đời và subscriber cùng một tab, tách sự kiện theo loại. |
| Routing và xử lý lỗi | `services/api.ts` và `apps/frontend/vercel.json` nếu route mới cần đi cùng proxy production. `GiaoDienVanHanhQuanTri.tsx` và `services/admin-customer.service.ts` nếu bổ sung abort/timeout đã được duyệt. `vite.config.ts` chỉ là ứng viên nếu có yêu cầu thử gateway. |
| Kiểm thử | Kiểm tra nhiều tài khoản/multiple tabs, cleanup, lọc sự kiện, refresh/đăng xuất, fallback khi mất stream, và đo lại các lượt A–G. |

## 15. Mức độ ảnh hưởng

**Cao đối với thao tác quản trị đồng thời nhiều tài khoản/tab trên HTTP/1.1.** Có thể giữ nguyên khung admin nhưng không tải được bảng, hoặc chặn cả refresh ở tab mở sau. Khi ít stream, tab đơn vẫn phục vụ bình thường. Chưa có bằng chứng lỗi làm thay đổi dữ liệu, mất bản ghi hoặc lộ dữ liệu giữa các tài khoản. Nếu sửa đường realtime sai phạm vi quyền, rủi ro phân quyền sẽ cao hơn bản thân vấn đề hiệu năng, nên cần kiểm thử luồng này trước triển khai.

## 16. Kế hoạch kiểm thử sau khi sửa

- Lặp lại 1/2/3/5/10 tab trong fixture, bao gồm hai Hỗ trợ IT trước Khách hàng, tổ hợp nhiều vai trò, lần truy cập đầu và chuyển view sau khi stream mở. Ghi thời gian queue, TTFB, số request đến backend, SSE đang mở và DOM hết skeleton. Với một SSE/tab trên HTTP/1.1, kiểm tra cả các trường hợp ba tab kết thúc và ngưỡng còn lại trước khi chọn hướng cho 10 tab.
- Trên môi trường staging được phép, kiểm tra hai tài khoản/role khác nhau trong một browser profile, hai context, tab được nhân bản, sign-out từng tab, refresh đồng thời, mạng tạm ngắt và khởi động lại backend. Xác nhận không lộ thông báo, ticket hoặc cập nhật báo giá của tài khoản khác và mỗi lần reconnect có refetch đối soát.
- Chạy kiểm thử Dev và production build; đo HTTP/2 ở gateway nếu triển khai. Theo dõi `429`, `401/403`, timeout, dòng request backend, số kết nối `pg.Pool` và các trạng thái PostgreSQL. Trước và sau thay đổi, xác nhận hoạt động đang có gồm thông báo, Hỗ trợ IT, phân công báo giá, tải Khách hàng, quyền từng tài khoản và đăng nhập nhiều tab.

## 17. Dữ liệu còn cần để xác minh phiên thật

- Nếu lỗi xuất hiện lại, DevTools → Network trên tab Khách hàng: lấy ảnh **Timing** của `GET /api/admin/access/customers` (hoặc `OPTIONS`/`auth/admin/refresh` nếu chưa thấy GET) khi đang đợi và ngay sau khi đóng một tab. Bật **Preserve log**, hiện các cột **Status**, **Protocol**, **Initiator**, và lọc `events` để đối chiếu số SSE. Cho biết mỗi tab đang mở view nào và đã mở mới, nhân bản hay đăng nhập tài khoản khác. Chỉ gửi ảnh đã che cookie, token, email và dữ liệu khách; không cần xuất HAR có request headers.
- Nếu cần xác nhận production, cung cấp môi trường staging được phép đo, quyền quan sát log Nest/Prisma và ảnh số liệu Supabase pooler đã che thông tin nhạy cảm. Nếu không có, kết luận production giới hạn ở bản build local. Gói, giới hạn Supavisor và số client chờ trong pooler còn chưa đo; `pg_stat_activity` không thể trả lời trực tiếp các mục đó.

## 18. Kết luận về Docker

**Không cần chuyển PostgreSQL sang Docker để sửa lỗi này.** Ca kiểm soát tái hiện khi không có database; request đang chờ socket trước khi tới API. Giữ PostgreSQL/Supabase hiện tại, ưu tiên sửa số luồng realtime và kiểm chứng protocol phục vụ; chỉ xem lại DB/pool nếu phép đo staging sau đó chỉ ra một nghẽn riêng. Báo cáo kết thúc ở giai đoạn audit, chờ phê duyệt trước khi sửa hệ thống.
