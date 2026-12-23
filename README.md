# Celestia Lab

Một nhà chiếu hình vũ trụ mở ngay trong trình duyệt. Có chín cảnh, và mọi thứ trong cảnh đều chạy bằng lực hấp dẫn tính thật chứ không phải phim quay sẵn. Bạn kéo thời gian đi tới hoặc quay ngược, thả thêm hành tinh rồi xem nó trụ được mấy vòng.

**Mở xem:** https://thanhlampro1012.github.io/Celestia_Lab/

![Gargantua trong Celestia Lab](public/og-cover.png)

[![CI](https://github.com/thanhlampro1012/Celestia_Lab/actions/workflows/ci.yml/badge.svg)](https://github.com/thanhlampro1012/Celestia_Lab/actions/workflows/ci.yml)
[![Deploy to GitHub Pages](https://github.com/thanhlampro1012/Celestia_Lab/actions/workflows/deploy.yml/badge.svg)](https://github.com/thanhlampro1012/Celestia_Lab/actions/workflows/deploy.yml)

## Xem và chơi

- **Bánh xe thời gian.** Kéo sang phải thì nhanh dần, sang trái thì mọi thứ bay ngược lại đúng đường cũ.
- **Thả thêm một thế giới.** Chọn đá, sao chổi, hành tinh khí, sao đỏ, sao xanh hay hố đen, rồi kéo ra sau và buông như bắn ná. Máy báo trước nó sẽ ở lại, rơi hay bay mất, đếm số vòng nó trụ được và giữ kỷ lục cho từng cảnh.
- **Lời dẫn.** Mỗi cảnh có một người kể chuyện viết tay bằng tiếng Việt và tiếng Anh. Có chuyện gì xảy ra thì kể ngay chuyện đó.
- **Năm thử thách**, chụp ảnh, quay phim, gửi cảnh cho người khác bằng một đường dẫn, cất cảnh để mở lại.
- **Bàn máy** cho ai muốn đào sâu: thuyết tương đối, sóng hấp dẫn, điểm Lagrange, tính đường bay Hohmann, biểu đồ năng lượng, tải số liệu CSV.

## Chín cảnh

| Cảnh | Xem gì |
| --- | --- |
| Hệ mặt trời thu nhỏ | Mặt trăng bám theo Terra, sao chổi đi rồi lại về |
| Hai mặt trời | Hai ngôi sao dìu nhau quanh một điểm trống |
| Vũ điệu số tám | Ba ngôi sao đuổi nhau trên một đường, lời giải tìm ra năm 1993 |
| Chỗ đứng yên giữa trời | Các điểm Lagrange, nơi kính JWST đang đậu |
| Đá gom thành hành tinh | Hai mươi mấy hòn đá va nhau và lớn dần |
| Gargantua | Hố đen với đĩa khí, bẻ cong ánh sáng |
| Bị kéo thành sợi | Hành tinh lại gần hố đen quá thì bị xé |
| Hai hố đen nhập làm một | Năm vòng trong nửa phút, vòng sau nhanh hơn vòng trước |
| Hai thiên hà gặp nhau | 1.600 ngôi sao đi xuyên qua nhau |

## Phím tắt

`Space` dừng và chạy, `←` `→` đổi nhịp thời gian, `T` đảo chiều, `P` danh sách cảnh, `S` thả vật, `H` ẩn hết chữ, `L` thử thách, `Ctrl K` tìm nhanh, `?` xem đủ các phím.

## Chạy trên máy

```powershell
npm.cmd install
npm.cmd run dev        # mở bản đang sửa
npm.cmd test           # kiểm tra phần tính toán, lời văn và giao diện
npm.cmd run build      # kiểm kiểu và đóng gói vào dist
npm.cmd run test:e2e   # mở trình duyệt thật và bấm thử (cần build trước)
```

Không muốn tải trình duyệt của Playwright thì dùng Edge có sẵn:

```powershell
$env:PW_CHANNEL="msedge"; npm.cmd run test:e2e
```

## Bên trong

TypeScript, Vite và three.js, không có máy chủ. Phần tính toán chạy trong Web Worker nên hình không bị khựng.

- `src/physics`: tính lực và bước thời gian (Velocity Verlet, Yoshida bậc 4), cây Barnes-Hut cho cảnh nhiều sao, tương đối rộng bậc 1PN và phần mất năng lượng do sóng hấp dẫn 2.5PN. Chín cảnh nằm ở `presets.ts`.
- `src/render`: cảnh ba chiều và các shader.
- `src/ui`: bánh xe thời gian, người dẫn chuyện, lời chỉ cho người mới.
- `src/lab`: thử thách, đếm vòng.
- `src/i18n/strings.ts`: mọi câu chữ, mỗi dòng gồm tiếng Việt và tiếng Anh.

Đơn vị trong cảnh đã được chỉnh cho dễ xem. Tốc độ ánh sáng ở đây là 28 và sóng hấp dẫn được khuếch đại 8 lần, nên đừng dùng số trong app để tính chuyện thật. Tài liệu kỹ thuật của các bản trước nằm ở [docs/PRD_AND_ARCHITECTURE.md](docs/PRD_AND_ARCHITECTURE.md).

## Giấy phép

Mã nguồn theo [MIT](LICENSE). Phông Josefin Sans và Hanken Grotesk theo SIL Open Font License, xem [src/fonts/OFL.txt](src/fonts/OFL.txt).
