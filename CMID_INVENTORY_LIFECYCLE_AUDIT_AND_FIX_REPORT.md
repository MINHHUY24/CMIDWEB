# Đối soát và sửa vòng đời tồn kho CMID

## Kiểm tra lại số giữ và hoàn thành đơn — 12/12/2026

Kiểm tra source và Supabase bằng transaction chỉ đọc trước khi sửa source. Kết quả hiện tại vẫn là ba reservation `LOCAL/RESERVED`, đều thuộc đơn đã `CANCELLED`, thanh toán `PENDING`, đã hết hạn và còn cờ cần đối soát thanh toán. Không phát hiện reservation `RESERVED` thuộc đơn đã hoàn thành hoặc `PAYMENT_FAILED` trong snapshot; không có reservation mồ côi hoặc tổng giữ lớn hơn tổng tồn. Chi tiết:

| SKU | On hand | Đang giữ | Khả dụng | Đơn giữ và số lượng |
|---|---:|---:|---:|---|
| `CMID-OFF-MEET-OAK` | 10 | 2 | 8 | `CMID-1cf25dd55163465c9accf21c8c8221a7`: 1; `CMID-7f005025f03c4d6d81073059371581b4`: 1 |
| `CMID-OFF-DESK-MONO` | 9 | 3 | 6 | `CMID-0cb0d230d7ca48c3946d0a011d2e81e7`: 1; `CMID-1cf25dd55163465c9accf21c8c8221a7`: 1; `CMID-7f005025f03c4d6d81073059371581b4`: 1 |
| `CMID-OFF-CREDENZA` | 16 | 1 | 15 | `CMID-0cb0d230d7ca48c3946d0a011d2e81e7`: 1 |

Ba đơn trên đều chuyển khoản; expiry lần lượt theo các đơn trong bảng reservation ở mục dưới là 16/11, 02/11 và 10/11/2026 UTC. Mã reservation và chứng cứ được ghi chi tiết trong mục trước. Code cũ có nhánh super admin đổi đơn cần đối soát sang `CANCELLED` mà không nhả giữ; tác vụ hết hạn chỉ quét đơn còn `PENDING_PAYMENT`, nên không tự xử lý ba đơn đã hủy đó. Điều này phù hợp dữ liệu và đã được tái hiện trong kiểm thử, nhưng không có đủ audit để khẳng định tuyệt đối đường thao tác cụ thể của từng đơn. **Chưa có chứng từ đủ kết luận ba đơn chưa thu tiền/chưa xuất hàng**, nên không nhả giữ trên production.

Đối chiếu sáu đơn `COMPLETED` có thanh toán bất thường: bốn COD và một chuyển khoản có reservation `LOCAL/CONSUMED`; một COD (`CMID-4238420c82894172837b607a928d6765`) không có reservation. **Không đơn nào trong sáu đơn tạo số giữ `RESERVED` của ba SKU trên.** `CONSUMED` là trạng thái database, không tự chứng minh hàng đã xuất vật lý; lịch sử thu tiền vẫn cần xác minh từng đơn theo báo cáo thanh toán.

Giỏ hàng lưu ở trình duyệt và không giữ kho; giữ được tạo cùng đơn khi xác nhận checkout hoặc chuyển báo giá thành đơn. Code hiện tại khóa product, order và reservation theo transaction; thanh toán Casso hợp lệ tiêu thụ phân bổ, COD tiêu thụ khi xuất, hủy/thất bại/hết hạn hợp lệ giải phóng giữ. Nhận hàng trả đủ điều kiện có biên nhận và cộng kho tại cửa hàng nhận; hàng hư hỏng không cộng tồn bán, hoàn tiền không tự nhập kho. API tính khả dụng bằng `max(0, on hand - reserved)` để ngăn hiển thị âm, vì vậy nếu dữ liệu lịch sử bị thiếu hàng, giá trị 0 sẽ che số âm về mặt số học; các thao tác mới chặn tạo thiếu hụt, và cần xem cảnh báo/đối soát nếu có dữ liệu vi phạm.

**Sửa source bổ sung:** một đơn đã `SHIPPING` nhưng còn `RESERVED` có thể trước đây chuyển `COMPLETED` mà không tiêu thụ giữ vì nhánh trừ thông thường chỉ chạy ở `AWAITING_DELIVERY`. Nay khi hoàn thành, nếu reservation còn `RESERVED` và có phân bổ cửa hàng hợp lệ thì tiêu thụ trong cùng transaction với hoàn thành và xác nhận COD, không trừ thêm khi đã `CONSUMED`. Reservation cũ thiếu phân bổ hoặc đã nhả bị từ chối để đối soát, không tự suy đoán; không thay đổi các đơn đã hoàn thành trong lịch sử.

**Kiểm thử lượt này:** PostgreSQL cô lập 45 ca HTTP/E2E đạt, 1 ca chờ hết hạn theo đồng hồ thực bỏ qua; có trường hợp vừa nêu, thiếu phân bổ bị rollback, hủy COD, thanh toán chuyển khoản thất bại và thao tác lặp, webhook/COD, cạnh tranh đơn cuối, hết hạn, hoàn tiền và nhận hàng trả. Backend 26 suite/118 unit test và typecheck đạt. Không test Casso thật, kho remote hoặc browser Admin thực. Chưa restart backend, deploy hay ghi dữ liệu/schema production; source mới chỉ nằm trong workspace và cần chuyển đổi phối hợp vì backend cũ không hiểu phân bổ V1.

Đối với cập nhật mới về xác nhận thu tiền COD và điều kiện hoàn thành đơn, xem `CMID_ORDER_PAYMENT_STATUS_SYNC_REPORT.md`; các mô tả thanh toán ở phần lịch sử bên dưới được bổ sung bởi báo cáo đó.

## Cập nhật hoàn thiện phân bổ và nhận hàng trả — 12/12/2026

**Đã triển khai trong source và kiểm thử trên PostgreSQL cô lập; chưa triển khai hoặc chạy backend mới với Supabase production.** Không thêm bảng, cột hay migration. Các phần lịch sử bên dưới mô tả trạng thái tại lượt kiểm tra trước và được thay thế bởi kết quả mới ở mục này.

### Phân bổ và luồng xử lý

- Tại checkout hoặc tạo đơn từ báo giá, transaction khóa các sản phẩm theo thứ tự ID, đối chiếu tổng tồn, tổng giữ và tồn từng cửa hàng. Các cửa hàng được xét theo thứ tự mã ổn định; ưu tiên một cửa hàng đang hoạt động đủ toàn bộ số lượng của sản phẩm, nếu không có thì chia giữa nhiều cửa hàng đang hoạt động. Tổng tồn và tổng các dòng cửa hàng phải khớp. Giỏ hàng không tạo giữ hàng.
- Phân bổ cố định lưu tại `warehouse_reservations.request_payload.cmidAllocationV1`, mỗi dòng có `productId`, `storeId`, `quantity`; không ghi đè các trường payload khác. `RESERVED` biểu thị đang giữ, `CONSUMED` biểu thị đúng các dòng phân bổ đó đã được trừ, `RELEASED` biểu thị giữ đã được giải phóng. Không tính lại cửa hàng xuất ở thời điểm trả hàng. Mọi cập nhật của phiên bản mới dùng khóa và transaction theo cùng quy tắc; sản phẩm không thể được sửa tồn một cửa hàng thấp hơn lượng đã phân bổ tại cửa hàng đó.
- Chuyển khoản Casso hợp lệ hoặc xác nhận chuyển khoản thủ công tiêu thụ đúng phân bổ trong transaction cập nhật thanh toán. Webhook trùng không trừ hai lần. Nếu phân bổ, tồn tổng hoặc tồn từng cửa hàng không hợp lệ, không trừ một phần; Casso ghi ngoại lệ `INVENTORY_UNAVAILABLE` để đối soát tiền. COD tiếp tục giữ đến khi xuất giao. Xác nhận thu COD, giao hàng và hoàn thành không trừ lại.
- Hủy trước xuất giải phóng giữ, không cộng on hand. Đơn đã tiêu thụ chỉ có thể hủy bằng thao tác sau khi ghi nhận đã nhận đủ hàng và đã hoàn đủ tiền, hoặc đối với COD chưa thu tiền có ghi chú đối soát. Trả hàng hư hỏng được ghi nhận trong số đã nhận nhưng không tăng tồn bán. Hủy sau nhận trả không cộng tồn lần nữa. Hoàn tiền không tự nhập hàng.
- Nhân viên có cả `order.update` và `inventory.update` có thể ghi nhận hàng trả trong mục **Trả hàng và hoàn tiền**: chọn đơn, sản phẩm, số thực nhận, cửa hàng hoạt động, tình trạng và ghi chú. Giao diện hiển thị đã mua, đã trả, còn được trả, phân bổ xuất và biên nhận. Bản ghi được thêm vào `warehouse_reservations.response_payload.cmidReturnsV1` cùng mã chống trùng, thời điểm và người thao tác; thay đổi tồn, biên nhận và `audit_logs` cùng transaction. Đọc yêu cầu `order.view` và `inventory.view`. Khi cần hủy sau nhận đủ hàng, nhân viên phải nhập ghi chú đối soát; trạng thái, lịch sử và audit được ghi một lần.
- Khóa biên nhận lặp lại cùng nội dung trả lại kết quả cũ; dùng lại khóa với nội dung khác bị từ chối. Số đã nhận, kể cả hư hỏng, không được vượt lượng đã xuất. Hai yêu cầu cùng đơn được tuần tự hóa bằng khóa order/reservation, rồi khóa product trước khi sửa tồn. Không xóa hoặc kích hoạt lại bốn bảng ledger cũ.

### Dữ liệu cũ và ranh giới triển khai

Các reservation `LOCAL/RESERVED` cũ không có `cmidAllocationV1` sẽ **không được tự phân bổ**. Sản phẩm liên quan sẽ tạm bị chặn tạo giữ mới hoặc xuất cho đến khi được đối soát; sửa thông tin sản phẩm mà không đổi tồn vẫn được phép. Các đơn cũ đã `CONSUMED` nhưng không có phân bổ không thể dùng tự động chức năng nhận trả: cần đối chiếu chứng từ thực tế. Không suy đoán cửa hàng xuất hay số đã hoàn từ tồn hiện tại.

Ba reservation cần xác nhận riêng, tổng sáu đơn vị:

| Reservation | Đơn hàng | Số giữ |
|---|---|---|
| `cmwiyy0ri0000t2tl7z9wgf2n` | `CMID-0cb0d230d7ca48c3946d0a011d2e81e7` | `CMID-OFF-CREDENZA` 1; `CMID-OFF-DESK-MONO` 1 |
| `cmvzbhdhi00008htlw4beanc5` | `CMID-1cf25dd55163465c9accf21c8c8221a7` | `CMID-OFF-DESK-MONO` 1; `CMID-OFF-MEET-OAK` 1 |
| `cmwbkhhjx0000jktl906h7l3f` | `CMID-7f005025f03c4d6d81073059371581b4` | `CMID-OFF-DESK-MONO` 1; `CMID-OFF-MEET-OAK` 1 |

Đề xuất sau khi chủ hệ thống xác nhận **từng đơn** chưa nhận tiền và chưa xuất hàng: đối chiếu lại trạng thái hiện hành bằng script chỉ đọc, dùng luồng đóng đối soát từng đơn với ghi chú và kiểm tra lại reservation, payment status, on hand và available sau từng thao tác. Luồng này có thể đổi `paymentStatus` đang `PENDING` thành `FAILED`, thêm lịch sử và audit, ngoài việc chuyển đúng reservation sang `RELEASED`; **không đổi on hand**. Chưa thực hiện thao tác nào, chưa xác nhận tài chính thay chủ hệ thống. Các đơn thanh toán bất thường khác giữ nguyên.

**Không được chạy đồng thời backend cũ và mới cùng ghi production:** backend cũ không hiểu phân bổ cố định theo cửa hàng và có thể trừ hàng đang được bản mới giữ ở cửa hàng đó. Việc build local không đồng nghĩa đã xác minh hoặc cập nhật Render. Cần xác định tất cả tiến trình có quyền ghi, thống nhất cửa sổ chuyển đổi, ngừng các writer cũ, xử lý an toàn những reservation lịch sử và đưa các writer liên quan lên cùng phiên bản sau khi được phép. Chỉ khởi động backend localhost kết nối Supabase khi bảo đảm không có backend cũ còn ghi dữ liệu tương tự. Chưa tự deploy Render/Vercel hoặc khởi động lại backend localhost; frontend Vite có thể tự tải mã local mới và lúc này có thể chưa tương thích backend cũ.

Snapshot chỉ đọc cho thấy hiện không có dòng tồn nào gắn cửa hàng ngừng hoạt động hoặc không tồn tại. Nếu phát sinh sau này, số khả dụng tổng của API hiện vẫn tính cả tồn đó trong khi bộ phân bổ mới chỉ chọn cửa hàng hoạt động: checkout có thể từ chối dù số tổng còn dương. Cần xử lý đồng bộ chính sách hiển thị khi thay đổi trạng thái showroom trước khi kết luận hai số luôn khớp trong mọi trạng thái vận hành.

### Kiểm thử lượt này

- PostgreSQL cô lập `cmid_casso_test_lifecycle_20261212`: **39 test HTTP/PostgreSQL đạt, 1 test chờ đồng hồ thực bị bỏ qua**. Có các ca một/hai cửa hàng, giữ rồi trừ đúng phân bổ, COD và chuyển khoản, webhook lặp, hai khách/nhân viên đồng thời, sửa tồn cửa hàng đang được giữ, dữ liệu cũ thiếu phân bổ, hoàn tiền không tự nhập kho, trả một phần/hàng hư hỏng, trùng biên nhận, vượt số đã xuất, hủy sau đủ hàng và kiểm tra quyền.
- Backend: **26 suite, 118 unit test đạt**, build Nest/TypeScript đạt. Frontend: **44 tệp, 147 test đạt**, build và typecheck test đạt; sau chỉnh sửa cuối đã chạy lại 15 test giao diện liên quan. ESLint đạt cho các file backend và frontend mới của tính năng. Build được xuất vào `/tmp` để không ghi đè `dist` của backend localhost đang chạy. Vite vẫn cảnh báo một số bundle lớn; không ảnh hưởng kết quả build.
- Đã kiểm tra số thập phân 0,75 trên PostgreSQL bằng fixture mô phỏng đơn báo giá; checkout trực tiếp vẫn chỉ nhận số nguyên, và tồn kho hỗ trợ tối đa hai chữ số thập phân. Chưa kiểm thử giao dịch Casso/ngân hàng thật, kho remote, in vật lý, trình duyệt có phiên Admin thật hoặc chờ đủ thời gian timeout thực. Không coi các mục này đã đạt. Không kiểm thử rollback khi hạ phiên bản trong lúc còn reservation V1; đây là một rủi ro cần xử lý trong phương án chuyển đổi, không chạy backend cũ lại một cách mù quáng.

Ngày 12/12/2026. Database cấu hình hiện tại được coi là **production**. Đối soát bằng kết nối TLS xác minh CA và hostname, một transaction PostgreSQL `REPEATABLE READ READ ONLY`. Không sửa dữ liệu, schema hoặc lịch sử migration production, không deploy Render/Vercel. Các thay đổi mã bên dưới chỉ có trong workspace; **chưa khởi động lại backend localhost**, vì backend đó kết nối database production. Frontend Vite chạy chế độ dev có thể tự tải thay đổi giao diện local; chưa deploy frontend.

**Chưa hoàn tất toàn bộ vòng đời tồn kho theo yêu cầu.** Đã sửa và kiểm thử một số lỗi quan trọng; giữ hàng theo từng cửa hàng và nhập hàng trả lại có chứng từ, đặc biệt trả một phần hoặc hàng hư hỏng, chưa được triển khai an toàn. Không dùng mã này để khẳng định đã có chức năng nhận hàng trả lại hoặc tự điều chỉnh tồn lịch sử.

## Kiến trúc thực tế và chênh lệch yêu cầu

- `products.stock` là on hand tổng, `products.stockByStore` là phân bổ tồn theo cửa hàng. Số giữ hiện tại là tổng `order_items.quantity` của đơn có `warehouse_reservations.source=LOCAL` và `status=RESERVED`. Khả dụng tính bằng tổng tồn trừ tổng giữ; API hiện chặn giá trị âm ở mức hiển thị. Kho remote có đường tích hợp riêng và không nằm trong phạm vi kiểm thử ở đây.
- Checkout không ghi cửa hàng nhận giữ: giữ trên tổng sản phẩm; khi xuất, `deductByStore` trừ theo thứ tự các cửa hàng trong JSON. Vì vậy **không thể xác định cửa hàng giữ của từng đơn**, không thể bảo đảm available theo từng cửa hàng, và không thể chứng minh cửa hàng xuất chính xác chỉ từ `CONSUMED`. Cột số cửa hàng trong bảng đối soát phía dưới là vị trí tồn đang có, không phải vị trí đã giữ.
- Migration `20261018100000_add_manual_inventory_ledger` từng thiết kế `inventory_balances` là nguồn chính. Migration `20261128130000_checkout_inventory_lifecycle` và mã checkout hiện tại dùng mô hình `products`/`warehouse_reservations`. Bốn bảng ledger cũ được giữ để bảo toàn cấu trúc, khai báo `@@ignore`; không kích hoạt lại. Snapshot hiện có 84 balance, 0 movement, 0 reservation và 0 reservation item trong các bảng này; balance cũ không phải tồn thực tế đang được mã checkout sử dụng.
- Giỏ hàng không tạo reservation; checkout khóa product theo ID, tính holds trong transaction, tạo đơn và reservation đồng thời. Idempotency của checkout dựa trên khách hàng và checkout key. Giữ hiện tại chưa theo cửa hàng. COD trừ tại `AWAITING_DELIVERY`; khi thanh toán COD không trừ lại.
- Trước sửa, Casso và xác nhận thủ công chỉ đánh dấu PAID, tiếp tục giữ đến khi xuất. Source mới trừ tồn và chuyển reservation sang `CONSUMED` trong cùng transaction xác nhận chuyển khoản; webhook trùng không trừ hai lần. Nếu hàng không đủ, webhook lưu ngoại lệ `INVENTORY_UNAVAILABLE` để đối soát, không ghi PAID hoặc trừ một phần. Việc nhận tiền ngân hàng thực tế vẫn cần nhân viên đối soát ngoại lệ; không mặc định hoàn tiền hoặc xuất kho.
- Trước sửa, hoàn đủ tiền có thể tự chuyển đơn thành `RETURNED`. Source mới giữ trạng thái hàng hóa của đơn đã trừ kho khi hoàn tiền; không cộng tồn. Có thể nhả giữ nếu hoàn đủ một đơn chưa trừ kho. Hiện chưa có chứng từ nhận trả hàng, số lượng đủ điều kiện hay nơi nhập lại; trạng thái `RETURNED` không chứng minh hàng đã được nhận, và code không tự cộng tồn.
- Checkout trực tiếp hiện chỉ nhận số nguyên. Báo giá cho phép tối đa hai chữ số thập phân; `products.stock` là `DECIMAL(15,2)`. Source mới từ chối xuất số lượng quá hai chữ số thập phân để tránh làm tròn mất hàng; cho phép nhập tồn theo cửa hàng tối đa hai chữ số thập phân ở Admin. Chưa hỗ trợ ba chữ số thập phân end-to-end.

## Kết quả đối soát các reservation thực tế

Có đúng ba reservation `LOCAL/RESERVED`, đều hết hạn, thuộc ba đơn `CANCELLED/PENDING/BANK_TRANSFER`, còn `legacy_payment_review_required=true`. Kiểm tra không thấy reservation mồ côi hoặc sản phẩm có tổng giữ lớn hơn tồn hiện tại. Không có payment transaction, Casso event, outbound request hoặc ledger movement gắn với ba đơn trong dữ liệu đã kiểm tra. Điều đó **không chứng minh chắc chắn ngân hàng chưa nhận tiền**. Lịch sử thể hiện cả ba chuyển từ `PENDING_PAYMENT` sang `CANCELLED` ngày 12/12; code cũ cho phép super admin chuyển trạng thái trong khi cờ đối soát còn bật mà không nhả giữ. Kiểm thử tái hiện được đúng nhánh logic; nguyên nhân cụ thể từng thao tác cần audit vận hành để xác nhận tuyệt đối.

| SKU | Vị trí tồn hiện tại | On hand | Reserved | Available | Đơn và số giữ |
|---|---|---:|---:|---:|---|
| `CMID-OFF-MEET-OAK` | `showroom-danang` | 10 | 2 | 8 | `CMID-1cf25dd55163465c9accf21c8c8221a7`: 1; `CMID-7f005025f03c4d6d81073059371581b4`: 1 |
| `CMID-OFF-DESK-MONO` | `showroom-hcm` | 9 | 3 | 6 | Hai đơn trên mỗi đơn 1; `CMID-0cb0d230d7ca48c3946d0a011d2e81e7`: 1 |
| `CMID-OFF-CREDENZA` | `showroom-hcm` | 16 | 1 | 15 | `CMID-0cb0d230d7ca48c3946d0a011d2e81e7`: 1 |

Đề xuất **chưa thực hiện**: đối chiếu sao kê và chứng từ riêng từng đơn, xác nhận không nhận tiền, không có xuất hàng và không có giao dịch đang xử lý. Nếu nhân viên xác nhận đủ chứng cứ, đóng đối soát từng đơn với ghi chú, giải phóng đúng reservation mà không đổi on hand; khi đó khả dụng tương ứng có thể tăng 2, 3 và 1. Độ tin cậy **cao về nguồn số giữ**, nhưng **chưa đủ chứng cứ về tiền và hàng thực tế để điều chỉnh**. Không suy đoán hay cập nhật hàng loạt.

## Đơn hàng bất thường khác

- `CMID-a8438dc716c64ed886bd27a90dcb2de4`: `COMPLETED/FAILED/BANK_TRANSFER`, có một giao dịch Casso `FAILED`; lịch sử có chuyển `CANCELLED → COMPLETED`, sau đó chuyển tiếp rồi lại `COMPLETED`. Không có event Casso hay ledger movement gắn đơn trong snapshot. Cần đối soát ngân hàng và giao nhận; trạng thái trong database không đủ để kết luận đã giao hay chưa thu tiền.
- Năm đơn COD `COMPLETED/PENDING`: `CMID-0f74e803304a4cc29cc8190e040a8306`, `CMID-270fd54b7ba14bd9a46e0b25c3cbd689`, `CMID-4238420c82894172837b607a928d6765`, `CMID-5e5eb29502f043f89942c3c46d5a8cff`, `CMID-9678646a44ab426bb72e68bfdf26c212`. Cần đối chiếu chứng từ thu COD, không tự đổi trạng thái thanh toán.
- Bốn đơn `CANCELLED/PAID` (`CMID-1019`, `CMID-1020`, `CMID-1023`, `CMID-1024`) không có reservation hiện tại; đơn `CMID-1021` là `RETURNED/PAID`, không có reservation, ledger commit/return hay refund hoàn tất. Đây là dữ liệu cũ cần đối chiếu chứng từ; không đủ bằng chứng định lượng xuất/nhập hoặc kết luận bị trừ/cộng hai lần.
- Tóm tắt snapshot: 31 đơn gồm 22 hủy, 8 hoàn thành, 1 trả hàng; 3 LOCAL/RESERVED, 13 LOCAL/RELEASED, 7 LOCAL/CONSUMED. `CONSUMED` cho thấy trạng thái xử lý, không cung cấp đầy đủ số lượng/cửa hàng thực xuất cho từng bước. Không có ledger movement để chứng minh xuất/hoàn lịch sử. Không tự tính số điều chỉnh on hand từ trạng thái đơn.

## Các thay đổi trong workspace

- `apps/backend/src/warehouse/local-inventory.ts`: helper tiêu thụ giữ hàng với khóa product, kiểm tra toàn giỏ và các giữ khác trước khi ghi, trừ theo store và cập nhật reservation trong cùng transaction; bảo vệ độ chính xác hai chữ số.
- `apps/backend/src/payments/casso-webhook.service.ts` và `apps/backend/src/orders/orders.service.ts`: tiêu thụ tồn khi chuyển khoản được xác nhận, chống hoàn tiền tự nhận hàng, chặn đóng đơn cũ không ghi chú đối soát, chặn hủy/thất bại đơn đã thu tiền hoặc tiêu thụ, chặn hoàn thành khi chưa thanh toán và chặn xuất chuyển khoản chưa trả tiền, kể cả nhánh override.
- `apps/backend/src/products/products.service.ts`: khóa product và từ chối thay đổi tổng tồn xuống dưới số đang giữ; nếu đã có thiếu hụt lịch sử, không chặn sửa thông tin khác khi số tồn không đổi. DTO backend và form Admin cho phép tồn theo cửa hàng không âm, tối đa hai chữ số thập phân.
- `apps/backend/test/checkout-inventory-postgres.e2e-spec.ts`, `apps/backend/test/casso-postgres.e2e-spec.ts`, `apps/backend/src/orders/orders.service.spec.ts`, `apps/backend/src/products/products.service.spec.ts`, `apps/frontend/tests/admin-product-media.test.tsx`: kiểm thử tương ứng. Script đọc `apps/backend/scripts/inventory-lifecycle-audit.cjs` chỉ chạy SELECT trong transaction read-only, không ghi production; chạy từ `apps/backend` bằng `node scripts/inventory-lifecycle-audit.cjs`, yêu cầu cấu hình DB và CA hợp lệ. Kết quả chứa mã đơn và dữ liệu vận hành, cần lưu giữ phù hợp.

## Kiểm thử và giới hạn

PostgreSQL riêng tại localhost `cmid_casso_test_lifecycle_20261212`, sao từ database kiểm thử local; bổ sung các cột cần thiết trên bản local để tương thích schema hiện tại. Test có tạo/xóa fixture **chỉ trong database cục bộ riêng**, không chạy trên Supabase. Kết quả mới nhất sau thay đổi: **35 test PostgreSQL/HTTP đạt, 1 test đồng hồ thực bị bỏ qua**; bao gồm checkout cạnh tranh, khóa cuối, idempotency, hủy và hết hạn cạnh tranh webhook, webhook lặp 100 lần, xác nhận tay, COD, thiếu tồn không trừ một phần, hoàn tiền không tự cộng tồn và số lượng 0,75 qua hai cửa hàng trong đơn được mô phỏng từ báo giá. **34 unit test backend đạt; 13 test form Admin đạt; TypeScript backend đạt.** Test hàng thập phân mô phỏng item báo giá bằng sửa fixture cục bộ, chưa kiểm tra toàn bộ quy trình báo giá thực tế.

TypeScript frontend cũng đạt. `git diff --check` cho các file đã sửa trong lượt này đạt; chạy trên toàn workspace còn báo whitespace trong Prisma Client sinh ra từ trước, không sửa lại các file sinh sẵn đó.

Không coi các ca sau là đạt: phân bổ/giữ theo cửa hàng lúc checkout, thực nhận hàng trả toàn phần/một phần, kiểm định hàng hư hỏng, hoàn tồn có chống trùng và giới hạn theo số đã xuất, giao dịch Casso live, trả hàng nhiều nhân viên đồng thời, hàng lịch sử và kho remote. Worker hết hạn chạy định kỳ, nhưng test chờ đủ thời gian thực bị bỏ qua. Đặt hàng số thập phân qua checkout trực tiếp không được hỗ trợ; các số hơn hai chữ số bị từ chối để tránh làm tròn. Chưa thử toàn bộ UI người dùng hoặc in vật lý.

## Việc cần hoàn tất trước khi đưa logic vào sử dụng

Thiết kế một nguồn ghi nhận allocation của từng sản phẩm/cửa hàng khi tạo reservation và chứng từ nhận trả hàng với số lượng theo từng dòng, nơi nhập, tình trạng hàng và khóa chống trùng, gắn với lượng đã xuất và đã hoàn. Cần xác định liệu cấu trúc hiện tại có thể lưu bất biến, truy vấn, kiểm toán và xử lý đồng thời an toàn hay có cần migration additive được phê duyệt; không ghi đè payload cũ hay kích hoạt ledger cũ tùy tiện. Cần kiểm thử transaction, race, trả thiếu/hư, rollback và đối soát từng đơn trên PostgreSQL cô lập. Đối chiếu lại các đơn lịch sử với sao kê/chứng từ và tồn kiểm kê vật lý trước khi đề xuất điều chỉnh production. Chưa tạo migration, chưa triển khai email tự động.
