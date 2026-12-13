# Bàn giao deploy Render — SePay giai đoạn 2

Ngày 13/12/2026. Người dùng tự deploy; agent chỉ chuẩn bị commit và hướng dẫn, chưa push, chưa gọi deploy hook, chưa đổi cấu hình Render/Vercel.

## Trạng thái đã hoàn tất

- Supabase đúng project đã có enum SEPAY và cột JSONB payment_config. Migration `20261212150000_payment_provider_settings` đã được ghi nhận bằng Prisma với checksum đúng; 39 migration up to date, schema diff không có khác biệt. **Không chạy lại SQL, migrate deploy, db push hoặc reset trong lần deploy này.**
- Backend localhost trên cổng 3000 đã có GET/PATCH `/api/site-settings/payments`. Người dùng đã xác nhận giao diện hiện đầy đủ và chọn SePay, lưu rồi tải lại giữ nguyên.
- Đọc độc lập database xác nhận `provider=SEPAY`, `vietqrEnabled=false`, `codEnabled=true`. Giữ nguyên thông tin ngân hàng đã lưu.
- Public webhook: `https://cmidweb.onrender.com/api/payments/sepay/webhook`. Biến BACKEND_PUBLIC_URL cục bộ đã được đặt về origin Render để nút copy hiển thị đúng URL công khai; Frontend vẫn gọi API localhost. File `.env` không nằm trong commit.
- Render chưa có Backend giai đoạn 2: kiểm tra endpoint cấu hình hiện trả 404. Vì vậy VietQR giữ tắt tới khi cập nhật đúng code và nhận webhook kiểm tra mới.

## 1. Đưa commit lên GitHub khi bạn sẵn sàng

Dùng SHA commit giai đoạn 2 được bàn giao trong tin nhắn. Nếu chưa có commit mới sau đó, xem SHA bằng:

```sh
git rev-parse HEAD
```

Đẩy đúng commit lên một nhánh riêng, không cần đẩy main hoặc deploy Frontend:

```sh
git push origin HEAD:refs/heads/cmid-sepay-phase2-20261213
```

Lệnh trên dành cho lúc HEAD còn chính là commit giai đoạn 2. Nếu đã có commit khác, thay HEAD bằng SHA được bàn giao. Không push thẳng main khi chưa muốn kích hoạt pipeline production khác đang theo dõi main.

## 2. Chuẩn bị service CMIDWEB

Trong Render, mở đúng service Backend **CMIDWEB**. Ghi lại SHA đang Live để theo dõi, giữ VietQR tắt trong thời gian chuyển phiên bản. Phối hợp cửa sổ triển khai và dừng writer cũ theo phương án vận hành đã chốt; Backend localhost đang nối database chung cũng cần được dừng khi chuyển quyền ghi. Không chạy đồng thời hai phiên bản khác nhau để thử thanh toán thật.

Giữ Root Directory hiện có nếu đang đúng. Với cấu hình monorepo ở root repository, source có:

```text
Build Command: npm ci --include=dev && npm run build --workspace=backend
Start Command: npm run start:prod --workspace=backend
Health Check: /api/ready
```

Không thêm lệnh migration/seed vào build hoặc start. Build đã generate Prisma Client và đóng gói CA. Nếu service hiện dùng Root Directory `apps/backend`, giữ quy trình build tương ứng đã có thay vì đổi Root Directory trong lần này.

Biến môi trường Backend cần kiểm tra:

| Biến | Giá trị/cách dùng |
| --- | --- |
| SEPAY_WEBHOOK_SECRET | Giữ secret đã cấu hình, phải trùng webhook Live trên SePay; không đưa vào frontend hoặc tin nhắn |
| BACKEND_PUBLIC_URL | Có thể đặt `https://cmidweb.onrender.com`; nếu bỏ trống, code dùng RENDER_EXTERNAL_URL do Render cấp |
| DATABASE_URL / DIRECT_URL / SUPABASE_DB_CA_FILE | Giữ kết nối Supabase hiện tại và xác minh TLS hiện có |
| CASSO_* | Giữ để xử lý đơn Casso cũ; không đổi secret/tài khoản chỉ vì chuyển đơn mới sang SePay |

Không cần bổ sung SePay API token cho luồng webhook này. CASSO_WEBHOOK_MODE không khóa đơn SePay mới.

## 3. Deploy đúng commit Backend

Trong service: **Deploys → Manual Deploy → Deploy a specific commit**, dán đúng SHA giai đoạn 2 đã đưa lên GitHub rồi chọn Deploy Commit. Không chọn Restart Service hoặc Deploy latest commit nếu nhánh service vẫn đang trỏ tới code cũ. Render hỗ trợ lấy commit cụ thể từ repository đã liên kết và tắt auto-deploy khi dùng lựa chọn này. [Tài liệu Render](https://render.com/docs/deploys#deploying-a-specific-commit).

Chờ deployment Healthy, kiểm tra startup logs có:

```text
Mapped {/api/site-settings/payments, GET} route
Mapped {/api/site-settings/payments, PATCH} route
Mapped {/api/site-settings/payments/methods, GET} route
Mapped {/api/payments/sepay/webhook, POST} route
```

Thử các request chỉ đọc:

```sh
curl -i https://cmidweb.onrender.com/api/ready
curl -i https://cmidweb.onrender.com/api/site-settings/payments
curl -i https://cmidweb.onrender.com/api/site-settings/payments/methods
```

Kỳ vọng lần lượt: **200**, **401 khi chưa đăng nhập** (chứng minh route đã có, không còn 404), **200** với chuyển khoản false/COD true theo cấu hình đã lưu. Không bỏ guard để biến request thiếu đăng nhập thành 200.

## 4. Gửi thử SePay rồi bật VietQR trong Admin

1. Giữ webhook SePay **Live**, VietinBank cá nhân, tiền vào, JSON, HMAC-SHA256, URL Render ở trên. Secret phải khớp biến môi trường Render và backend localhost nếu còn dùng Admin localhost.
2. Bấm **Gửi thử** sau khi Render đã chạy code mới. Kỳ vọng HTTP 200 và `{"success":true}`. Bản mới ghi metadata khóa hiện tại ngay cả khi nhận lại payload đã có từ phiên bản cũ; không cần xóa receipt cũ. Gửi thử không xác nhận đơn đã thanh toán.
3. Nếu đã dừng Backend localhost trong cửa sổ deploy, khởi động lại đúng phiên bản khi cổng 3000 trống:

   ```sh
   npm run start:prod --workspace=backend
   ```

4. Tải lại **Admin localhost → Cấu hình hệ thống → Thanh toán và đối soát**. Kiểm tra SePay vẫn được chọn, tài khoản nhận tiền đúng, mục “Webhook đã xác minh khóa hiện tại” có thời điểm mới. Nút Kiểm tra kết nối là một phép kiểm tra callback nội bộ riêng, không thay thế bước gửi thử từ SePay.
5. Bật **VietQR**, giữ COD theo nhu cầu, bấm **Lưu cấu hình thanh toán** rồi tải lại. Nếu Backend trả lỗi chưa xác minh khóa hiện tại, kiểm tra secret/đúng deployment và gửi thử lại; không sửa DB receipt hoặc bỏ validation để vượt lỗi.
6. Nếu bật lọc mã trên SePay, cấu hình prefix `SEVQR`, hậu tố 18 ký tự. Checkout đơn mới lấy đúng ngân hàng, tài khoản, số tiền và mã SEVQR duy nhất.
7. Kiểm tra `/api/site-settings/payments/methods` trả `bankTransferEnabled=true`; đây là kết quả lấy từ cấu hình và điều kiện Backend, không gán cứng ở Frontend.

Người dùng tự quyết định và thực hiện giao dịch thật nhỏ để nghiệm thu tiền vào. Đơn chỉ PAID sau khi HMAC/tài khoản/ngân hàng/mã/số tiền/thời hạn đều khớp; webhook 200 đơn lẻ không phải bằng chứng thu tiền. Kiểm tra giữ hàng CONSUMED, tồn giảm một lần, gửi lại webhook và hoàn thành giao hàng không trừ thêm.

Giao diện production trên Vercel chưa được deploy trong bàn giao này. Source mới của Checkout và Admin đã có trong cùng commit để review; triển khai Frontend production là bước riêng do người dùng quyết định. Không đổi API base URL của localhost chỉ để che lỗi phiên bản Backend.

## Khi có lỗi

- Cấu hình vẫn 404: sai commit/service hoặc deployment mới chưa Live. Kiểm tra SHA và startup logs trước khi sửa code hay DB.
- Webhook 401: kiểm tra secret, timestamp và body gốc; giữ nguyên HMAC validation.
- Callback nội bộ 200 nhưng chưa có bằng chứng khóa từ SePay: dùng Gửi thử trên đúng webhook Live; không mở chuyển khoản bằng dữ liệu mô phỏng.
- Nếu cần dừng nhận đơn mới: tắt VietQR trong Admin, giữ COD theo lựa chọn. Không sửa pending intent hoặc xóa lịch sử Casso.
- Giữ nguyên enum/cột/lịch sử đã đồng bộ. Khi đã có payment SEPAY, không rollback về Prisma Client cũ không biết enum SEPAY; dùng bản tương thích hoặc sửa tiến.

Chi tiết thay đổi, kết quả kiểm thử và xử lý đơn cũ: [PAYMENT_PROVIDER_TRANSITION.md](PAYMENT_PROVIDER_TRANSITION.md).
