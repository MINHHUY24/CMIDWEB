export interface CuratedProject {
  slug: string;
  title: string;
  location: string;
  description: string;
  content: string;
  imageFile: string;
  isFeatured: boolean;
  sortOrder: number;
}

/**
 * Slugs are deliberately asserted by the replacement script before it removes
 * the previous collection. This prevents a content migration from deleting
 * projects that were added later in the admin interface.
 */
export const legacyProjectSlugs = [
  'can-ho-anh-duong-riverside',
  'nha-pho-vuon-an-phu',
  'trung-tam-trai-nghiem-vat-lieu-cmid',
  'khu-do-thi-xanh-binh-an',
] as const;

export const curatedProjects2026: CuratedProject[] = [
  {
    slug: 'can-ho-ven-song-thao-dien',
    title:
      'Căn hộ ven sông Thảo Điền: Không gian ba phòng ngủ đón sáng tự nhiên',
    location: 'Thảo Điền, TP. Thủ Đức, TP. Hồ Chí Minh',
    description:
      'Hồ sơ căn hộ ven sông Thảo Điền khai thác ánh sáng tự nhiên, vật liệu ấm và bố cục ba phòng ngủ linh hoạt, phù hợp nhịp sống đô thị và sinh hoạt gia đình.',
    content: `Căn hộ ven sông tại Thảo Điền được hình dung như một không gian ở có nhịp điệu chậm hơn giữa đô thị năng động. Thay vì phủ kín căn nhà bằng nhiều chi tiết trang trí, phương án thiết kế bắt đầu từ ánh sáng, hướng nhìn và những bề mặt có thể đồng hành với đời sống gia đình trong thời gian dài. Ba phòng ngủ được tổ chức quanh khu sinh hoạt chung mở, để mỗi thành viên có khoảng riêng cần thiết nhưng vẫn cảm nhận được sự kết nối khi trở về nhà.

Từ phòng khách, tầm nhìn được dẫn qua lớp rèm mỏng, ban công và khoảng xanh phía ngoài. Cách bố trí này giúp ánh sáng tự nhiên đi sâu vào khu vực tiếp khách, bàn ăn và bếp mà không làm căn phòng bị chói. Các lớp vật liệu được giữ trong bảng màu be khoáng, nâu gỗ và xám ấm; chúng tạo nền trung tính đủ yên tĩnh để ánh sáng, cây xanh và đồ dùng hằng ngày trở thành phần sống động nhất của nội thất.

## Tổ chức mặt bằng cho nhịp sống ba phòng ngủ

Khu sinh hoạt chung là trung tâm của căn hộ. Phòng khách, bàn ăn và bếp liên kết liên tục nhưng được nhận diện bằng tỷ lệ nội thất, thảm, hệ đèn và cách chuyển bề mặt thay vì dựng thêm vách ngăn. Sofa có chiều sâu vừa phải, bàn trà thấp và hệ tủ âm tường giúp lối đi luôn rõ ràng. Khi không gian không bị chia vụn, căn hộ giữ được cảm giác rộng ngay cả trong những thời điểm gia đình cùng sinh hoạt.

Bếp được bố trí như một phần của không gian tiếp khách, vì vậy yêu cầu đặt ra không chỉ là đủ công năng mà còn phải gọn thị giác. Mặt bàn và mảng ốp được chọn cùng nhóm sắc độ để tạo một khối liền mạch; các khoang tủ chứa thiết bị và đồ khô được tính trước theo thói quen sử dụng. Hệ chiếu sáng dưới tủ, đèn thả trên bàn ăn và ánh sáng nền có nhiệm vụ bổ sung cho nhau, tránh để một nguồn sáng duy nhất phải gánh toàn bộ không khí của buổi tối.

Phòng ngủ chính ưu tiên cảm giác nghỉ ngơi bằng các mặt phẳng ít đường chia cắt, vải dệt có kết cấu mềm và ánh sáng dịu. Hai phòng còn lại được chuẩn bị với tính linh hoạt: có thể là phòng trẻ, phòng làm việc tại nhà hoặc phòng cho khách tùy giai đoạn sống. Thay vì áp đặt một công năng cố định, hệ tủ, bàn và đèn được chọn theo tỷ lệ có thể điều chỉnh, để căn hộ không nhanh chóng trở nên lỗi thời khi nhu cầu thay đổi.

## Ánh sáng tự nhiên là vật liệu đầu tiên

Với căn hộ có lợi thế hướng nhìn ven sông, ánh sáng không được xem như yếu tố đến sau. Thiết kế bắt đầu bằng việc quan sát cường độ nắng vào các thời điểm khác nhau, sau đó lựa chọn lớp rèm, hướng đặt bàn ăn và vị trí của những mảng phản xạ vừa phải. Bề mặt đá honed, gạch satin và sơn mịn giúp ánh sáng lan đều hơn, trong khi gỗ tông trung tính làm không gian có độ ấm cần thiết mà không khiến tổng thể tối đi.

Các mảng tủ cao được lùi vào những vị trí ít nhận sáng trực tiếp để không tạo cảm giác nặng ở vùng cửa sổ. Gần ban công, nội thất thấp và những khoảng trống có chủ đích giúp tầm nhìn được mở rộng. Cách xử lý này cũng hỗ trợ thông gió khi cần, đồng thời làm cho ranh giới giữa bên trong và bên ngoài trở nên mềm hơn. Đây là giải pháp phù hợp với thiết kế căn hộ hiện đại khi người dùng muốn tận hưởng cảnh quan nhưng vẫn cần kiểm soát riêng tư và nhiệt độ.

Buổi tối, hệ đèn được chia thành các lớp: đèn nền để di chuyển an toàn, đèn chức năng cho bếp và bàn ăn, cùng ánh sáng nhấn cho tranh hoặc vật dụng trang trí. Nhờ vậy, căn hộ không bị phẳng khi không còn ánh sáng trời. Mỗi nhóm đèn có thể được bật theo hoạt động thực tế, từ một bữa tối thân mật đến lúc đọc sách hoặc tiếp bạn bè, giúp không gian sử dụng linh hoạt mà không cần thêm nhiều đồ đạc.

## Bảng vật liệu ấm, bền và dễ bảo trì

Sàn khu sinh hoạt chung dùng nhóm màu sáng vừa phải để tạo cảm giác liên tục giữa phòng khách và bàn ăn. Bề mặt được ưu tiên theo hướng ít chói, dễ phối cùng sofa vải, gỗ veneer và kim loại sơn tĩnh điện. Tại bếp, vật liệu cần đáp ứng việc vệ sinh hằng ngày nên những đường nối, mép bàn và vị trí tiếp giáp được tính từ bản vẽ kỹ thuật thay vì chỉ quyết định ở giai đoạn hoàn thiện.

Trong phòng tắm, bảng màu được chuyển sang các sắc độ khoáng dịu với bề mặt có độ bám phù hợp. Chi tiết thoát nước, chà ron và nẹp chuyển tiếp được xem như một phần của trải nghiệm sử dụng, không phải phần việc phụ. Khi các chi tiết này được phối hợp đồng bộ, căn hộ giữ vẻ gọn gàng lâu hơn và giảm cảm giác phải bảo trì liên tục.

Hồ sơ căn hộ ven sông Thảo Điền vì thế không theo đuổi sự phô diễn. Giá trị của dự án nằm ở cách ánh sáng, mặt bằng và vật liệu được cân bằng để tạo một không gian ba phòng ngủ sáng, ấm và có khả năng thích ứng với đời sống thật. Đó cũng là nguyên tắc quan trọng trong thiết kế nội thất căn hộ cao cấp: ưu tiên những lựa chọn có tỷ lệ đúng, cảm xúc bền và sử dụng tốt qua nhiều năm.`,
    imageFile: '01-can-ho-ven-song-thao-dien.webp',
    isFeatured: true,
    sortOrder: 1,
  },
  {
    slug: 'nha-pho-san-trong-an-phu',
    title:
      'Nhà phố sân trong An Phú: Giải pháp lấy sáng và thông gió cho đô thị',
    location: 'An Phú, TP. Thủ Đức, TP. Hồ Chí Minh',
    description:
      'Hồ sơ nhà phố sân trong An Phú chia sẻ giải pháp lấy sáng, thông gió và lựa chọn vật liệu bền vững cho không gian sống đô thị hằng ngày của gia đình.',
    content: `Nhà phố sân trong An Phú được phát triển từ một câu hỏi quen thuộc của kiến trúc đô thị: làm sao để một ngôi nhà có mặt tiền hẹp vẫn sáng, thoáng và giữ được sự riêng tư cho nhiều thế hệ cùng sống? Câu trả lời không nằm ở việc mở thật nhiều cửa sổ, mà ở cách tổ chức một khoảng rỗng đúng vị trí để ánh sáng, gió và cây xanh đi vào sâu trong mặt bằng. Sân trong trở thành trục điều hòa vi khí hậu, đồng thời là điểm dừng thị giác kết nối các tầng.

Phương án ưu tiên một ngôn ngữ kiến trúc mạch lạc, với nền vật liệu sáng vừa phải, gỗ ấm và các mảng xanh được nhìn thấy từ nhiều vị trí. Không gian không cố tạo ra cảm giác rộng bằng những bề mặt quá trắng hoặc quá bóng. Thay vào đó, tỷ lệ trần, khoảng lùi, hệ cửa và chiều sâu của ánh sáng được kiểm soát để căn nhà luôn có những lớp sáng tối tự nhiên trong ngày.

## Sân trong như một lõi sống của nhà phố

Khoảng sân nằm giữa khu tiếp khách phía trước và bếp ăn phía sau, tạo một nhịp chuyển nhẹ trước khi bước vào vùng riêng tư hơn. Ánh sáng từ mái lấy sáng đi qua lớp lam và tán cây, giảm bớt cảm giác nắng gắt trong khi vẫn cho phép bầu trời hiện diện. Từ phòng khách, bàn ăn và hành lang tầng trên, gia chủ đều có thể nhìn thấy khoảng xanh này; nhờ vậy, sân trong không chỉ là một giải pháp kỹ thuật mà thực sự trở thành phần ký ức của ngôi nhà.

Khi thiết kế sân trong cho nhà phố, thoát nước và thông gió cần được tính song song với thẩm mỹ. Bề mặt sàn, chênh cao, đường dẫn nước và vị trí trồng cây phải được giải quyết từ đầu để không tạo thành góc ẩm hoặc khó bảo trì. Những bề mặt có độ bám phù hợp, mạch gạch được xử lý gọn và hệ cửa mở đúng hướng giúp không gian hoạt động tốt trong nhiều điều kiện thời tiết, thay vì chỉ đẹp trong ảnh chụp hoàn thiện.

Mảng cây xanh được chọn theo khả năng thích nghi với ánh sáng lọc, kết hợp một vài điểm nhìn thấp để không che lấp luồng gió. Đèn hắt chân tường và ánh sáng ấm từ khu ăn giúp sân trong vẫn có chiều sâu vào buổi tối. Không cần quá nhiều chủng loại cây hay đồ trang trí; sự tĩnh lặng đến từ việc các lớp vật liệu, cây xanh và ánh sáng được đặt đúng vai trò của chúng.

## Lấy sáng sâu nhưng vẫn kiểm soát riêng tư

Mặt tiền hướng ra phố cần đáp ứng hai yêu cầu tưởng như đối lập: đón sáng cho không gian trong nhà và giữ khoảng riêng tư cần có. Lớp cửa, lam chắn và khoảng lùi được phối hợp để ánh sáng không chiếu trực tiếp quá mạnh vào khu sinh hoạt. Ban ngày, các lớp này tạo bóng đổ có nhịp điệu; buổi tối, chúng giúp ngôi nhà vẫn kín đáo khi đèn bên trong được bật.

Ở các tầng trên, hành lang và cầu thang tiếp nhận ánh sáng gián tiếp từ sân trong thay vì phụ thuộc hoàn toàn vào đèn. Cầu thang không chỉ là trục giao thông mà được xem như một khoảng chuyển cảm xúc giữa các phòng. Tay vịn, bậc và mảng tường liền kề sử dụng sắc độ trung tính để ánh sáng trở thành điểm nhấn chính, tránh việc khu vực này bị nặng nề bởi quá nhiều vật liệu tương phản.

Phòng ngủ được đặt lùi khỏi vùng sinh hoạt chung để giảm tiếng ồn và giữ sự yên tĩnh. Cửa mở, rèm và hệ tủ được bố trí theo hướng tạo những khoảng kín – mở có chủ đích. Cách tổ chức này cho phép các thành viên có không gian nghỉ ngơi độc lập, trong khi sảnh chung, bàn ăn và sân trong vẫn là những nơi dễ gặp gỡ vào mỗi ngày.

## Vật liệu bền vững theo nghĩa sử dụng lâu dài

Với nhà phố, khái niệm vật liệu bền vững không chỉ nằm ở câu chuyện nguồn gốc mà còn ở khả năng dùng lâu, dễ bảo trì và không nhanh lỗi thời. Sàn, tường và hệ tủ được chọn trong một bảng màu có độ ấm vừa phải để dễ thay đổi nội thất mềm trong tương lai. Những mảng nhấn xuất hiện có chọn lọc ở khu bếp, hốc tường hoặc mảng đầu giường, nhằm tạo cá tính mà không làm căn nhà bị chia cắt.

Khu bếp sử dụng bề mặt dễ vệ sinh, các góc lộ và cạnh tủ được xử lý rõ để giảm va chạm trong sinh hoạt. Phòng tắm ưu tiên vật liệu có độ bám, cùng hệ thoát nước và mạch hoàn thiện được kiểm tra trước khi đưa vào sử dụng. Đây là những phần ít được nhìn thấy trong ảnh nhưng quyết định căn nhà có vận hành thuận tiện hay không.

Nhà phố sân trong An Phú cho thấy một không gian đô thị không cần quá nhiều diện tích để có ánh sáng, cây xanh và sự thư thái. Khi sân trong được xem là lõi tổ chức thay vì phần trang trí thêm vào, kiến trúc, nội thất và vật liệu có thể cùng làm việc để tạo một ngôi nhà thoáng hơn, riêng tư hơn và phù hợp với đời sống gia đình qua từng giai đoạn.`,
    imageFile: '02-nha-pho-san-trong-an-phu.webp',
    isFeatured: true,
    sortOrder: 2,
  },
  {
    slug: 'biet-thu-vuon-binh-chanh',
    title:
      'Biệt thự vườn Bình Chánh: Kết nối kiến trúc, cảnh quan và vật liệu tự nhiên',
    location: 'Bình Chánh, TP. Hồ Chí Minh',
    description:
      'Hồ sơ biệt thự vườn Bình Chánh kết nối kiến trúc, cảnh quan và vật liệu tự nhiên để tạo không gian sống thoáng, ấm và bền lâu cho gia đình nhiều thế hệ.',
    content: `Biệt thự vườn tại Bình Chánh được xây dựng trên ý tưởng đưa cảnh quan trở thành một phần của sinh hoạt hằng ngày, thay vì chỉ nằm ở rìa khu đất. Không gian sống được mở về phía vườn theo nhiều hướng nhìn, từ phòng khách, bàn ăn đến các khu nghỉ riêng. Điều quan trọng không phải là làm cho toàn bộ mặt nhà trở thành kính, mà là chọn đúng những khoảng mở, bóng đổ và lớp vật liệu để bên trong luôn dễ chịu trước sự thay đổi của nắng, mưa và độ ẩm.

Hồ sơ dự án theo đuổi vẻ đẹp yên tĩnh của vật liệu tự nhiên được dùng tiết chế. Đá có bề mặt mờ, gỗ với tông trầm vừa phải, gạch đất nung và vải dệt tạo ra các lớp cảm nhận khác nhau khi đi qua từng không gian. Chúng không cạnh tranh với cây xanh mà làm nền cho màu lá, ánh sáng và những chuyển động chậm của đời sống gia đình trở nên rõ ràng hơn.

## Kiến trúc mở có chọn lọc với khu vườn

Khu sinh hoạt chung được đặt ở vị trí có thể nhìn xuyên qua hiên và khoảng cây lớn. Mái hiên sâu tạo lớp chuyển tiếp giữa trong nhà và ngoài trời, giúp giảm bức xạ trực tiếp đồng thời cho phép các hoạt động gia đình diễn ra gần thiên nhiên hơn. Cửa mở lớn được chia tỷ lệ theo từng mảng tường, nhờ vậy căn phòng vẫn có điểm tựa và không trở nên trống trải khi đóng cửa vào mùa mưa.

Thay vì dùng một lối đi chạy thẳng, tuyến di chuyển được dẫn qua những điểm dừng nhỏ: hiên ngồi, hành lang nhìn vườn, khoảng sân lát đá và khu bàn ăn ngoài trời. Các khoảng này giúp ngôi nhà có nhịp điệu, đồng thời làm cho cảnh quan được khám phá từng lớp. Đây là cách tổ chức thường phù hợp với thiết kế biệt thự vườn, nơi sự thoải mái đến từ trải nghiệm di chuyển chứ không chỉ từ diện tích phòng lớn.

Cây xanh được bố trí theo tầng cao thấp để tạo bóng mát, giữ tầm nhìn và hạn chế việc chăm sóc phức tạp. Bề mặt sân ngoài trời có độ bám phù hợp, đường thoát nước rõ ràng và ranh giới giữa bãi cỏ với lối đi được xử lý gọn. Khi kiến trúc và cảnh quan được phối hợp từ đầu, khu vườn không trở thành phần cần bảo trì riêng lẻ mà là một hệ thống hỗ trợ cho nhiệt độ, ánh sáng và cảm xúc của ngôi nhà.

## Vật liệu tự nhiên được dùng theo công năng

Những vật liệu có bề mặt chân thực luôn cần được đặt đúng nơi. Đá được ưu tiên ở khu vực có tần suất sử dụng cao hoặc tiếp xúc với độ ẩm, trong khi gỗ xuất hiện ở những mặt phẳng cần cảm giác ấm và gần gũi hơn. Gạch đất nung hoặc gạch có sắc độ khoáng tạo nhịp điệu cho sân, vách nhấn và các khoảng bán ngoài trời. Sự khác biệt về kết cấu làm không gian phong phú mà vẫn thống nhất vì tất cả cùng nằm trong một dải màu trầm, sáng vừa phải.

Ở khu bếp và bàn ăn, bề mặt được lựa chọn theo khả năng chịu sử dụng hằng ngày, dễ vệ sinh và phối hợp hài hòa với hệ tủ. Những cạnh lộ, mạch nối, chi tiết bo góc và vị trí lắp thiết bị đều cần được thống nhất trong bản vẽ trước khi gia công. Một công trình có vật liệu cao cấp không nhất thiết phải thể hiện bằng quá nhiều loại bề mặt; giá trị thường nằm ở tỷ lệ, cách nối và mức độ hoàn thiện có chủ đích.

Phòng ngủ được đưa về sắc độ dịu hơn để tạo sự tách biệt với khu sinh hoạt chung. Vải dệt, gỗ và ánh sáng gián tiếp giúp giảm cảm giác cứng của các bề mặt kiến trúc. Từ đây, tầm nhìn ra mảng xanh được giữ ở mức vừa đủ, vừa tạo liên hệ với vườn vừa đảm bảo sự riêng tư cần thiết cho nghỉ ngơi.

## Một không gian sống có thể thay đổi cùng gia đình

Biệt thự vườn không chỉ được nhìn như một hình ảnh hoàn thiện tại thời điểm bàn giao. Các khu vực sinh hoạt được chuẩn bị để có thể thích ứng: một phòng đa năng có thể là nơi đọc sách, làm việc hoặc đón khách; hiên có thể trở thành không gian ăn sáng; bàn dài trong bếp có thể phục vụ nhiều hoạt động trong ngày. Sự linh hoạt này đến từ mặt bằng rõ ràng và hệ nội thất có tỷ lệ đúng, không phải từ việc chất thêm quá nhiều chức năng vào cùng một chỗ.

Hệ chiếu sáng ngoài trời và trong nhà cũng được phân lớp theo nhịp sử dụng. Ánh sáng lối đi bảo đảm an toàn, ánh sáng hắt cây tạo chiều sâu và ánh sáng tập trung phục vụ các hoạt động cụ thể. Khi trời tối, khu vườn vẫn hiện diện nhẹ nhàng qua ô cửa thay vì biến thành một mảng đen bên ngoài, giúp cảm giác kết nối với thiên nhiên không bị ngắt quãng.

Hồ sơ biệt thự vườn Bình Chánh đề xuất một cách tiếp cận bền vững theo nghĩa thiết thực: chọn ít vật liệu hơn nhưng chọn đúng, để cảnh quan làm việc cùng kiến trúc, và ưu tiên những không gian có thể được sử dụng theo nhiều cách. Đó là nền tảng để một ngôi nhà vườn giữ được vẻ đẹp trầm tĩnh, thoáng đãng và phù hợp với nhịp sống lâu dài.`,
    imageFile: '03-biet-thu-vuon-nhiet-doi-binh-chanh.webp',
    isFeatured: true,
    sortOrder: 3,
  },
  {
    slug: 'showroom-vat-lieu-cmid-quan-7',
    title:
      'Showroom vật liệu CMID Quận 7: Không gian trải nghiệm bề mặt theo ngữ cảnh sống',
    location: 'Quận 7, TP. Hồ Chí Minh',
    description:
      'Hồ sơ showroom vật liệu CMID Quận 7 tổ chức trải nghiệm bề mặt theo từng ngữ cảnh sống, giúp việc lựa chọn vật liệu trực quan hơn trong quá trình hoàn thiện.',
    content: `Showroom vật liệu CMID tại Quận 7 được định hướng như một không gian trải nghiệm thay vì một kho mẫu thu nhỏ. Người xem không chỉ cần nhìn một viên gạch, tấm đá hay mảng gỗ ở trạng thái rời rạc; họ cần hình dung vật liệu ấy sẽ thay đổi thế nào khi đi cùng ánh sáng, đồ nội thất, mạch nối và tỷ lệ của một căn phòng thật. Vì vậy, toàn bộ không gian được tổ chức theo các ngữ cảnh sống gần gũi, để quá trình chọn vật liệu trở nên rõ ràng, chậm rãi và có cơ sở hơn.

Ngôn ngữ thiết kế giữ sự ấm áp của một không gian nội thất cao cấp nhưng tránh tạo cảm giác xa cách. Những bề mặt lớn được để cho vật liệu tự thể hiện, trong khi hệ trưng bày, ánh sáng và biển chỉ dẫn đóng vai trò hỗ trợ. Khách có thể quan sát sự khác nhau giữa bề mặt mờ, satin, vân tự nhiên hoặc hiệu ứng khoáng ở khoảng cách gần, sau đó nhìn chúng trong một tổng thể đã được đặt đúng tỷ lệ.

## Trưng bày vật liệu theo cách con người sử dụng

Khu đón tiếp mở đầu bằng các bảng vật liệu nền, nơi khách dễ dàng cảm nhận sắc độ, kết cấu và kích thước. Thay vì xếp dày mẫu theo danh mục, các nhóm bề mặt được sắp xếp theo mối quan hệ có thể ứng dụng cùng nhau: sàn với tường, đá bếp với cánh tủ, gạch phòng tắm với phụ kiện và ánh sáng. Cách tiếp cận này giúp cuộc trao đổi với kiến trúc sư hoặc tư vấn viên bắt đầu từ nhu cầu không gian, không chỉ từ tên một sản phẩm.

Các vignette mô phỏng phòng khách, bếp, phòng tắm và khu ngoài trời được bố trí như những lát cắt của một ngôi nhà. Mỗi bối cảnh chỉ sử dụng số lượng vật liệu vừa đủ để người xem đọc được tỷ lệ và công năng. Chẳng hạn, một mảng bếp cho phép kiểm tra độ tương phản giữa tấm ốp, mặt bàn và tay nắm; khu phòng tắm giúp quan sát bề mặt dưới ánh sáng dịu cùng các chi tiết thoát nước và chà ron; khu ngoài trời tập trung vào độ bám, khả năng vệ sinh và cảm giác khi đi chân trần.

Mẫu có thể được đặt cạnh nhau trên bàn tư vấn, nơi ánh sáng được điều chỉnh gần với điều kiện nhà ở hơn. Việc chuyển từ không gian trưng bày lớn sang bàn vật liệu nhỏ giúp khách kiểm tra những yếu tố thực tế như sắc độ khi gặp gỗ, màu sơn, vải sofa hoặc kim loại. Đây là bước cần thiết để một lựa chọn đẹp trên tường showroom vẫn phù hợp khi đi vào dự án hoàn thiện.

## Ánh sáng dẫn dắt cảm nhận về bề mặt

Vật liệu thay đổi đáng kể dưới các nguồn sáng khác nhau, vì thế ánh sáng trong showroom không chỉ dùng để làm không gian nổi bật. Ánh sáng nền tạo độ nhìn chung, ánh sáng rọi nhẹ làm rõ vân và kết cấu, còn các vùng mô phỏng ánh sáng ấm hoặc trung tính giúp người xem so sánh cảm giác của bề mặt theo từng bối cảnh. Sự thay đổi có kiểm soát này giúp hạn chế việc lựa chọn chỉ dựa vào một khoảnh khắc hoặc một góc chụp.

Đối với các tấm khổ lớn, khoảng lùi đủ xa cho phép khách nhìn được nhịp vân, độ chuyển màu và tỷ lệ thực của vật liệu. Đối với mẫu nhỏ, hệ đèn được giữ dịu để tránh làm sai màu. Mục tiêu không phải là biến mọi bề mặt thành một điểm nhấn thị giác, mà là tạo điều kiện để khách đánh giá chúng trung thực và dễ so sánh.

Các điểm ngồi trao đổi được đặt ở những vùng yên hơn, có tầm nhìn đến mẫu nhưng không bị dòng người qua lại làm gián đoạn. Tại đây, bản vẽ, ảnh tham khảo và mẫu vật liệu có thể được đặt cạnh nhau để thảo luận về công năng, ngân sách, chi tiết thi công và phương án phối hợp. Một showroom tốt không chỉ cung cấp cảm hứng; nó còn giúp biến cảm hứng thành quyết định có thể thực hiện.

## Hành trình chọn vật liệu rõ ràng và có trách nhiệm

Hành trình trải nghiệm được thiết kế từ tổng quan đến chi tiết. Khách bắt đầu với bảng màu và nhóm chất liệu, tiếp tục quan sát vật liệu trong ngữ cảnh phòng, sau đó mới so sánh mẫu cụ thể theo dự án của mình. Trình tự này giảm cảm giác choáng ngợp trước quá nhiều lựa chọn và khuyến khích người xem đặt câu hỏi đúng: bề mặt này dùng ở đâu, chịu được điều gì, cần thi công ra sao và sẽ được bảo trì như thế nào.

Các khu trưng bày cũng cho phép nói thẳng về những giới hạn của vật liệu. Một bề mặt có thể rất phù hợp cho tường nhưng chưa chắc tối ưu ở khu vực ẩm; một tấm đá đẹp cần được tính trước vị trí mạch nối và lỗ khoét; một loại gạch có vẻ nhẹ nhàng trong phòng mẫu cần được kiểm tra độ bám khi dùng ngoài trời. Cách tư vấn minh bạch này giúp khách hàng, nhà thiết kế và đơn vị thi công cùng có một nền tảng thông tin rõ hơn trước khi chốt phương án.

Showroom vật liệu CMID Quận 7 vì vậy được xem như nơi vật liệu được đặt trở lại trong đời sống. Khi bề mặt, ánh sáng, công năng và chi tiết thi công được nhìn cùng nhau, việc chọn vật liệu nội thất không còn là quyết định cảm tính đơn lẻ mà trở thành một phần có định hướng của quá trình kiến tạo không gian sống.`,
    imageFile: '04-showroom-vat-lieu-quan-7.webp',
    isFeatured: true,
    sortOrder: 4,
  },
  {
    slug: 'van-phong-sang-tao-nam-sai-gon',
    title:
      'Văn phòng sáng tạo Nam Sài Gòn: Không gian linh hoạt cho đội ngũ hiện đại',
    location: 'Nam Sài Gòn, TP. Hồ Chí Minh',
    description:
      'Hồ sơ văn phòng sáng tạo Nam Sài Gòn đề xuất không gian làm việc linh hoạt, cân bằng tập trung, kết nối và nhận diện thương hiệu mỗi ngày làm việc.',
    content: `Văn phòng sáng tạo Nam Sài Gòn được phát triển với quan điểm rằng nơi làm việc tốt không phải là một mặt bằng chứa thật nhiều bàn ghế. Đó là một hệ không gian có thể hỗ trợ nhiều trạng thái trong cùng một ngày: tập trung sâu, trao đổi nhanh, họp nhóm, tiếp khách, nghỉ ngắn và làm việc độc lập. Khi cách làm việc thay đổi liên tục, thiết kế nội thất văn phòng cần tạo được khung vận hành linh hoạt mà vẫn giữ cảm giác rõ ràng, dễ định hướng và có bản sắc.

Thay vì dành phần lớn diện tích cho một kiểu chỗ ngồi cố định, dự án phân bổ không gian theo mức độ riêng tư và cường độ tương tác. Khu làm việc chung có ánh sáng đều, bàn dài và những khoảng đệm vừa đủ. Phòng họp kín được đặt lùi khỏi dòng di chuyển chính. Các góc trao đổi mở, khu thư viện nhỏ và bàn cao được đưa vào gần nhau để tạo điều kiện cho những cuộc gặp ngắn mà không làm gián đoạn người đang cần tập trung.

## Mặt bằng làm việc linh hoạt nhưng không hỗn độn

Khu vực chung được tổ chức bằng các cụm nội thất thay vì vách ngăn cao. Hệ tủ thấp, bồn cây, bảng ghim và các mảng tiêu âm mềm vừa định hình đường đi vừa giữ được tầm nhìn thoáng. Nhân sự có thể nhận biết nhanh đâu là nơi dành cho công việc cá nhân, đâu là nơi phù hợp để trao đổi mà không cần quá nhiều biển báo. Sự rõ ràng này quan trọng với thiết kế văn phòng hiện đại vì nó giúp mọi người tự điều chỉnh hành vi theo không gian.

Các phòng họp được chia theo mục đích sử dụng thay vì chỉ theo sức chứa. Một phòng nhỏ cho cuộc gọi hoặc trao đổi tập trung cần ánh sáng, âm học và bàn ghế khác với một phòng dùng để trình bày ý tưởng. Những không gian có thể đặt trước được bố trí ở mép mặt bằng, trong khi khu họp ngắn đặt gần cụm làm việc để giảm thời gian di chuyển. Nhờ vậy, văn phòng vận hành linh hoạt mà không cần chuyển đổi toàn bộ nội thất mỗi khi có nhu cầu mới.

Khu tiếp khách và bàn cộng tác được đặt gần cửa vào nhưng không tách rời hoàn toàn khỏi phần còn lại. Khách vẫn cảm nhận được nhịp sống của đội ngũ, trong khi các cuộc trao đổi cần riêng tư có thể chuyển vào phòng họp kín. Cách tổ chức này giúp trải nghiệm đón tiếp có sự cởi mở, đồng thời không làm lộ quá nhiều hoạt động nội bộ trong một ngày làm việc thông thường.

## Vật liệu hỗ trợ tập trung và nhận diện thương hiệu

Bảng vật liệu của văn phòng ưu tiên những lớp nền bền, ít gây mệt mỏi thị giác và dễ bảo trì. Sàn có sắc độ trung tính giúp kết nối các khu vực, gỗ sáng tạo cảm giác ấm ở những nơi gặp gỡ, còn kim loại sơn mờ và vải tiêu âm đưa vào nhịp hiện đại cần thiết. Màu nhận diện không được phủ đều mọi nơi mà xuất hiện có chọn lọc ở mảng đồ họa, chi tiết nội thất hoặc các điểm định hướng, để không gian vẫn giữ được độ tinh tế khi nhìn trong thời gian dài.

Âm học được xem là một phần của trải nghiệm chứ không phải hạng mục xử lý sau cùng. Bề mặt trần, thảm khu vực, rèm và panel mềm được phối hợp để giảm dội âm tại vùng làm việc chung. Ở phòng họp, các điểm phản xạ mạnh được kiểm soát bằng vật liệu phù hợp với tỷ lệ căn phòng. Một môi trường nghe dễ chịu làm cuộc trò chuyện bớt căng thẳng, đồng thời giúp những người cần tập trung không phải liên tục đeo tai nghe để tách khỏi tiếng ồn.

Hệ chiếu sáng được phân lớp theo công năng. Bàn làm việc nhận ánh sáng đều, hạn chế chói trên màn hình; góc thư giãn và tiếp khách dùng ánh sáng ấm hơn để chuyển nhịp; các khu trình bày có khả năng điều chỉnh theo nội dung. Khi ánh sáng và vật liệu được tính cùng nhau, văn phòng không chỉ đẹp ở thời điểm mở cửa mà còn giữ được sự dễ chịu qua nhiều giờ sử dụng.

## Không gian nuôi dưỡng kết nối của đội ngũ

Một phần quan trọng của dự án là những khoảng không gian không mang tên phòng họp hay chỗ ngồi cố định. Đó có thể là bàn cao cạnh cửa sổ, ghế dài cạnh giá sách, khu pha chế nhỏ hoặc hiên xanh. Những điểm dừng này cho phép một cuộc trò chuyện diễn ra tự nhiên, giúp nhân sự đổi tư thế sau thời gian làm việc dài và làm văn phòng có cảm giác gần gũi hơn.

Tuy nhiên, tính kết nối chỉ có ý nghĩa khi đi cùng khả năng tôn trọng sự tập trung. Dòng di chuyển chính được tách khỏi những bàn cần yên tĩnh, khu ăn uống được xử lý để không truyền mùi và tiếng ồn sâu vào khu làm việc, còn các thiết bị kỹ thuật được che giấu trong hệ tủ dễ tiếp cận khi bảo trì. Những quyết định nhỏ này thể hiện cách thiết kế nội thất văn phòng cần phục vụ cả văn hóa làm việc lẫn vận hành thực tế.

Hồ sơ văn phòng sáng tạo Nam Sài Gòn hướng đến một môi trường có thể đồng hành cùng đội ngũ thay vì áp đặt một cách làm việc duy nhất. Khi mặt bằng, ánh sáng, âm học và vật liệu được tổ chức có chủ đích, nơi làm việc trở thành một công cụ hỗ trợ sự tập trung, giao tiếp và nhận diện thương hiệu một cách bền vững.`,
    imageFile: '05-van-phong-sang-tao-nam-sai-gon.webp',
    isFeatured: false,
    sortOrder: 5,
  },
  {
    slug: 'khach-san-boutique-hoi-an',
    title:
      'Khách sạn boutique Hội An: Diễn giải vật liệu bản địa trong không gian lưu trú',
    location: 'Hội An, Quảng Nam',
    description:
      'Hồ sơ khách sạn boutique Hội An diễn giải vật liệu bản địa, ánh sáng và nhịp điệu sân trong cho trải nghiệm lưu trú giàu cảm xúc và giàu bản sắc.',
    content: `Khách sạn boutique tại Hội An được hình dung như một nơi lưu trú cho phép du khách cảm nhận nhịp sống địa phương bằng không gian, ánh sáng và vật liệu thay vì những dấu hiệu trang trí sáo mòn. Dự án không sao chép nguyên trạng một ngôi nhà cổ, cũng không phủ lên đó ngôn ngữ hiện đại tách rời bối cảnh. Thay vào đó, thiết kế tìm cách diễn giải những phẩm chất quen thuộc của miền phố cổ: hiên sâu, sân trong, bóng râm, bề mặt có độ mộc và sự chuyển tiếp chậm rãi giữa công cộng với riêng tư.

Trải nghiệm bắt đầu từ cổng vào, nơi âm thanh đường phố được làm dịu dần qua một khoảng đệm cây xanh và lớp tường có kết cấu. Sảnh không quá lớn nhưng có chiều sâu, cho phép khách dừng lại, quan sát ánh sáng và nhận biết hướng đi trước khi vào khu lưu trú. Sự tiết chế này giúp khách sạn giữ cảm giác thân mật, phù hợp với quy mô boutique nơi mỗi không gian cần có cá tính nhưng vẫn kết nối với một câu chuyện chung.

## Sân trong tạo nhịp nghỉ giữa các không gian

Sân trong là lõi tổ chức của dự án, mang ánh sáng và không khí vào các hành lang, khu ăn sáng và phòng ở gần đó. Không gian này không được xem như một khoảng trang trí thuần túy; nó cần có bóng râm, bề mặt thoát nước tốt, cây xanh phù hợp và những góc ngồi thật sự được sử dụng. Khi trời nắng, tán cây và hiên giảm bức xạ trực tiếp. Khi mưa, tiếng nước và lớp mái tạo thành một trải nghiệm riêng mà khách có thể quan sát từ hành lang hoặc phòng chung.

Tuyến di chuyển quanh sân được chia thành các đoạn ngắn với thay đổi về ánh sáng và chất liệu dưới chân. Gạch có sắc độ đất, đá mờ và gỗ sẫm xuất hiện theo công năng của từng vùng, tạo ra cảm giác phong phú mà không cần quá nhiều màu sắc. Những chi tiết như tay vịn, đèn tường, bồn cây và ngưỡng cửa được giữ ở tỷ lệ vừa phải để du khách cảm nhận sự chăm chút khi đến gần, thay vì bị áp đảo bởi trang trí.

Khu ăn sáng mở về phía sân nhưng được che bằng lớp mái và rèm nhẹ. Bàn ghế được chọn để có thể phục vụ bữa ăn, trò chuyện và làm việc ngắn trong ngày. Độ ồn, luồng gió và hướng nắng được xem xét cùng lúc, bởi một không gian đẹp nhưng quá nóng, quá vang hoặc khó di chuyển sẽ không tạo ra trải nghiệm lưu trú tốt. Đây là cách kiến trúc khách sạn boutique đưa tiện nghi vào trong những chi tiết tưởng như giản dị.

## Vật liệu bản địa được diễn giải bằng ngôn ngữ đương đại

Vật liệu bản địa không nên được đưa vào như một lớp trang trí minh họa. Trong dự án này, sắc độ của đất nung, đá tự nhiên, gỗ và vải dệt được lấy làm điểm khởi đầu cho bảng màu, sau đó được tinh giản theo tỷ lệ và công năng của không gian hiện đại. Bề mặt có độ mờ, vân vừa phải và cảm giác chạm chân thực giúp căn phòng giữ sự ấm áp, đồng thời không bị nặng khi dùng trong diện tích lưu trú vừa phải.

Phòng ngủ sử dụng nền tường sáng ấm, nội thất gỗ có đường nét gọn và điểm nhấn từ vải, mây đan hoặc gốm được đặt có chọn lọc. Ánh sáng đầu giường, đèn đọc sách và rèm được kiểm soát để khách có thể điều chỉnh không khí theo thời gian trong ngày. Phòng tắm tiếp nối bảng vật liệu của phòng ngủ nhưng chuyển sang các bề mặt có độ bám, dễ vệ sinh và chịu ẩm phù hợp hơn. Việc chuyển đổi này giữ được tính liên tục mà không đánh đổi công năng.

Các chi tiết hoàn thiện được chú trọng vì chúng quyết định cảm nhận về chất lượng lưu trú. Mạch gạch, nẹp, tay nắm, mép bàn, vị trí ổ cắm và khả năng bảo trì của bề mặt đều được tính cùng với hình ảnh tổng thể. Một khách sạn có bản sắc không chỉ được tạo bởi khu vực chụp ảnh đẹp; nó được tạo bởi những khoảnh khắc rất nhỏ khi khách mở cửa, đặt đồ, bước chân trần trên sàn hay nghỉ lại bên cửa sổ.

## Lưu trú bền vững bắt đầu từ trải nghiệm dùng lâu

Thiết kế lưu trú bền vững cần cân bằng giữa cảm xúc, vận hành và khả năng chăm sóc. Vật liệu được ưu tiên theo hướng dễ thay thế cục bộ khi cần, có khả năng chịu tần suất sử dụng cao và không quá phụ thuộc vào một xu hướng ngắn hạn. Hệ nội thất có tỷ lệ linh hoạt, để việc làm mới phòng trong tương lai có thể diễn ra từng phần mà không phá vỡ tổng thể.

Ánh sáng tự nhiên được tận dụng ở các không gian chung nhưng luôn đi cùng lớp che nắng, rèm và hướng mở cửa phù hợp. Hệ chiếu sáng nhân tạo dùng để hỗ trợ cảm xúc và an toàn, không cố thay thế hoàn toàn ánh sáng trời. Cây xanh, nước và các bề mặt thoáng được tổ chức để tạo vi khí hậu dễ chịu hơn, đồng thời giữ việc chăm sóc ở mức phù hợp với vận hành hằng ngày.

Hồ sơ khách sạn boutique Hội An đề xuất một trải nghiệm lưu trú có chiều sâu từ chính bối cảnh của nó. Bằng cách để sân trong, vật liệu và ánh sáng dẫn dắt hành trình, dự án tạo ra không gian gần gũi, chậm rãi và có thể được nhớ đến không phải vì một hình ảnh đơn lẻ, mà vì cảm giác nhất quán trong suốt thời gian khách ở lại.`,
    imageFile: '06-khach-san-boutique-hoi-an.webp',
    isFeatured: false,
    sortOrder: 6,
  },
  {
    slug: 'can-ho-nghi-duong-ho-tram',
    title:
      'Căn hộ nghỉ dưỡng Hồ Tràm: Bảng vật liệu nhẹ cho nhịp sống ven biển',
    location: 'Hồ Tràm, Bà Rịa – Vũng Tàu',
    description:
      'Hồ sơ căn hộ nghỉ dưỡng Hồ Tràm chọn bảng vật liệu nhẹ, bền và dễ bảo trì để kết nối nội thất với nhịp sống ven biển một cách tự nhiên hằng ngày.',
    content: `Căn hộ nghỉ dưỡng tại Hồ Tràm được định hướng như một nơi trở về nhẹ nhàng, nơi nhịp sống ven biển được cảm nhận qua ánh sáng, gió và những bề mặt có độ thoáng thay vì qua các biểu tượng trang trí trực tiếp. Thiết kế không cố biến không gian thành một phiên bản thu nhỏ của khu nghỉ dưỡng. Thay vào đó, căn hộ ưu tiên cảm giác dễ mở cửa, dễ cất đồ, dễ vệ sinh và có nhiều khoảng nhìn để người ở có thể thư giãn ngay từ những thao tác đầu tiên khi đến nơi.

Bảng màu bắt đầu từ các sắc độ của cát, đá sáng, gỗ nhạt và xanh xám dịu. Những màu này không cạnh tranh với ánh sáng bên ngoài mà làm nền cho bầu trời, cây xanh và mặt nước trở thành một phần của nội thất. Đồ đạc được lựa chọn theo đường nét gọn, có khoảng hở phía dưới hoặc bên cạnh để gió và ánh sáng có thể đi qua, giúp căn hộ tránh cảm giác nặng nề trong điều kiện khí hậu ven biển.

## Mở không gian theo hướng nhìn và luồng gió

Phòng khách, bàn ăn và bếp được đặt trong một dải liên tục hướng về ban công. Khi cửa mở, ranh giới giữa trong nhà và ngoài trời trở nên mềm hơn nhưng vẫn có lớp rèm, vách hoặc cánh trượt để kiểm soát nắng và riêng tư vào những thời điểm cần thiết. Sofa thấp, bàn ăn mảnh và hệ tủ áp tường giúp giữ lối đi rõ, đồng thời không che mất tầm nhìn khi người ở ngồi hoặc đứng trong không gian chung.

Ban công được xem là một phòng ngoài trời thu nhỏ, không chất quá nhiều đồ mà giữ đủ chỗ cho hai người ngồi, một vài chậu cây và khoảng lưu thông an toàn. Bề mặt sàn cần có độ bám phù hợp, khả năng thoát nước tốt và sắc độ không quá khó bảo trì. Cách xử lý này giúp khu vực ban công thực sự được dùng cho bữa sáng, đọc sách hoặc ngắm trời thay vì chỉ xuất hiện trong ảnh hoàn thiện.

Trong phòng ngủ, giường được đặt để đón ánh sáng dịu vào buổi sáng nhưng không bị nắng chiếu trực tiếp kéo dài. Rèm hai lớp cho phép người dùng chuyển đổi từ riêng tư sang mở thoáng tùy thời điểm. Các chi tiết lưu trữ được đưa vào hệ tủ âm hoặc băng ghế có khoang chứa, để hành lý và đồ dùng kỳ nghỉ không làm căn phòng trở nên lộn xộn sau vài ngày sử dụng.

## Chọn vật liệu phù hợp với môi trường ven biển

Môi trường gần biển đặt ra yêu cầu rõ ràng về độ ẩm, cát bụi, hơi muối và tần suất vệ sinh. Vì thế, vật liệu trong căn hộ không chỉ được chọn theo ảnh mẫu mà còn theo cách chúng phản ứng với sử dụng thực tế. Sàn có bề mặt mờ dễ lau, tường với sắc độ ổn định và các chi tiết kim loại được xử lý phù hợp giúp tổng thể giữ được vẻ sạch sẽ mà không đòi hỏi chăm sóc quá cầu kỳ.

Khu bếp dùng mặt bàn và backsplash có đường nối được tính gọn, hạn chế những vùng dễ bám dầu mỡ hoặc khó lau. Cánh tủ, tay nắm và thiết bị được sắp xếp để thao tác trong kỳ nghỉ không trở thành gánh nặng. Phòng tắm chuyển sang bề mặt có độ bám tốt hơn, cùng hệ thoát nước và mạch hoàn thiện rõ ràng để việc sử dụng sau khi đi biển hoặc bơi không làm không gian nhanh xuống cấp.

Vật liệu mềm như rèm, vải bọc và thảm được cân nhắc theo khả năng tháo giặt, làm sạch hoặc thay thế theo mùa. Chúng mang lại độ êm và ấm cần thiết cho nội thất nhưng không nên biến thành những lớp dày khó bảo trì trong khí hậu ẩm. Sự cân bằng giữa bề mặt cứng bền và chất liệu mềm nhẹ tạo nên trải nghiệm nghỉ dưỡng thoải mái mà vẫn thực tế.

## Một căn hộ nghỉ dưỡng cho nhiều cách ở

Không gian được chuẩn bị để phục vụ cả chuyến đi ngắn lẫn kỳ nghỉ dài hơn. Bàn ăn có thể dùng cho bữa sáng, làm việc từ xa hoặc một buổi trò chuyện nhỏ; ghế đọc cạnh cửa sổ tạo một điểm rút lui riêng tư; hệ đèn chia lớp giúp căn hộ giữ được sự thư giãn khi trời tối. Những công năng này không cần phô trương, nhưng làm thay đổi đáng kể cách người ở cảm nhận về sự tiện nghi.

Hình ảnh ven biển chỉ xuất hiện gián tiếp qua bảng màu, kết cấu và độ thoáng của không gian. Thay vì sử dụng quá nhiều họa tiết mô phỏng sóng, vỏ sò hay màu xanh đậm, dự án để ánh sáng tự nhiên và cảnh quan bên ngoài tự kể câu chuyện. Nhờ vậy, nội thất có thể giữ được sức sống lâu hơn và không nhanh trở nên gắn chặt với một xu hướng trang trí nhất thời.

Hồ sơ căn hộ nghỉ dưỡng Hồ Tràm cho thấy thiết kế ven biển có thể đồng thời nhẹ nhàng và bền bỉ. Khi mặt bằng, vật liệu, lưu trữ và chi tiết bảo trì được giải quyết cùng nhau, căn hộ không chỉ đẹp trong những ngày đầu đến mà còn trở thành nơi dễ quay lại, dễ sử dụng và thật sự mang lại cảm giác nghỉ ngơi cho nhiều người ở khác nhau.`,
    imageFile: '07-can-ho-nghi-duong-ho-tram.webp',
    isFeatured: false,
    sortOrder: 7,
  },
  {
    slug: 'nha-vuon-da-lat',
    title: 'Nhà vườn Đà Lạt: Tổ chức không gian ấm áp giữa khí hậu cao nguyên',
    location: 'Đà Lạt, Lâm Đồng',
    description:
      'Hồ sơ nhà vườn Đà Lạt tổ chức không gian ấm áp, đón sáng và thích ứng khí hậu cao nguyên bằng các lớp vật liệu gần gũi, bền vững trong đời sống hằng ngày.',
    content: `Nhà vườn Đà Lạt được đặt trong bối cảnh khí hậu có nhiều thay đổi trong một ngày: sáng dịu, trưa nhiều nắng, chiều se lạnh và những khoảng mưa bất chợt. Vì vậy, câu chuyện thiết kế không chỉ là mở rộng tầm nhìn ra vườn. Ngôi nhà cần biết cách đón nắng khi cần, giữ ấm khi nhiệt độ giảm, tạo chỗ trú khô ráo khi mưa và vẫn cho phép người ở cảm nhận rõ cây cối, sương và địa hình xung quanh.

Phương án hướng đến vẻ ấm áp có tiết chế, lấy gỗ, đá, vải dệt và những bề mặt khoáng làm nền. Các lớp vật liệu không được dùng để tạo cảm giác nặng hay hoài cổ quá mức; chúng được cân bằng bằng ánh sáng tự nhiên, mảng tường sáng và những khoảng cửa vừa đủ. Kết quả là một không gian có chiều sâu vào ngày mưa nhưng vẫn thoáng, sáng và dễ chịu khi nắng lên.

## Đón sáng, giữ ấm và tạo khoảng chuyển khí hậu

Khu sinh hoạt chung đặt ở vị trí có thể nhận ánh sáng buổi sáng và nhìn ra khoảng vườn chính. Cửa mở lớn đi cùng mái hiên, rèm và lớp kính phù hợp để không gian không bị quá lạnh hoặc quá chói. Thay vì coi hệ cửa là ranh giới đơn giản giữa trong và ngoài, dự án xem đó là thiết bị điều tiết: mở ra khi thời tiết đẹp, khép lại khi có mưa hoặc gió lạnh, nhưng luôn giữ được tầm nhìn tới cây xanh.

Hiên là khoảng chuyển quan trọng trước khi bước vào nhà. Đây là nơi đặt ghế ngồi, để giày, quan sát mưa hoặc dừng lại sau khi đi trong vườn. Sàn hiên sử dụng bề mặt có độ bám, thoát nước rõ và sắc độ phù hợp với đất, đá, cây cối xung quanh. Khi được xử lý tốt, hiên không chỉ bảo vệ nội thất khỏi nước và bụi mà còn làm trải nghiệm vào nhà trở nên chậm rãi, giàu cảm xúc hơn.

Lò sưởi hoặc điểm ấm trung tâm được xem như một phần của khu sinh hoạt chung, không phải đạo cụ trang trí. Vị trí của nó cần gắn với ghế ngồi, tầm nhìn và hệ thông gió phù hợp. Vào những ngày lạnh, ánh sáng ấm, vải dệt và bề mặt gỗ cùng tạo nên cảm giác quây quần. Vào những ngày nắng, các yếu tố này lùi về nền để căn phòng vẫn giữ sự tươi sáng và nhẹ nhàng.

## Vật liệu gần gũi với cảnh quan cao nguyên

Đá tự nhiên hoặc gạch có sắc độ khoáng được dùng tại những khu vực tiếp xúc nhiều với sân vườn, lối đi và độ ẩm. Chúng tạo cảm giác vững chắc dưới chân, đồng thời dễ kết nối với cảnh quan mà không cần dùng quá nhiều màu. Gỗ xuất hiện ở trần, tủ, bàn hoặc các mặt phẳng cần cảm giác ấm, nhưng được bảo vệ và đặt ở vị trí phù hợp với điều kiện môi trường để quá trình sử dụng lâu dài ổn định hơn.

Trong nội thất, bảng màu được xây dựng từ kem, nâu nhạt, xám đá và xanh cây dịu. Những sắc độ này cho phép ánh sáng thay đổi trong ngày trở thành một phần của không gian. Vải bọc và rèm được chọn theo kết cấu, tạo độ êm cho phòng khách và phòng ngủ mà không che lấp hoàn toàn cảnh quan. Sự tiết chế về màu sắc làm cho các chi tiết thủ công, tranh nhỏ hoặc đồ gốm có cơ hội nổi bật một cách tự nhiên.

Khu bếp và bàn ăn kết nối trực tiếp với vườn nhưng vẫn được tổ chức gọn để phục vụ sinh hoạt hằng ngày. Mặt bàn, khu sơ chế, hệ tủ và ánh sáng được tính theo thao tác thực tế, đặc biệt ở những thời điểm gia đình quây quần. Khi thiết kế nhà vườn, các không gian dùng chung không cần quá lớn; điều quan trọng hơn là chúng có tỷ lệ thân mật, có tầm nhìn đẹp và dễ chuyển sang hoạt động khác trong ngày.

## Nhà vườn cho đời sống chậm và linh hoạt

Các phòng riêng được đặt để vừa có khoảng tĩnh vừa không tách rời hoàn toàn khỏi phần còn lại. Phòng ngủ mở về những mảng xanh được chọn lọc, ưu tiên ánh sáng dịu và khả năng che chắn tốt vào buổi tối. Một phòng đa năng có thể là nơi đọc sách, làm việc, vẽ hoặc đón khách ở lại. Hệ lưu trữ được đưa vào tường và các khoảng dưới băng ghế để đồ dùng không lấn chiếm không gian nhìn ra vườn.

Đường đi trong vườn được tổ chức thành những quãng ngắn, có chỗ ngồi, bậc chuyển cao độ và khoảng nhìn khác nhau. Không gian ngoài trời vì vậy có thể được sử dụng vào nhiều thời điểm, thay vì chỉ là cảnh nền nhìn từ phòng khách. Ánh sáng lối đi được giữ vừa đủ để an toàn trong sương tối, còn ánh sáng hắt cây được sử dụng tiết chế để bầu trời đêm vẫn là một phần của trải nghiệm.

Hồ sơ nhà vườn Đà Lạt đề xuất một lối sống gần thiên nhiên nhưng không lãng mạn hóa những yêu cầu vận hành thực tế. Khi khả năng giữ ấm, thoát nước, bảo trì vật liệu và tổ chức lưu trữ được giải quyết đồng thời với ánh sáng, cảnh quan và cảm xúc, ngôi nhà có thể trở thành nơi trú ngụ ấm áp, linh hoạt và bền vững giữa khí hậu cao nguyên.`,
    imageFile: '08-nha-vuon-da-lat.webp',
    isFeatured: false,
    sortOrder: 8,
  },
];
