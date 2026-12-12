# Nghiệm thu trang Dự toán công trình

## Phạm vi

Trang `/du-an/du-toan` được tổ chức thành ba bước: thiết lập không gian, lựa chọn vật liệu và tổng hợp. Ảnh phòng sử dụng các ảnh dự án hiện có của CMID. Sơ đồ phòng, danh sách khu vực, tìm kiếm/lọc catalogue, chỉnh phạm vi và hao hụt, giỏ hàng, PDF, báo giá và tổng quan mobile nằm trong phạm vi trang dự toán. Các thay đổi mã nguồn của đợt này giới hạn ở trang, component và CSS riêng của dự toán, mô hình bản nháp/tính diện tích dành cho dự toán và kiểm thử liên quan; không sửa header, footer, điều hướng, so sánh, theme provider, database schema hay backend.

## Nghiệp vụ

- Phòng hình chữ nhật: sàn = dài × rộng; trần bằng sàn; tường = 2 × (dài + rộng) × cao trừ diện tích cửa. Nếu chỉ nhập diện tích sàn trực tiếp thì không suy đoán diện tích tường. Có thể dùng diện tích nhập tay riêng cho hạng mục.
- Dùng cấu hình quy cách và bộ tính vật liệu hiện có; hao hụt và số lớp được tính trước khi làm tròn lên theo đơn vị bán. Mỗi hạng mục của từng phòng được làm tròn riêng, không tự bù phần dư giữa các phòng. Các sản phẩm chưa có cấu hình tính diện tích yêu cầu nhập số lượng thủ công.
- Bản nháp lưu trên thiết bị bằng localStorage; dữ liệu version 1 đã có được đọc lại, giữ diện tích nhập tay. Giá và tồn kho tiếp tục được kiểm tra lại trước khi thêm giỏ; sản phẩm báo giá tiếp tục dùng API báo giá hiện tại. Khóa chống gửi trùng có tính cả địa chỉ công trình.
- PDF gồm danh sách khu vực, sản phẩm, số lượng, chi phí xác định và hạng mục chưa xác định. Tổng tiền không tự giả định VAT, vận chuyển hoặc nhân công.

## Kết quả kiểm tra

- `npm run test --workspace=frontend`: 41 tệp, 135 kiểm thử đạt, bao gồm diện tích tường và loại trừ, nhập trực tiếp, làm tròn riêng từng phòng, khôi phục bản nháp, giỏ hàng, thử lại báo giá, xem/xóa hạng mục, mở/đóng bảng mobile và tạo nội dung PDF (PDF được mock trong kiểm thử).
- `npm run test --workspace=backend -- --runInBand`: 25 bộ, 114 kiểm thử đạt.
- `npm run test:typecheck --workspace=frontend`: đạt. `npm run build --workspace=frontend`: đạt; Vite vẫn cảnh báo kích thước một số chunk.
- ESLint các tệp dự toán và kiểm thử thay đổi: đạt. `npm run lint --workspace=frontend` chưa đạt do ba lỗi tại `NguoiDungProvider.tsx` và `TrangDangNhap.tsx`, nằm ngoài phạm vi dự toán.
- Kiểm tra hồi quy bằng bộ test frontend và backend; không thay đổi các component dùng chung trong đợt này.

## Chưa xác minh được trong phiên

Công cụ trình duyệt không khởi tạo được nên chưa chụp được ảnh trước/sau và chưa xác minh trực quan hay thao tác kéo thực tế trên desktop, tablet, mobile, Light Mode và Dark Mode. Bộ kiểm thử giao diện dùng jsdom không thay thế được kiểm tra hiển thị trên thiết bị thật. Chưa gửi yêu cầu báo giá thực hoặc tạo đơn hàng thật; các luồng đó được kiểm thử bằng mock và giữ nguyên các kiểm tra dữ liệu hiện có.

- Điều chỉnh lọc vật liệu: hiển thị toàn bộ catalogue theo mặc định, chọn Tất cả để bỏ bộ lọc, hoặc chọn không gian để xem sản phẩm gợi ý theo danh mục và tên. Vật liệu xây dựng thông dụng hiện ở các không gian; không gian tùy chỉnh không bị giới hạn. Vì catalogue chưa có trường gắn sản phẩm với loại phòng, đây là gợi ý và có thể xem lại toàn bộ bằng Tất cả.
