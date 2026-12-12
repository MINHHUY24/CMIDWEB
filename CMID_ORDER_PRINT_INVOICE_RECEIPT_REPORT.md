# Báo cáo triển khai in phiếu bán hàng CMID

Ngày kiểm tra: 12/12/2026

## 1. Hiện trạng trước triển khai

Admin có danh sách và dialog chi tiết đơn hàng; API `GET /orders/admin` được bảo vệ bởi `JwtAuthGuard`, `PermissionsGuard` và quyền `order.view`. Order lưu snapshot thông tin liên hệ, địa chỉ, tên/SKU/đơn giá/số lượng/thành tiền và các tổng, thuế, giảm giá, phí giao hàng. Refund lưu trạng thái xử lý; giao dịch Casso chỉ được đánh dấu đã thu sau đối soát backend. Chưa có luồng in phiếu từ dialog đơn hàng. Tệp yêu cầu được cung cấp chỉ chứa văn bản, không có ảnh mẫu đính kèm; trang tham chiếu không truy cập được qua công cụ tra cứu.

## 2. Phạm vi đã triển khai

Nút IN PHIẾU mở dialog xem trước lồng trên chi tiết đơn; có chọn A4/K80/K58, zoom, vừa chiều rộng, bật/tắt ảnh và chữ ký cho A4, ghi chú, in và lưu PDF qua hộp thoại trình duyệt. Lựa chọn khổ giấy được nhớ trong localStorage; không lưu thông tin đơn hàng ở đó. Dialog con đóng mà không unmount dialog chi tiết. Không phát hành hóa đơn điện tử/VAT.

## 3–4. Tệp mới và đã sửa

- Mới: `apps/frontend/src/views/pages/admin/order-print/OrderPrintData.ts`, `OrderPrintDocument.tsx`, `OrderPrintPreview.tsx`, `order-print-document.css`, `order-print-preview.css`; `apps/frontend/tests/order-print.test.tsx`; báo cáo này.
- Sửa: `apps/backend/src/orders/orders.service.ts`; `apps/frontend/src/models/admin-workspace.ts`, `apps/frontend/src/services/order.service.ts`, `apps/frontend/src/views/pages/admin/GiaoDienThuongMaiQuanTri.tsx`, `apps/frontend/tests/order-service.test.ts`.
- Workspace vốn có nhiều thay đổi ngoài phạm vi yêu cầu; không ghi chúng là thay đổi của chức năng in.

## 5–8. Kiến trúc và mẫu in

`OrderPrintData` chuẩn hóa dữ liệu chung; `OrderPrintDocument` dựng cùng nội dung cho màn hình và bản in; `OrderPrintPreview` sao chép nội dung thực tế vào iframe cô lập cùng CSS, đợi ảnh/font hoặc timeout rồi gọi hộp thoại in. A4 rộng 210 mm, chiều cao tối thiểu 297 mm, có bảng, ảnh tùy chọn và chữ ký. K80 và K58 có bố cục bill riêng, chiều rộng lần lượt 80 mm và 58 mm, chữ tự xuống dòng, không có ảnh sản phẩm/chữ ký. CSS in A4 lặp thead khi trình duyệt hỗ trợ và hạn chế ngắt hàng. Thu phóng chỉ ảnh hưởng màn hình.

Bản xem trước A4 hiện là một tờ liên tục có chiều cao tối thiểu A4, không phân trang chính xác thành từng tờ trên màn hình. Việc ngắt nhiều trang được trình duyệt thực hiện khi in; chưa xác minh thực tế hoặc chụp ảnh cho trường hợp nhiều trang.

## 9–11. Dữ liệu, khách hàng, thanh toán và hoàn tiền

Dữ liệu lấy từ API đơn quản trị hiện có. Giá, SKU, tên, số lượng và thành tiền lấy snapshot của OrderItem; ảnh là ảnh catalogue hiện tại, có thể bị thiếu. Thông tin liên hệ và địa chỉ lấy snapshot Order, không dùng hồ sơ hiện tại. Schema không lưu snapshot người đặt và người nhận riêng, biến thể, cửa hàng xử lý hay phương thức giao nhận riêng; không giả định dữ liệu đó. Thiết lập doanh nghiệp dùng site settings hiện hành với fallback chính thức của dự án; website và mã đăng ký lấy từ `company-contact.ts`.

API admin trả thêm duy nhất số tiền và trạng thái giao dịch để tổng hợp các giao dịch `PAID`, `PARTIALLY_REFUNDED`, `REFUNDED`; giao dịch chờ/thất bại không được tính. Đơn cũ có trạng thái đã thanh toán nhưng thiếu giao dịch xác nhận hiển thị chưa cập nhật. Số đã hoàn dùng `Order.refundedAmount`, chỉ tăng khi backend hoàn tất xử lý hoàn; yêu cầu đang chờ không được tính thành tiền hoàn. Số còn phải thanh toán không được suy diễn khi đơn hủy/trả, có hoàn tiền hoặc đang có yêu cầu hoàn tiền. Giá trị thiếu/không hợp lệ hiển thị chưa cập nhật. Không can thiệp Casso, tồn kho hay luồng hoàn tiền.

## 12–14. Backend, database và phân quyền

`adminOrderInclude` chọn thêm `amount` và `status` của payment transactions, không trả mã giao dịch/tài khoản qua trường mới. Không có endpoint mới, migration hay thay đổi schema. Quyền truy cập vẫn theo endpoint quản trị có sẵn; không có URL công khai cho phiếu. Không có audit log mới và không khẳng định kết quả in thành công.

## 15–16. Kiểm thử và build

- Backend unit: 25 suite, 114 test đạt.
- Backend integration/e2e: 1 suite đạt, 3 suite bị bỏ qua; 17 test đạt, 37 test bị bỏ qua. Không coi các test bỏ qua là đã kiểm chứng.
- Frontend: chạy lại toàn bộ đạt 43 tệp/145 test; test in và service mới/chỉnh sửa chạy riêng đạt 9 test.
- Build frontend và backend đạt; frontend test typecheck đạt. Vite cảnh báo một số bundle lớn.
- ESLint các tệp frontend liên quan đạt. Lint toàn frontend thất bại do 3 lỗi ở `NguoiDungProvider.tsx` và `TrangDangNhap.tsx`; lint toàn backend thất bại với nhiều lỗi có sẵn ở các module/test khác. Không tự sửa các phần ngoài phạm vi.
- `git diff --check` toàn workspace báo trailing whitespace trong tệp Prisma được sinh và đã có thay đổi trong workspace; không tự chỉnh các thay đổi sẵn có.

## 17. Ảnh giao diện

Chưa có ảnh chụp. Không thể khởi tạo công cụ Browser trong môi trường phiên này; vì vậy chưa kiểm tra trực quan desktop/tablet/mobile, light/dark hoặc PDF thực tế.

## 18. Sử dụng

Vào Quản lý đơn hàng, mở chi tiết, chọn **IN PHIẾU**, chọn khổ và kiểm tra bản xem trước. Chọn **IN NGAY** để mở hộp thoại in, hoặc **LƯU PDF** rồi chọn “Lưu dưới dạng PDF” trong hộp thoại. Với máy in nhiệt cần chọn đúng khổ giấy/driver tương ứng. Đóng xem trước để trở lại đơn hàng.

## 19. Hạn chế và kiểm tra còn lại

Chưa kiểm tra trên trình duyệt thật, in/PDF thật, máy in nhiệt vật lý, phân trang A4 nhiều trang, khả năng đọc đen trắng, các kích thước màn hình và các luồng xác thực cụ thể. Các hành vi phụ thuộc driver gồm khổ giấy cuộn và chiều dài trang cần được kiểm tra tại thiết bị. Không thể phân biệt người đặt/người nhận hoặc hiển thị biến thể, phương thức giao nhận, cửa hàng khi schema snapshot không có dữ liệu tương ứng. Không có QR tra cứu. Ảnh sản phẩm được lấy từ catalogue hiện tại chứ không phải snapshot tại thời điểm mua. Không kết luận đã xác nhận đầy đủ mọi kịch bản trong yêu cầu.

## 20. Báo cáo tốt nghiệp, Use Case và ERD

Có thể bổ sung Use Case “Xem trước và in phiếu bán hàng” dưới quyền xem đơn hàng, gồm chọn khổ, zoom, in/lưu PDF; ghi rõ phiếu không phải hóa đơn điện tử. ERD không cần bảng mới; có thể mô tả Order → OrderItem, PaymentTransaction, Refund hiện có và giới hạn snapshot người nhận.
