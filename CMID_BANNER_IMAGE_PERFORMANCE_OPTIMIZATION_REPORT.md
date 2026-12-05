# CMID · Tối ưu tải banner và hình ảnh

Ngày kiểm tra: 05/12/2026. Phạm vi triển khai: source frontend trong workspace.

## Nguyên nhân và phạm vi

- Trang chủ, Sản phẩm và Tin tức đặt ảnh nền từ React qua `backgroundImage`. Dự án, Về CMID, Liên hệ, Showroom, Giải pháp và Dịch vụ render thẻ `img` trong `KhungDauTrang`. Cả hai cách đều bắt đầu tải sau khi React render. Truy cập trực tiếp trang con còn phải tải chunk của trang sau khi `PublicWebsiteGate` nhận kết quả `/api/site-settings`. API này chỉ kiểm tra thông tin chung và trạng thái bảo trì, không cấp URL cho chín banner tĩnh.
- Tám PNG dùng trong banner trang con có kích thước 1672 × 941 và dung lượng 1,78–2,37 MB. Ảnh được phục vụ từ frontend. Việc chờ API trạng thái bảo trì tạo một phụ thuộc trong luồng render, nhưng dữ liệu thu được không quy kết độ trễ banner cho Supabase hoặc Render. Không thấy luồng tải ảnh banner tĩnh qua `useEffect` hoặc tải hai ảnh riêng cho hai theme. Hiệu ứng và lớp phủ cũ không phải điều kiện để bắt đầu tải ảnh.
- Đăng nhập và Tài khoản có nền showroom PNG dùng trong CSS. Bảo trì dùng ảnh showroom JPG. Ảnh trải nghiệm 3D và CTA Về CMID là ảnh minh họa bên dưới màn hình đầu. Ảnh lớn ở trang chi tiết sản phẩm, dự án và bài viết lấy URL từ dữ liệu của từng mục. Website vẫn sử dụng URL động ở các trang này.
- Mục **Quản lý banner** trong Admin lưu dữ liệu vào workspace quản trị qua `/admin-workspace`. Chín banner công khai vừa nêu dùng asset tĩnh từ trước và không đọc dữ liệu đó. Bản sửa giữ nguyên luồng quản trị. Việc kết nối nội dung banner Admin với các trang công khai là nghiệp vụ riêng.

## Ảnh sử dụng sau tối ưu

Ảnh gốc nằm trong `apps/frontend/src/models/assets/images/`. WebP mới nằm trong `apps/frontend/public/images/hero/v1/`. Các số bên dưới là byte thực trên đĩa. Cột desktop dùng chiều rộng gốc, 1672 px hoặc 1536 px đối với ảnh không gian trưng bày.

| Trang hoặc vị trí | Tệp gốc | Gốc (B) | 960w (B) | 1280w (B) | Desktop (B) |
|---|---|---:|---:|---:|---:|
| Trang chủ | `noi-that-phong-khach-cao-cap.jpg` | 262.433 | 49.832 | 76.950 | 127.130 |
| Sản phẩm | `hero-san-pham-cmid.png` | 2.015.048 | 63.570 | 97.912 | 163.060 |
| Dự án | `hero-du-an-cmid.png` | 2.047.725 | 56.594 | 87.394 | 154.082 |
| Về CMID | `hero-ve-cmid.png` | 2.158.956 | 79.466 | 119.290 | 198.264 |
| Tin tức | `hero-tin-tuc-cmid.png` | 2.371.087 | 80.566 | 124.452 | 222.438 |
| Liên hệ | `hero-lien-he-cmid.png` | 1.926.505 | 56.464 | 86.478 | 152.992 |
| Showroom | `hero-showroom-cmid.png` | 1.950.274 | 56.054 | 84.736 | 136.886 |
| Giải pháp | `hero-giai-phap-cmid.png` | 1.779.554 | 36.802 | 58.420 | 96.608 |
| Dịch vụ | `hero-dich-vu-cmid.png` | 1.987.576 | 63.314 | 95.168 | 157.240 |
| Đăng nhập và Tài khoản | `auth-showroom-cmid.png` | 2.071.619 | 41.838 | 67.150 | 122.736 |
| Bảo trì, CTA Về CMID và ảnh phụ | `khong-gian-trung-bay-vat-lieu.jpg` | 399.575 | 96.376 | 150.550 | 245.868 |
| Minh họa 3D trên trang chủ | `mo-hinh-khong-gian-3d.jpg` | 235.506 | 43.886 | 65.008 | 109.328 |

Các biến thể giữ nguyên tỷ lệ ảnh, dùng `cwebp -q 88 -m 6 -sharp_yuv`. Tám PNG banner trang con giảm khoảng 91–95% ở bản desktop. WebP giảm dung lượng rõ rệt với cùng ảnh và đủ ba cỡ, nên dùng một định dạng cho đợt này. Các ảnh gốc vẫn còn nguyên. Asset dùng cho metadata chia sẻ vẫn đọc từ đường dẫn cũ.

## Thay đổi triển khai

| Trước | Sau |
|---|---|
| Hero chỉ được phát hiện khi React render trang | HTML xác định route ngay sau khi đọc viewport và preload một ảnh bằng `imagesrcset` và `imagesizes`. Request có thể chạy song song với tải app và API. |
| Một cỡ PNG/JPG được dùng cho mọi thiết bị | `srcSet` và `sizes` dùng cùng danh sách URL cho preload và thẻ ảnh. Banner chính có `loading="eager"` và `fetchPriority="high"`. Preload khởi đầu ưu tiên thấp để nhường CSS và JS. |
| Trong lúc tải, vùng banner lộ màu nền và lớp phủ | Thumbnail WebP 24 px được nhúng vào lớp nền. Ảnh rõ xuất hiện ngay khi sẵn sàng và chuyển nhẹ trong 140 ms. Chế độ giảm chuyển động bỏ hiệu ứng. Lỗi ảnh vẫn giữ thumbnail, kích thước banner và chữ. |
| Một số ảnh phụ tải cùng banner | Ảnh phụ Trang chủ, CTA, ảnh nổi bật dưới hero, hình trong tab Mô tả và thumbnail giỏ hàng dùng lazy loading. Ảnh chính trên các trang chi tiết được tăng ưu tiên khi biết URL. Khung chờ trang con dài giữ chỗ cho nội dung để footer không nhảy vào màn hình đầu. |
| Các banner cũ trên Vercel yêu cầu kiểm tra lại cache | Quy tắc cho `/images/hero/v1/:file*` đặt `Cache-Control: public, max-age=31536000, immutable`. Khi sửa asset tĩnh, đưa bản mới vào đường dẫn phiên bản mới và cập nhật manifest hoặc đường dẫn CSS tương ứng. Ảnh động vẫn đi theo URL trả về từ dữ liệu. |

Trang danh mục, thẻ sản phẩm, dự án, tin tức và logo đối tác đã có lazy loading ở các vị trí phù hợp. Logo chính là WebP 3.936 B và xuất hiện trong header. Các biểu tượng danh mục là SVG. Các ảnh sân khấu 3D đã là WebP với biến thể theme và thiết bị. Viewer và GLB tiếp tục chỉ được yêu cầu khi mở trải nghiệm tương ứng.

## Cache và CDN công khai

- Vercel trả HTTP 200 cho PNG banner Sản phẩm (2.015.048 B), với `Cache-Control: public, max-age=0, must-revalidate` và `x-vercel-cache: HIT`. Favicon, OG JPG và CSS kiểm tra được cũng có cùng chính sách revalidation. [Banner Sản phẩm đang phục vụ](https://cmidweb.vercel.app/assets/hero-san-pham-cmid-Buuf-gWg.png)
- Một ảnh sản phẩm PNG do API công khai trả về có 82.204 B, `Cache-Control: private, no-cache`, ETag và `cf-cache-status: DYNAMIC`. Đây là kết quả của một ảnh mẫu. Chính sách bucket và dữ liệu được giữ nguyên. [Ảnh sản phẩm kiểm tra](https://jdlruolluxceoacsgkyb.supabase.co/storage/v1/object/public/product-images/catalog/white-background-20261012/catalog-2026/noi-that-van-phong-5/front.png)
- API `/api/site-settings` trên Render trả 200, `cf-cache-status: DYNAMIC` và ETag trong lần kiểm tra. Tên miền `cmid.vn` không phân giải từ máy kiểm thử. [API cấu hình website](https://cmidweb.onrender.com/api/site-settings)

## Đo hiệu năng trước và sau

Chrome 158 + Playwright 1.65.2 chạy hai bản production build trên máy local. API fixture trả catalog rỗng và thêm trễ cố định 250 ms cho `/api/site-settings`. Mạng chậm mô phỏng qua Chrome DevTools Protocol, latency 150 ms, xuống 1,6 Mb/s, lên 0,75 Mb/s. Desktop 1440 × 900 CSS px, DPR 1, light. Mobile 390 × 844 CSS px, DPR 2, dark. Mỗi cold run mở context mới. Warm run điều hướng lại trong cùng context. Hộp chọn ngôn ngữ mặc định được giữ trong lượt đo.

Server fixture dùng HTTP local, phục vụ build không nén qua mạng và đánh dấu tài nguyên có hash cùng ảnh phiên bản là immutable để kiểm tra cache trình duyệt. Tổng tải tính byte truyền qua mạng theo Resource Timing, gồm HTML và tài nguyên quan sát được tới 750 ms sau khi banner sẵn sàng. Số request là số mục có byte truyền; lượt đọc từ cache không tính vào cột này. Thời lượng ảnh tính từ lúc trình duyệt phát hiện tài nguyên đến khi nhận xong. Paint banner lấy từ Element Timing, LCP/FCP là metric trang của Chrome.

### Trực tiếp · trung vị của 3 lượt cho mỗi cấu hình

| Route | Thiết bị | Cache | FCP (ms) | LCP (ms) | CLS | Bắt đầu request (ms) | Tải ảnh (ms) | Hero hiển thị (ms) | Ảnh (kB) | Tổng (kB) | Request |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| / | desktop | cold | 5540 → 6220 | 10000 → 6244 | 0.006 → 0.001 | 5509 → 182 | 4470 → 2107 | 10000 → 6244 | 262.4 → 127.1 | 1970 → 1140 | 25 → 22 |
| / | desktop | warm | 476 → 524 | 476 → 548 | 0.000 → 0.000 | 457 → 216 | 0 → 0 | 476 → 548 | 262.4 → 127.1 | 10 → 80 | 8 → 11 |
| /products | desktop | cold | 5520 → 6356 | 16412 → 6688 | 0.179 → 0.005 | 5820 → 174 | 10580 → 2624 | 16412 → 6688 | 2015.0 → 163.1 | 3115 → 1271 | 26 → 28 |
| /products | desktop | warm | 460 → 472 | 772 → 784 | 0.173 → 0.000 | 747 → 173 | 0 → 0 | 772 → 784 | 2015.0 → 163.1 | 9 → 12 | 5 → 5 |
| /du-an | desktop | cold | 5504 → 6324 | 16432 → 6620 | 0.312 → 0.096 | 5679 → 174 | 10739 → 2489 | 16432 → 6620 | 2047.7 → 154.1 | 3122 → 1237 | 22 → 24 |
| /du-an | desktop | warm | 456 → 476 | 772 → 784 | 0.295 → 0.090 | 452 → 176 | 0 → 0 | 772 → 784 | 2047.7 → 154.1 | 9 → 12 | 5 → 5 |
| / | mobile | cold | 5520 → 5980 | 9964 → 5996 | 0.013 → 0.001 | 5489 → 182 | 4462 → 1366 | 9964 → 5996 | 262.4 → 77.0 | 1970 → 1090 | 25 → 22 |
| / | mobile | warm | 472 → 504 | 472 → 528 | 0.000 → 0.000 | 448 → 181 | 0 → 0 | 472 → 528 | 262.4 → 77.0 | 10 → 110 | 8 → 9 |
| /products | mobile | cold | 5512 → 5864 | 16412 → 6192 | 0.312 → 0.013 | 5820 → 174 | 10578 → 1140 | 16412 → 6192 | 2015.0 → 63.6 | 3115 → 1172 | 26 → 28 |
| /products | mobile | warm | 460 → 476 | 780 → 796 | 0.312 → 0.012 | 751 → 175 | 0 → 0 | 780 → 796 | 2015.0 → 63.6 | 9 → 12 | 5 → 5 |
| /du-an | mobile | cold | 5528 → 5836 | 16444 → 6148 | 0.450 → 0.150 | 5679 → 174 | 10745 → 1027 | 16444 → 6148 | 2047.7 → 56.6 | 3122 → 1139 | 22 → 24 |
| /du-an | mobile | warm | 488 → 492 | 796 → 800 | 0.449 → 0.149 | 481 → 179 | 0 → 0 | 796 → 800 | 2047.7 → 56.6 | 9 → 12 | 5 → 5 |

### Qua OWASP ZAP · 1 lượt cho mỗi cấu hình

Chrome đi qua HTTP proxy đang chạy ở `127.0.0.1:8080` đến cùng fixture local. Số liệu proxy được ghi riêng vì đây là một lượt kiểm tra cho mỗi cấu hình.

| Route | Thiết bị | Cache | FCP (ms) | LCP (ms) | CLS | Bắt đầu request (ms) | Tải ảnh (ms) | Hero hiển thị (ms) | Ảnh (kB) | Tổng (kB) | Request |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| / | desktop | cold | 6120 → 6300 | 10004 → 6316 | 0.016 → 0.006 | 5510 → 181 | 4481 → 2106 | 10004 → 6316 | 262.4 → 127.1 | 1970 → 1140 | 25 → 22 |
| / | desktop | warm | 492 → 516 | 492 → 540 | 0.000 → 0.000 | 464 → 210 | 0 → 0 | 492 → 540 | 262.4 → 127.1 | 10 → 58 | 8 → 10 |
| /products | desktop | cold | 5520 → 6348 | 16416 → 6676 | 0.179 → 0.005 | 5823 → 174 | 10573 → 2625 | 16416 → 6676 | 2015.0 → 163.1 | 3115 → 1271 | 26 → 28 |
| /products | desktop | warm | 472 → 476 | 792 → 784 | 0.173 → 0.000 | 763 → 175 | 0 → 0 | 792 → 784 | 2015.0 → 163.1 | 9 → 12 | 5 → 5 |
| / | mobile | cold | 5632 → 5984 | 9968 → 5996 | 0.013 → 0.000 | 5499 → 182 | 4462 → 1364 | 9968 → 5996 | 262.4 → 77.0 | 1970 → 1090 | 25 → 22 |
| / | mobile | warm | 476 → 504 | 476 → 516 | 0.000 → 0.000 | 447 → 182 | 0 → 0 | 476 → 516 | 262.4 → 77.0 | 10 → 110 | 8 → 9 |
| /products | mobile | cold | 5512 → 5860 | 16400 → 6180 | 0.312 → 0.013 | 5832 → 174 | 10563 → 1140 | 16400 → 6180 | 2015.0 → 63.6 | 3115 → 1172 | 26 → 28 |
| /products | mobile | warm | 468 → 484 | 788 → 792 | 0.312 → 0.012 | 747 → 178 | 0 → 0 | 788 → 792 | 2015.0 → 63.6 | 9 → 12 | 5 → 5 |

Trong các lượt cold, request banner chuyển từ khoảng 5,5–5,8 giây xuống 0,17–0,18 giây, trước khi API cấu hình được gọi. Trên Sản phẩm mobile, ảnh giảm 96,8% và LCP giảm khoảng 62% khi truy cập trực tiếp. FCP cold tăng 0,31–0,84 giây ở các mẫu trực tiếp, cùng lúc ảnh được tải sớm trên kết nối giới hạn băng thông. Lượt warm dùng 0 B mạng cho ảnh Hero ở cả hai bản trong fixture. Tổng byte cold giảm dù một số route có thêm hai request. CLS của Dự án mobile vẫn khoảng 0,15 trong fixture mạng chậm.

## Kiểm chứng và giới hạn

- Kiểm tra trực tiếp desktop và mobile ở cả light/dark cho chín route tĩnh và Đăng nhập. Với thiết bị thử nghiệm, desktop chọn 1672w, mobile chọn 960w ở trang con và 1280w ở Trang chủ do khung dọc cao. Tablet 834 px, DPR 1,5 chọn 1280w ở Sản phẩm. Mỗi banner dùng một mục Resource Timing, và khi đổi theme tại chỗ URL ảnh được tái sử dụng. Không có request GLB/GLTF trong các lượt mở các trang này. Xác minh riêng chuyển trang qua link, ảnh lỗi giữ placeholder và trang Bảo trì.
- Đối chiếu khung ảnh trước/sau tại Trang chủ, Sản phẩm, Dự án và Tin tức. Desktop lần lượt 1440 × 620 px và 1440 × 500 px cho ba trang con. Mobile lần lượt 390 × 714 px và 390 × 470 px cho ba trang con. Vị trí crop giống nhau ở các trang đối chiếu.
- Build frontend thành công. Vitest 99/99 khi chạy với `--maxWorkers=2`. Lint các tệp TS/TSX sửa trong đợt này đạt. Lint toàn frontend còn ba lỗi sẵn có ở `NguoiDungProvider.tsx` và `TrangDangNhap.tsx`.
- Cold entry vào route có Hero trong lúc website bảo trì vẫn có thể tải sớm một ảnh của route trước khi nhận trạng thái bảo trì. LCP còn phụ thuộc lượng CSS/JS ban đầu và cổng trạng thái bảo trì. Dữ liệu fixture không đại diện cho số ảnh thực trong catalog hoặc thời gian API production.
- Chưa có deployment mới. Header immutable của đường dẫn mới được xác minh trong cấu hình và fixture, chưa có phản hồi từ Vercel cho bản này. Chưa đo hiệu năng qua HTTPS, CDN hoặc từ thiết bị thật.

## Tệp thay đổi

- Khai báo asset và preload: `apps/frontend/index.html`, `vite.config.ts`, `server/banner-preload.ts`, `vercel.json`, `src/models/assets/banner-images.ts`, `src/models/assets/banner-previews.ts` và 36 WebP trong `public/images/hero/v1/`.
- Component và CSS: `BannerImage.tsx`, `KhungDauTrang.tsx`, `TrangDangTaiRoute.tsx`, `ThuVienAnhSanPham.tsx`, `DonHangTomTat.tsx`, `BoCucUngDung.tsx`, `banner-image.css`, `index.css`, `site-theme.css`, `trang-bao-tri.css`, `trang-tai-khoan.css`.
- Trang: `TrangChu.tsx`, `TrangSanPham.tsx`, `TrangDuAn.tsx`, `TrangVeCmid.tsx`, `TrangTinTucSuKien.tsx`, `TrangLienHe.tsx`, `TrangHeThongTrungBay.tsx`, `TrangGiaiPhap.tsx`, `TrangDichVu.tsx`, `TrangBaoTri.tsx`, `TrangChiTietSanPham.tsx`, `TrangChiTietDuAn.tsx`, `TrangChiTietTinTuc.tsx`, `TrangGioHang.tsx`.
- Kịch bản chạy lại: `scripts/performance/banner-browser.mjs`. Build với `VITE_API_URL=/api` vào hai thư mục riêng; truyền thư mục vào `node scripts/performance/banner-browser.mjs <dist>`. Dùng `CMID_PLAYWRIGHT_MODULE` nếu Playwright cài riêng, `CMID_BENCH_ROUTES=/,/products,/du-an` và `CMID_BENCH_RUNS=3` cho mẫu trực tiếp. Đặt `CMID_BENCH_PROXY=http://127.0.0.1:8080` để đo qua ZAP đang chạy.
