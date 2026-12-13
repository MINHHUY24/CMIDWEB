# CMID — kiểm tra và sửa endpoint SePay

> Tài liệu này ghi lại bản sửa tiếp nhận webhook ban đầu. Phần chuyển đổi provider, cấu hình Admin và xác nhận thanh toán thực tế mới được triển khai tại [PAYMENT_PROVIDER_TRANSITION.md](PAYMENT_PROVIDER_TRANSITION.md); phần đó cần migration bổ sung được phê duyệt trước production.

Ngày kiểm tra: 12/12/2026 (Asia/Ho_Chi_Minh). Chỉ xử lý routing, xác thực và tiếp nhận webhook. Chưa deploy, chưa thay đổi dữ liệu production, không chạy migration.

## URL và kết luận có bằng chứng

URL người dùng xác nhận đã cấu hình trong SePay Dashboard:

```text
https://cmidweb.onrender.com/api/payments/sepay/webhook
```

URL này đúng host backend. Global prefix là `api`, controller mới là `payments/sepay`, method là `POST webhook`. Không dùng URL frontend Vercel hoặc thêm `/api` lần thứ hai.

Kiểm tra trực tiếp bằng POST JSON `{}`, không có chữ ký, không gửi giao dịch thật:

| Request | Kết quả trước bản sửa |
| --- | --- |
| GET `https://cmidweb.onrender.com/api/health` | 200, `{"status":"ok"}` |
| POST `https://cmidweb.onrender.com/api/payments/sepay/webhook` | 404, `Cannot POST /api/payments/sepay/webhook`, header `x-render-origin-server: Render` |
| POST `https://cmidweb.onrender.com/api/payments/casso/webhook` | 401, chữ ký Casso không hợp lệ |
| POST `https://cmid-web.vercel.app/api/payments/sepay/webhook` | 405, server Vercel, body rỗng |

Request ID mẫu tại Render cho lần POST SePay: `6100f66f-e942-42ca-a38d-1e5e1adf3a86`. Có thể tìm theo request ID trong logs đang được lưu trên nền tảng.

Source ở commit workspace `f22d99e` chỉ có `CassoWebhookController`; không có module/controller/service SePay. Biến `SEPAY_WEBHOOK_SECRET` đã có giá trị trong `.env` cục bộ nhưng chưa được code trước bản sửa sử dụng. Hai Render YAML trước bản sửa cũng chưa khai báo tên biến này.

**Điểm chặn đã xác minh:** backend trên Render không cung cấp POST route SePay tại URL đã xác nhận. Chỉ đổi secret hoặc deploy lại source cũ không bổ sung được route còn thiếu.

**Giới hạn:** không tái hiện được 405 trên chính URL Render người dùng cung cấp; hiện nhận 404. Kết quả 405 trên Vercel không chứng minh người dùng đã nhập sai URL. Không có Render API credential hoặc CLI được cấu hình; công cụ trình duyệt lỗi khởi tạo, nên chưa đọc được Render Dashboard/Logs, commit SHA đang chạy hoặc biến môi trường trên Render. Chưa thể xác định thành phần trả 405 trong lần gửi thử ban đầu. Không kết luận lỗi do CORS, HMAC hoặc database chỉ từ thông báo đó.

## Thay đổi source

- `src/payments/sepay-webhook.module.ts`: đăng ký controller, guard và service độc lập với Orders/Casso.
- `src/payments/sepay-webhook.controller.ts`: `POST /api/payments/sepay/webhook`, HTTP 200 và JSON `{"success":true}` sau khi lưu thành công.
- `src/payments/sepay-webhook.config.ts`: parser riêng cho route SePay, giữ bytes gốc trước parser mặc định; giới hạn JSON 100 KiB, không nhận body nén.
- `src/payments/sepay-webhook.guard.ts`: dùng chính xác `SEPAY_WEBHOOK_SECRET`, hai header `X-SePay-Signature` và `X-SePay-Timestamp`; HMAC-SHA256 của `{timestamp}.{raw_body}`; so sánh constant time; giới hạn lệch thời gian 5 phút; không có fallback bỏ xác thực. Không trim giá trị secret khi ký.
- `src/payments/sepay-webhook.service.ts`: kiểm tra payload, lưu biên nhận vào bảng `audit_logs` đã có. Primary key có namespace SePay và transaction ID; `createMany(skipDuplicates)` chống trùng nguyên tử bằng primary key hiện hữu. Retry khác whitespace/thứ tự khóa hoặc timestamp ký vẫn nhận cùng một biên nhận. Cùng ID nhưng nội dung giao dịch khác trả 409. ID mock 0 được tách theo fingerprint, không dùng làm đường bỏ qua xác thực hay bỏ qua lưu trữ.
- `src/main.ts`, `src/app.module.ts`: nối parser và module mới vào ứng dụng thật.
- `.env.example`, `render.yaml` ở root và backend: bổ sung tên biến secret, không lưu giá trị secret.

Global ValidationPipe vẫn bật. Route SePay sử dụng guard HMAC riêng; không yêu cầu cookie/JWT khách hàng. Global rate limit vẫn giữ nguyên, có thể trả 429 khi vượt giới hạn. CORS dành cho trình duyệt không yêu cầu bổ sung origin SePay cho callback server-to-server. Không sửa parser/signature/service Casso hoặc bất kỳ xử lý COD nào.

### Giới hạn chức năng của bản sửa

Đây là **tiếp nhận webhook có xác thực**, không phải chuyển hệ thống thanh toán từ Casso sang SePay. Webhook hợp lệ được giữ trong nhật ký hiện có với `action=sepay.webhook.received`, `module=payments`, `afterData.outcome=RECEIVED_PENDING_RECONCILIATION`.

**200 nghĩa là webhook đã được nhận và lưu, không có nghĩa đơn hàng đã được thanh toán.** Chưa có bước tự động đối soát SePay với đơn hàng. Không chuyển provider của giao dịch Casso sang SePay/MANUAL, không gọi lại handler Casso bằng chữ ký giả, không cập nhật payment/order/reservation/stock. Không nên coi lần Gửi thử thành công là nghiệm thu thanh toán SePay tự động. Casso và COD tiếp tục xử lý theo cơ chế hiện tại.

Không tạo bảng/index/enum/cột hoặc migration. Sau khi người dùng deploy và gửi webhook hợp lệ, service sẽ **thêm nhật ký nhận webhook vào `audit_logs` hiện có**. Chưa thực hiện thao tác ghi này trên Supabase production trong phiên sửa lỗi; kiểm thử ghi chỉ chạy PostgreSQL cô lập.

Nếu không lưu được biên nhận, trả 503 thay vì báo thành công rồi mất giao dịch. Không in secret, chữ ký, raw payload hay số tài khoản vào Render Logs. Biên nhận có thông tin giao dịch để nhân viên được phân quyền đối soát.

## Hướng dẫn deploy trên Render — người dùng thực hiện khi cho phép

1. Trong service **CMIDWEB**, mở deployment đang Live và ghi lại commit SHA/branch, Root Directory, Build Command và Start Command. So sánh với commit sắp deploy. Workspace hiện còn thay đổi tồn kho chưa commit và các báo cáo đã chuyển vị trí; **không commit/deploy toàn bộ workspace** cho bản sửa SePay. Chuẩn bị commit chỉ chứa các file SePay và các phần nối module/parser/env liệt kê trên, dựa trên phiên bản production đã xác minh. Chưa tự push hoặc deploy trong phiên này.
2. Vào Environment của đúng Render service, đặt biến backend `SEPAY_WEBHOOK_SECRET` bằng đúng Secret Key của cấu hình HMAC-SHA256 trong SePay Dashboard. Không dùng API key, `CASSO_WEBHOOK_SECRET`, dấu nháy thừa, giá trị che `****`, hoặc biến `VITE_*`. `.env` máy cá nhân không tự được đưa lên Render. Lưu và deploy theo luồng Render đang dùng; không cung cấp secret qua chat.
3. Giữ cấu hình deploy hiện tại nếu đúng monorepo. Với Root Directory ở root repo, blueprint hiện dùng:

   ```text
   Build: npm ci --include=dev && npm run build --workspace=backend
   Start: npm run start:prod --workspace=backend
   Health check: /api/ready
   ```

   Nếu service đã đặt Root Directory `apps/backend`, dùng blueprint backend hiện có thay vì thay root chỉ để xử lý webhook. Không thêm `migrate deploy`, `db push`, `reset` hoặc seed vào lệnh build/start cho bản sửa này.
4. Manual Deploy đúng commit đã kiểm tra. Trong startup logs cần có:

   ```text
   SepayWebhookModule dependencies initialized
   Mapped {/api/payments/sepay/webhook, POST} route
   ```

5. Khi deployment Healthy, thử request không có chữ ký để xác minh routing mà không tạo dữ liệu:

   ```sh
   curl -i --request POST \
     'https://cmidweb.onrender.com/api/payments/sepay/webhook' \
     --header 'Content-Type: application/json' \
     --data '{}'
   ```

   Kỳ vọng **401** nếu secret đã cấu hình. 404 nghĩa phiên bản mới chưa chạy hoặc đường dẫn sai. 503 với thông báo chưa cấu hình nghĩa thiếu secret. Không thay guard để biến request này thành 200.
6. Giữ URL Render ở trên trong SePay Dashboard, VietinBank, JSON, tiền vào, HMAC-SHA256. Bấm Gửi thử. Kỳ vọng **HTTP 200**, body `{"success":true}` và log `SePay webhook <id>: stored; pending reconciliation` (gửi lại thì `duplicate`). Nếu 401, kiểm tra hai header, giá trị secret khớp và đồng hồ server; không tắt xác minh chữ ký. Nếu 400, đối chiếu payload gửi thử với log giao dịch/response, không tự nới validation. Nếu 405 tiếp diễn, lưu nguyên URL, thời điểm gửi, response headers/body và đối chiếu HTTP request/startup logs của đúng deployment để tìm proxy/handler trả lỗi.
7. Kiểm tra callback Casso vẫn trả 401 khi thiếu chữ ký; không đổi cấu hình Casso/COD để thử SePay. Theo dõi cold start/response time. SePay cần phản hồi trong 30 giây. Có thể bật tùy chọn retry khi server trả lỗi ngoài 2xx trong cấu hình SePay do người dùng quản lý; không đổi tùy chọn nền tảng tự động trong phiên này.

Rollback: nếu bản mới có lỗi, đưa service về deployment tương thích đã kiểm tra, giữ nguyên dữ liệu/biên nhận. Phiên bản cũ chưa có route SePay sẽ trả 404; giữ lại các lần gửi thất bại để replay sau khi sửa. Không xóa audit logs hoặc đổi cấu hình thanh toán sang một provider chưa được nghiệm thu. Không chạy song song hai backend dùng để thử thanh toán thật.

## Kiểm thử

Các kiểm thử HTTP mới nằm trong `src/payments/sepay-webhook.spec.ts`. Tích hợp đầy đủ qua `createApiApp()`/AppModule và PostgreSQL cô lập nằm trong `test/sepay-postgres.e2e-spec.ts`; chỉ chạy khi `SEPAY_TEST_DATABASE_URL` trỏ tới localhost và database có tên dành riêng kiểm thử.

Phạm vi: đúng POST/prefix; bytes JSON gốc với Unicode/whitespace; payload bị sửa; thiếu/sai chữ ký; timestamp cũ/tương lai; thiếu secret; JSON sai/định dạng không hỗ trợ/body quá lớn; payload giao dịch sai; gửi lại đồng thời; xung đột cùng ID; lưu biên nhận thất bại không ACK; controller Casso vẫn nhận đúng header/body riêng. Không dùng secret thật cho test.

Kết quả kiểm tra cuối:

| Kiểm tra | Kết quả |
| --- | --- |
| Toàn bộ backend unit tests | 28 suites, 135 tests đạt; gồm 14 test HTTP SePay mới |
| SePay + Casso PostgreSQL integration | 2 suites, 12 tests đạt; gồm 4 test SePay mới |
| Typecheck backend `tsc --noEmit` | Đạt |
| ESLint các file SePay mới và bài integration mới | Đạt, 0 lỗi/cảnh báo |
| Nest build | Đạt; xuất vào `/tmp/cmid-inventory-backend-build`, không ghi đè `dist` đang chạy |
| `git diff --check` | Đạt |

Log lỗi body quá lớn và lỗi lưu biên nhận trong bài kiểm thử là lỗi chủ động mô phỏng; test đã xác nhận trả 413/503 đúng. PostgreSQL test chỉ chạy tại database localhost dành riêng đã có; không tạo database mới, không gọi Supabase production để ghi thử. Các bảng order/product/payment/reservation/Casso có số bản ghi không đổi trong bài kiểm tra nhận webhook; source service mới chỉ truy cập audit log. Không có diff mới trong Prisma Schema, orders hoặc Casso. Tiến trình localhost cổng 3000 (PID 90068) không bị khởi động lại; backend production chưa deploy và chưa nghiệm thu Gửi thử trên Render sau bản sửa.

## Tài liệu chính thức đã đối chiếu

- [SePay: xác thực webhook HMAC-SHA256](https://developer.sepay.vn/vi/sepay-webhooks/xac-thuc) — hai header, timestamp, raw body và công thức HMAC.
- [SePay: tích hợp webhook](https://developer.sepay.vn/vi/sepay-webhooks/tich-hop-webhook) — payload, phản hồi 200/201 + `success: true`, chống trùng bằng transaction ID.
- [SePay: xử lý lỗi](https://developer.sepay.vn/vi/sepay-webhooks/xu-ly-loi) — phân biệt 401/404/405 và điều kiện retry.
- [SePay: tạo webhook và Gửi thử](https://developer.sepay.vn/vi/sepay-webhooks/tao-webhook) — payload mẫu không chứng minh đã xử lý giao dịch thật.
