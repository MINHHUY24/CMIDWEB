# Báo cáo triển khai và kiểm thử CMID

Ngày: 10/12/2026 (giờ Việt Nam)

**Trạng thái: chưa đủ điều kiện nghiệm thu toàn bộ theo tài liệu yêu cầu.** Source đã có các luồng và kiểm thử được mô tả bên dưới, nhưng còn các giới hạn quan trọng ở phần cuối báo cáo; chưa có kiểm thử trình duyệt thực tế và kiểm thử E2E đầy đủ. Migration đã được thử trên PostgreSQL tạm độc lập; không triển khai hay chạy migration trên database production và không commit/push.

## Hiện trạng và dữ liệu tham chiếu

- Monorepo React/Vite, NestJS và Prisma/PostgreSQL. Các sản phẩm có `Product`, danh mục phẳng, thương hiệu, `technicalSpecifications`, hình ảnh, model 3D, đơn vị bán, giá, `saleType`, trạng thái và tồn kho theo cửa hàng. Không thấy model biến thể sản phẩm riêng hoặc quan hệ phân cấp category trong schema.
- Giỏ hàng hiện được quản lý bằng context/localStorage; checkout và đơn hàng có xác minh tại server. Yêu cầu báo giá dùng API hiện có, có đăng nhập và chỉ nhận sản phẩm `REQUEST_QUOTE` đang `ACTIVE`. Admin có permission `product.update`; lưu sản phẩm dùng lại controller hiện có.
- Đã đọc văn bản đính kèm và đối chiếu bảy ảnh tham chiếu người dùng gửi trong hội thoại. Các ảnh CellphoneS chỉ được dùng cho tương tác, ảnh CMID cho vị trí và nhận diện. Không tìm thấy thư mục `images/` chứa bộ ảnh tương ứng trong workspace.
- Browser plugin không khởi tạo được trong môi trường này (lỗi import `node:process`); công cụ truy cập web cũng không mở được website production. Vì vậy không có ảnh chụp kiểm thử thật, không xác nhận được bố cục/hành vi trên các kích thước hoặc hai theme bằng trình duyệt.

## Source đã thay đổi

- `apps/backend/prisma/schema.prisma`, `apps/backend/prisma/migrations/20261210120000_product_planning_config/migration.sql` và các file Prisma client được sinh lại: thêm `isComparable` mặc định true, `materialCalculatorEnabled` mặc định false, `materialCalculatorConfig` JSON cho Product; thêm `requestKey`, `requestHash` và unique theo khách/khóa cho yêu cầu báo giá. Migration chỉ thêm cột, không xóa dữ liệu. **Backend sau thay đổi cần database đã áp dụng migration này; đã thử trên PostgreSQL tạm, chưa áp dụng vào Supabase hay production.**
- `apps/backend/src/products/{products.controller.ts,products.service.ts,admin-product-catalog.ts,dto/save-product.dto.ts}`: đọc/lưu cấu hình trong API sản phẩm và admin catalogue, kiểm tra cấu hình khi bật, bổ sung `GET /products/comparison?ids=...`. Endpoint giới hạn 1–3 ID khác nhau, lọc trạng thái/cờ và yêu cầu sản phẩm có danh mục, chỉ select dữ liệu cần thiết, ẩn giá của sản phẩm báo giá, không tải model 3D. Có thể so sánh sản phẩm khác danh mục.
- `apps/backend/src/quotations/{quotations.service.ts,dto/create-quotation-request.dto.ts}` và `apps/frontend/src/services/quotation.service.ts`: khóa idempotency tùy chọn cho luồng dự toán; cùng khóa/cùng nội dung trả lại yêu cầu đã tạo, khác nội dung trả lỗi conflict. Với yêu cầu có khóa, server đối chiếu đơn vị bán. Các client cũ không gửi khóa vẫn dùng quy tắc hiện tại.
- `apps/frontend/src/models/product.ts`, `services/product.service.ts` và `views/pages/admin/TrinhSuaSanPhamQuanTri.tsx`: nối hai checkbox sau checkbox nổi bật, giữ cấu hình cũ khi tắt calculator, cấu hình độ phủ trên một đơn vị bán, hao hụt và số lớp sơn. Phân quyền dùng lại API lưu sản phẩm hiện có.
- `controllers/state/{ComparisonContext.tsx,comparison-context.ts}`, `views/components/product/ComparisonControls.tsx`, `views/pages/TrangSoSanh.tsx`: state ID trong localStorage, đồng bộ API khi chọn/chuyển route/focus (có `services/comparison.service.ts` tương thích backend cũ), nút chọn trên trang chi tiết (không đặt trong card), pill/panel, trang `/so-sanh`, tiếp nhận ID trong liên kết, chọn thay/thêm, lọc khác biệt và bảng cột cuộn ngang. Quy đổi khác biệt chỉ hỗ trợ một tập đơn vị rõ ràng trong `models/planning/normalize-comparison.ts`.
- `models/planning/{material-calculator.ts,estimate-draft.ts}`, `views/components/product/MaterialCalculator.tsx`, `views/components/common/BottomSheet.tsx`, `views/pages/TrangChiTietSanPham.tsx`, `views/pages/TrangYeuCauBaoGia.tsx`: công thức dùng chung, nhập diện tích hoặc kích thước, loại trừ, áp dụng số lượng theo tồn khả dụng, chuyển dữ liệu sang form báo giá hoặc thêm bản nháp dự toán. Calculator dùng sheet mobile có handle kéo, Escape, khóa cuộn và khôi phục focus; cần kiểm tra gesture thực tế.
- `views/pages/TrangDuToan.tsx`, `views/components/layout/DauTrang.tsx`, `views/components/common/SiteSeo.tsx`, `routes/DieuHuongUngDung.tsx`: route `/du-an/du-toan`, menu Dự án desktop/mobile, dự toán nhiều khu vực và hạng mục, lưu bản nháp phiên bản 1 bằng ID/đầu vào, đọc catalogue mới khi mở, xuất PDF qua pdfmake, gom các sản phẩm mua trực tiếp vào giỏ và gửi nhóm báo giá vào API hiện tại. Địa chỉ công trình không được lưu trong bản nháp.
- `views/styles/material-planning.css`, `views/styles/estimator-design.css`, `views/styles/comparison-design.css`, `views/styles/index.css`: style dùng các biến CMID và responsive/reduced-motion. Các stylesheet hiện có vẫn được giữ.
- Test bổ sung/sửa: `tests/{comparison,estimate-draft,estimate-page,material-calculator,material-calculator-view,normalize-comparison}.test.*`, `tests/admin-product-media.test.tsx`, `tests/customer-auth-bootstrap.test.tsx` và backend `products.service.spec.ts`.

## Công thức và giao dịch đã triển khai

- Diện tích thực = tổng diện tích − diện tích loại trừ; diện tích có hao hụt = diện tích thực × (1 + hao hụt/100). Diện tích cần phủ của sơn được nhân số lớp. Số lượng mua = làm tròn lên diện tích cần phủ / độ phủ của **một đơn vị bán**. Chỉ hỗ trợ số lượng nguyên vì giỏ/tồn kho hiện dùng đơn vị nguyên. Tiền được nhân bằng số nguyên theo phần trăm đơn vị tiền trước khi đổi lại để hạn chế sai số nhị phân.
- Test ví dụ 30 m², 10%, 1,44 m²/thùng ra 23 thùng, 33,12 m², 7.820.000 đ tại giá 340.000 đ/thùng. Giá/quy cách này chỉ có trong fixture.
- Dự toán làm tròn từng hạng mục của từng khu vực rồi cộng theo product ID khi chuyển giỏ/báo giá; không dùng chung phần dư. Hạng mục không có calculator yêu cầu nhập số lượng thủ công. Chi phí đã xác định và số hạng mục chưa xác định được hiển thị riêng. Không mặc định VAT, vận chuyển hay nhân công.
- Trước khi thêm giỏ, trang tải lại sản phẩm, so sánh giá/đơn vị/cấu hình, kiểm tra trạng thái và tồn khả dụng bao gồm hàng đã có trong giỏ. Giỏ hiện tại là local state, không phải API xác nhận thêm giỏ; checkout vẫn dùng luồng xác minh hiện có. Khi gửi báo giá, trang tải lại sản phẩm, tách riêng loại báo giá, gom số lượng và chỉ báo thành công sau phản hồi API. Dữ liệu khu vực/diện tích/hao hụt được đưa vào `note` vì API hiện có không có trường hạng mục dự toán riêng.
- Khóa idempotency được suy ra ổn định từ bản nháp và tài khoản, có unique constraint theo tài khoản tại server. Retry cùng khóa/nội dung trả về yêu cầu ban đầu; cùng khóa/nội dung khác bị từ chối. Các bản nháp khác vẫn là các yêu cầu khác; cần kiểm thử đầy đủ qua HTTP và các tình huống client thực tế.

## Kết quả kiểm tra thực tế

| Kiểm tra | Kết quả |
| --- | --- |
| `npm run test --workspace=frontend` | 40 test files, 128 test pass |
| `npm run test --workspace=backend -- --runInBand` | 25 suites, 114 test pass |
| `npm run test:typecheck --workspace=frontend` | Pass |
| `npm run build --workspace=frontend` | Pass; Vite cảnh báo các bundle lớn hơn 500 kB |
| `npm run build --workspace=backend` | Pass; Prisma client được sinh lại |
| ESLint các file source thay đổi được kiểm tra riêng | Pass frontend và backend |
| Lint toàn workspace | Không pass: frontend có các lỗi có sẵn ở `NguoiDungProvider.tsx`, `TrangDangNhap.tsx`; backend có nhiều lỗi có sẵn, phần lớn định dạng/unsafe trong các file khác. Không sửa ngoài phạm vi để che kết quả. |
| Migration/PostgreSQL tạm | Pass: áp dụng đủ 37 migration lên database trống; kiểm tra default và dùng ProductsService với database thật để lưu/đọc cấu hình, giữ cấu hình khi tắt, lọc so sánh và ẩn giá báo giá; kiểm tra hai yêu cầu báo giá đồng thời cùng khóa, conflict khi payload khác và đơn vị không khớp. Không dùng `.env` database hiện hữu. |
| Integration/E2E đầy đủ có DB | Chưa chạy; chưa kiểm tra xác thực, HTTP, checkout và báo giá đầu-cuối với database tạm. |
| Browser, hình chụp, desktop/tablet/mobile, Light/Dark, reduced motion thực tế | Chưa kiểm tra được do lỗi khởi tạo trình duyệt nêu trên. |
| Hồi quy 3D, checkout/thanh toán, Helpdesk và RBAC qua UI/API thật | Chưa kiểm tra đầu-cuối; chỉ có kết quả test tự động đã liệt kê. |

## Các tiêu chí còn thiếu hoặc chưa đủ bằng chứng

1. Chưa thể kết luận không ảnh hưởng chức năng đang chạy khi chưa thử hồi quy đầu-cuối với dữ liệu thực và trình duyệt. Migration đã qua database trống độc lập nhưng vẫn cần kiểm tra trên bản sao dữ liệu hiện có và có kế hoạch triển khai/rollback riêng trước khi triển khai server.
2. Pill/panel dùng cùng phần tử và hiệu ứng FLIP bằng Web Animations API; chuyển động, gesture sheet và responsive chưa được xác nhận trên thiết bị/trình duyệt thật, chưa có screenshot.
3. Bộ chọn thay/thêm sản phẩm trên trang so sánh và ô trống trong panel có tìm kiếm sản phẩm thuộc các danh mục khác nhau; danh sách thay/thêm có chiều cao giới hạn và cuộn riêng. Bảng mới có nhóm thông tin cơ bản/thông số thực tế, chưa có hệ nhóm thuộc tính phong phú. Quy đổi đơn vị chỉ là whitelist đơn giản.
4. Calculator chỉ cấu hình độ phủ trên đơn vị bán và số lớp, chưa có đầy đủ mô hình đóng gói/số viên/dung tích theo nhà sản xuất, phép tính theo chiều dài, và không tối ưu cắt. Chưa xử lý các quy đổi sang đơn vị bán phân số. Không suy đoán thông số thiếu.
5. Dự toán đã có banner và breadcrumb, nhưng chưa có tổng phụ từng phòng, nhập kích thước ở ngay trang dự toán, sheet tổng quan mobile hay thông báo chi tiết chênh lệch giá/cấu hình khi mở lại. PDF đã có code xuất nhưng chưa xác minh file thực tế và font tiếng Việt bằng trình xem PDF.
6. Với yêu cầu báo giá có khóa idempotency mới, server đã đối chiếu đơn vị, nhưng chưa xác minh lại công thức calculator từ dữ liệu diện tích/hao hụt. API báo giá cũ vẫn giữ hợp đồng trước đây. Thêm giỏ là thao tác local và không có xác nhận server riêng; cần kiểm thử HTTP, checkout và retry với kết nối thực trước nghiệm thu.
7. Cần test luồng giá đổi, sản phẩm bị ẩn/tắt, lỗi từng hạng mục, tài khoản không quyền, sản phẩm hết hàng, kết nối giỏ/báo giá, PDF và mọi cỡ màn hình theo đầy đủ ma trận tài liệu. Việc build/unit test pass không chứng minh các điều này.

## Hướng dẫn thử trong môi trường phát triển độc lập

1. Kiểm tra database đích và sao lưu; áp dụng migration bằng quy trình quản trị thông thường **chỉ trong môi trường thử nghiệm đã xác định**. Sinh Prisma client và khởi động frontend/backend theo README.
2. Admin → sản phẩm → sửa → card **Bán hàng và hiển thị** → hai checkbox nằm sau sản phẩm nổi bật. Khi bật calculator, nhập đơn vị bán ở form và độ phủ thực trên một đơn vị đó, hao hụt, số lớp nếu là sơn; lưu sản phẩm.
3. Từ trang chi tiết hoặc ô trống trong panel, chọn sản phẩm bất kỳ đủ điều kiện → pill So sánh → `/so-sanh`. Trang chi tiết có calculator và tùy chọn đưa kết quả vào khu vực dự toán.
4. Header **Dự án → Dự toán công trình** hoặc `/du-an/du-toan`: tạo khu vực, thêm sản phẩm, nhập dữ liệu, xuất PDF hoặc dùng các nút giỏ/báo giá. Đăng nhập và hồ sơ có số điện thoại theo quy tắc báo giá hiện hành.

## Tài liệu nghiệp vụ cần cập nhật sau khi nghiệm thu

- Use Case: bổ sung chọn/so sánh, quản trị quyền so sánh và cấu hình calculator, tính vật liệu, tạo dự toán tạm, xuất PDF và chuyển nhóm phù hợp sang giỏ/báo giá; thể hiện điều kiện đăng nhập và các giới hạn thực tế.
- ERD: thêm ba cột vào `Product`, hai cột và unique constraint theo khách/khóa vào `QuotationRequest`; không có bảng so sánh hay dự toán mới. Danh sách so sánh và bản nháp hiện ở localStorage, không phải quan hệ database.
- Báo cáo tốt nghiệp: chỉ mô tả các chức năng và kiểm thử đã thực sự hoàn thành; cập nhật lại mục giới hạn/kiểm thử sau khi hoàn thành các mục còn thiếu ở trên.

## Điều chỉnh sau phản hồi giao diện

- Bỏ nút so sánh khỏi toàn bộ card catalogue và card sản phẩm liên quan. Khách vẫn chọn từ trang chi tiết; khi có ít nhất một sản phẩm, pill cố định góc trái dưới với khoảng cách an toàn tương tự cụm liên hệ bên phải. Panel, trang so sánh và calculator được chỉnh style theo token CMID.
- Trang dự toán đã được làm lại với banner dự án, breadcrumb, thông tin công trình, trạng thái trống, từng khu vực và tổng quan; có CSS cho Light/Dark và màn hình hẹp. Chưa có ảnh nghiệm thu tự động vì trình duyệt không khởi tạo được.
- Backend local đang chạy là tiến trình cũ: endpoint so sánh trả 400 do bị hiểu là ID sản phẩm; database Supabase hiện chưa có các cột mới. Frontend chỉ khi phát hiện endpoint không tồn tại hoặc lỗi định tuyến số đặc trưng mới đọc lại catalogue công khai và lọc trạng thái/danh mục/cờ nếu cờ có sẵn. Lỗi server khác vẫn được báo thay vì che đi. Khi backend cũ không có cờ, không thể kiểm tra quyền so sánh riêng tại server; cần migration và backend mới để áp dụng đầy đủ. Không tự ý chạy migration hoặc khởi động lại tiến trình người dùng.
- Đã kiểm tra read-only hợp đồng API local với sản phẩm 121; test tự động kiểm tra fallback, lọc sản phẩm, giữ pill khi lỗi và card không có nút so sánh. Build frontend, typecheck và 122 test frontend pass; có thêm test tiêu đề hai trang mới.

### Điều chỉnh giao diện so sánh tiếp theo

- Nút so sánh ở bên phải cùng hàng với bộ chọn số lượng trên trang chi tiết. Trang so sánh bỏ hiệu ứng mờ dưới menu, bỏ nút chia sẻ và viền hover của lựa chọn khác biệt, đồng thời tạo khoảng cách cho mũi tên dropdown.
- Panel có ba vị trí cố định, kể cả ô trống tìm thêm sản phẩm. Chỉ mở bảng khi đã chọn ít nhất hai sản phẩm; tối đa ba sản phẩm được kiểm tra ở frontend và API mới. Danh sách cũ bốn sản phẩm giữ lại ba sản phẩm đầu và thông báo cho khách.
- Kiểm thử tự động bao gồm chọn từ ô trống, giới hạn số lượng, danh sách cũ, trạng thái một sản phẩm và vị trí nút trên trang chi tiết. Kết quả mới nhất: 128 test frontend, 114 test backend, build frontend và typecheck pass. Chưa xác minh trực quan trên trình duyệt trong phiên này do công cụ trình duyệt không khởi tạo được.

- Theo yêu cầu tiếp theo, đã bỏ ràng buộc cùng danh mục ở giao diện, API và lớp tương thích. Nếu API so sánh phiên bản cũ từ chối danh mục khác nhau, frontend tải từng sản phẩm qua API đó để vẫn giữ các kiểm tra hợp lệ của server.
