# Đồng bộ trạng thái đơn hàng và thanh toán CMID

Ngày 12/12/2026. Kết quả là thay đổi source trong workspace; chưa triển khai, chưa khởi động lại backend localhost kết nối Supabase production, chưa thay đổi dữ liệu hoặc cấu trúc production.

## Nguyên nhân và cách xử lý

Trước thay đổi này, backend chặn chuyển `COMPLETED` khi COD còn `PENDING`; admin phải xác nhận thu tiền bằng một thao tác riêng. Dữ liệu cũ cho thấy các phiên bản/đường chuyển trạng thái trước đây có thể ghi `COMPLETED` mà không ghi nhận thu tiền. Trạng thái hoàn thành không tự chứng minh khách đã trả tiền.

- Với COD đang `SHIPPING/PENDING`, admin có quyền `order.update` và `payment.update` chọn hoàn thành, sau đó xác nhận đã giao và thu đủ tiền. Frontend gửi `confirmCodReceived=true`; backend kiểm tra quyền và điều kiện, khóa order/reservation, tạo một giao dịch `MANUAL/PAID` với mã duy nhất `MANUAL-PAY-{orderId}`, cập nhật `COMPLETED/PAID` và lịch sử có ghi nhận xác nhận COD trong cùng transaction. Hai request đồng thời hoặc gửi lại không tạo thêm giao dịch và không trừ kho lần nữa. Nếu xác nhận bị từ chối hoặc thiếu, không thay đổi đơn. COD `FAILED` không được tự chuyển thành đã thanh toán.
- Với chuyển khoản, trạng thái `PAID` đơn thuần không đủ: trước khi hoàn thành, backend yêu cầu một giao dịch Casso thuộc đơn, đúng tổng tiền, ở `PAID` hoặc `PARTIALLY_REFUNDED`, có mã giao dịch và có sự kiện Casso `PAID` tương ứng cùng số tiền. Một xác nhận `MANUAL` đơn lẻ, hoặc một bản ghi `PAID` cũ thiếu sự kiện, không tự được coi là giao dịch trực tuyến đã xác minh; cần đối soát trước. Quy tắc này có thể chặn hoàn thành một số đơn cũ đã được xác nhận thủ công, không tự suy đoán ngoại lệ.
- Hủy và hoàn tiền tiếp tục dùng các luồng, khóa, chứng từ và kiểm tra hiện có. `REFUNDED` hoặc `PARTIALLY_REFUNDED` có thể hợp lệ đối với đơn đã được thanh toán trước đó; không tự biến hoàn tiền thành chưa thanh toán hoặc nhập hàng. Backend không cho thao tác mới tạo `COMPLETED/PENDING` hoặc `COMPLETED/FAILED`; bản ghi lịch sử sai không được sửa ngầm.
- Trang danh sách/chi tiết quản trị cập nhật từ response của cùng API; lịch sử mua hàng đọc trạng thái từ API khách hàng. Doanh thu trong báo cáo frontend hiện dựa trên trạng thái thanh toán và tổng trừ tiền hoàn; giao dịch COD mới được ghi cùng transaction nên các màn hình nhận cùng kết quả khi tải dữ liệu mới. Báo cáo hiện vẫn dựa vào trạng thái đối với những đơn cũ đã đánh dấu PAID nhưng thiếu chứng từ trong hệ thống; không khẳng định số lịch sử đó đã được kiểm toán.

## Đối soát chỉ đọc các đơn cũ

Truy vấn production chạy read-only, đối chiếu `orders`, `payment_transactions`, `refunds`, `casso_webhook_events` và lịch sử trạng thái; không sử dụng trạng thái hiển thị làm bằng chứng thu tiền. Kết quả tại thời điểm kiểm tra:

| Đơn | Phương thức | Thanh toán | Tổng | Bằng chứng trong hệ thống |
|---|---|---|---:|---|
| `CMID-0f74e803304a4cc29cc8190e040a8306` | COD | PENDING | 13.750 | Không có giao dịch hoặc hoàn tiền; lịch sử có AWAITING_DELIVERY → COMPLETED. |
| `CMID-270fd54b7ba14bd9a46e0b25c3cbd689` | COD | PENDING | 11.000 | Không có giao dịch hoặc hoàn tiền; chuyển PENDING_CONFIRMATION → COMPLETED. |
| `CMID-4238420c82894172837b607a928d6765` | COD | PENDING | 11.990.000 | Không có giao dịch hoặc hoàn tiền; lịch sử có SHIPPING → COMPLETED. |
| `CMID-5e5eb29502f043f89942c3c46d5a8cff` | COD | PENDING | 11.000 | Không có giao dịch hoặc hoàn tiền; chuyển PENDING_CONFIRMATION → COMPLETED. |
| `CMID-9678646a44ab426bb72e68bfdf26c212` | COD | PENDING | 27.720.000 | Không có giao dịch hoặc hoàn tiền; chuyển PENDING_CONFIRMATION → COMPLETED. |
| `CMID-a8438dc716c64ed886bd27a90dcb2de4` | BANK_TRANSFER | FAILED | 11.000 | Có giao dịch Casso FAILED, không có event Casso thành công; lịch sử có CANCELLED → COMPLETED. |

Không có dữ liệu trên đủ chứng minh đã thu tiền hay chưa giao hàng. Cần đối chiếu từng đơn với biên nhận COD/đơn vị vận chuyển hoặc sao kê ngân hàng và người phụ trách; chỉ đề xuất cách sửa riêng sau khi có bằng chứng và xác nhận của chủ hệ thống. Không tự đánh dấu PAID, tạo giao dịch tài chính giả, hủy đơn hoặc thay đổi số liệu lịch sử.

## Database và triển khai

Đã dùng transaction PostgreSQL cho các thay đổi mới, không thêm migration hay sửa `_prisma_migrations`. Database hiện vẫn chứa sáu bất thường trên và backend production cũ có thể tiếp tục ghi theo logic cũ, nên **chưa thể khẳng định ràng buộc toàn database đã được bảo đảm**. Một CHECK constraint ở database chưa được tạo: các bản ghi hiện tại không thỏa điều kiện và cần đánh giá tác động đến các writer cũ, luồng hoàn tiền và kế hoạch xử lý lịch sử trước khi đề xuất thay đổi schema.

Các thay đổi tồn kho cùng workspace còn yêu cầu chuyển đổi phối hợp, không chạy backend cũ và mới cùng ghi Supabase. Chưa tự deploy Render/Vercel hoặc khởi động lại backend. Vite localhost có thể đã tự cập nhật giao diện, trong khi backend vẫn là bản cũ.

## Kiểm thử

Trên PostgreSQL cô lập: **42 test HTTP/PostgreSQL đạt, 1 test chờ hết hạn theo đồng hồ thực bị bỏ qua**. Bao gồm COD không xác nhận, xác nhận không đủ quyền, xác nhận đồng thời/lặp không tạo hai biên nhận, lỗi tạo giao dịch làm rollback trạng thái, kiểm tra response admin và API khách hàng, webhook Casso mô phỏng có chữ ký, PAID giả thiếu chứng cứ bị chặn, hủy, hoàn tiền và tồn kho liên quan. Không thực hiện giao dịch ngân hàng thật.

Toàn bộ backend: **26 suite/118 unit test đạt**. Toàn bộ frontend: **45 tệp/151 test đạt**; sau đó bổ sung kiểm thử đối chiếu doanh thu COD và chạy lại **13 test liên quan đạt**, gồm xác nhận COD, từ chối xác nhận, thiếu quyền, gửi payload và lịch sử đơn của khách. Build Nest và frontend, typecheck frontend đạt; đầu ra build đặt trong `/tmp` để không ghi đè backend đang hoạt động. Vite báo cảnh báo bundle lớn. Chưa kiểm thử bằng phiên trình duyệt Admin thực hoặc triển khai production.

Script kiểm tra chỉ đọc: `apps/backend/scripts/inventory-lifecycle-audit.cjs`.
