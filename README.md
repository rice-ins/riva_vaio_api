# vaio-api

Backend cho website kỳ thi VAIO: tra cứu kết quả vòng 1, tải chứng chỉ, cấp SBD vòng 2, nhận yêu cầu chỉnh sửa thông tin và trang quản trị. Express + MongoDB (Mongoose). Frontend nằm ở repo `vaio_landing_page`.

Hợp đồng API đầy đủ: [`docs/API.md`](docs/API.md).

## Cài đặt

Cần Node 24 (`nvm use`) và MongoDB (standalone là đủ).

```bash
npm install
cp .env.example .env        # rồi điền JWT_SECRET, SBD_SECRET, MONGO_URI…
npm run admin:create -- --email admin@example.com --password 'mat-khau-manh' --name 'Quản trị'
npm run dev                 # http://localhost:8000
```

Chưa có MongoDB? `docker compose up -d mongo` rồi đặt `MONGO_URI=mongodb://127.0.0.1:27018/vaio_dev`.

Kiểm tra nhanh: `curl http://localhost:8000/health`.

## Biến môi trường

Mô tả chi tiết trong [`.env.example`](.env.example).

| Biến | Mặc định | Ghi chú |
| --- | --- | --- |
| `PORT` | `8000` | |
| `MONGO_URI` | `mongodb://127.0.0.1:27017/vaio_dev` | |
| `JWT_SECRET` | (dev: giá trị không an toàn) | **Bắt buộc ở production** |
| `JWT_EXPIRES_IN` | `12h` | |
| `SBD_SECRET` | (dev: giá trị không an toàn) | **Bắt buộc ở production. Không đổi sau khi đã cấp SBD vòng 2** |
| `CLIENT_ORIGIN` | `http://localhost:3000` | Origin frontend (CORS), nhiều giá trị cách nhau dấu phẩy |
| `UPLOAD_DIR` | `./uploads` | Nơi lưu chứng chỉ và sổ tay khi `STORAGE_DRIVER=local` (cần sao lưu cùng DB); với Cloudinary chỉ chứa file tạm lúc nhận upload |
| `STORAGE_DRIVER` | `local` | `local` (đĩa của server) hoặc `cloudinary` |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | | Bắt buộc khi `STORAGE_DRIVER=cloudinary` |
| `CLOUDINARY_FOLDER` | `vaio` | Thư mục gốc trên Cloudinary; đặt khác nhau cho dev / production |
| `CAPTCHA_ENABLED` | `false` | Bật captcha Cloudflare Turnstile cho tra cứu |
| `CAPTCHA_SITE_KEY`, `CAPTCHA_SECRET_KEY` | | Bắt buộc khi `CAPTCHA_ENABLED=true`. Lấy ở Cloudflare → Turnstile, nhớ thêm tên miền của trang |
| `TRUST_PROXY` | `false` | Đặt `1` khi chạy sau nginx để rate limit lấy đúng IP |
| `RATE_LIMIT_*` | xem `.env.example` | POST công khai 30/phút/IP, GET công khai 120/phút/IP, đăng nhập 10/15 phút/IP |

Ở `NODE_ENV=production`, server không khởi động nếu thiếu `JWT_SECRET` hoặc `SBD_SECRET`. Ở dev, thiếu thì dùng giá trị mặc định không an toàn và in cảnh báo.

## Lệnh

| Lệnh | Việc |
| --- | --- |
| `npm run dev` | Chạy server, tự khởi động lại khi sửa code |
| `npm start` | Chạy server |
| `npm test` | Test (`node:test` + supertest + MongoDB trong bộ nhớ; không đụng DB thật) |
| `npm run lint` | ESLint (airbnb-base) + Prettier |
| `npm run admin:create -- --email x --password y --name z` | Tạo admin. Thêm `--reset` để đặt lại mật khẩu cho admin đã có |
| `npm run samples` | Sinh dữ liệu mẫu vào `samples/`: danh sách vòng 1 (200 thí sinh), danh sách vòng 2 (40 SBD), vài chứng chỉ PDF |

Lần chạy `npm test` đầu tiên sẽ tải bản MongoDB dùng cho test (cần mạng).

## Luồng nghiệp vụ

1. Admin đăng nhập, upload **danh sách thí sinh vòng 1** (Excel, upsert theo SBD).
2. Admin đặt **mã SBD vòng 2** (1–6 ký tự) rồi upload **danh sách vào vòng 2** (Excel, cột `SBD`): hệ thống cấp luôn **SBD vòng 2** = mã + 6 chữ số (hoán vị Feistel của số thứ tự cấp, nên không lộ thứ tự và không đoán được SBD khác). Admin upload **chứng chỉ** (`<SBD>.pdf`) và **sổ tay** (PDF).
3. Admin bật các công tắc trong phần cài đặt: mở tra cứu, công bố kết quả vòng 1, mở tải chứng chỉ.
4. Thí sinh tra cứu bằng SBD vòng 1; thí sinh đạt thấy luôn SBD vòng 2.
5. Thông tin sai thì thí sinh gửi **yêu cầu chỉnh sửa** từ trang tra cứu; admin duyệt (thông tin mới được ghi vào hồ sơ) hoặc từ chối kèm lý do.
6. Mã SBD đổi được khi chưa công bố kết quả (mọi SBD vòng 2 được cấp lại); đang công bố thì bị khóa.

API công khai chỉ cần SBD vòng 1 nên không bao giờ trả số điện thoại / email đầy đủ (chỉ bản che).

## Triển khai

Triển khai lên Render (nhanh nhất, kèm MongoDB Atlas + Cloudinary): xem [docs/DEPLOY_RENDER.md](docs/DEPLOY_RENDER.md).

Triển khai lên VPS (chỉ cần Docker, không cần cài Node): xem [docs/DEPLOY_VPS.md](docs/DEPLOY_VPS.md), dùng `docker-compose.prod.yml` (Caddy HTTPS + api + MongoDB) và `deploy/backup.sh`.

```bash
docker build -t vaio-api .
docker run -d -p 8000:8000 \
  -e MONGO_URI=... -e JWT_SECRET=... -e SBD_SECRET=... \
  -e CLIENT_ORIGIN=https://ten-mien-frontend -e TRUST_PROXY=1 \
  -v vaio-uploads:/app/uploads vaio-api
```

Với `STORAGE_DRIVER=local`, file upload lưu trên đĩa nên chỉ chạy **một instance** (hoặc dùng chung volume); với Cloudinary thì không cần volume. Nếu đặt sau nginx, nâng `client_max_body_size` (sổ tay tối đa 50 MB; một lần tải chứng chỉ có thể tới 200 file) và `proxy_read_timeout` (một lô 200 chứng chỉ đẩy lên Cloudinary có thể mất hơn một phút).

## Lưu file trên Cloudinary

Đặt `STORAGE_DRIVER=cloudinary` cùng ba khóa `CLOUDINARY_*`, rồi chạy `npm run storage:check` (tải lên một PDF nhỏ, tải về, xóa) trước khi dùng thật.

- File được tải lên dạng `raw`, kiểu `authenticated`: không có URL công khai. Khi tải, server lấy file bằng URL có chữ ký rồi chuyển tiếp, nên công tắc "cho tải chứng chỉ" và tên file gốc vẫn do server quyết định. Đường dẫn API và frontend không đổi.
- Mỗi file ghi nơi nó đang nằm, nên đổi `STORAGE_DRIVER` giữa chừng không làm mất file cũ (file cũ trên đĩa vẫn cần `UPLOAD_DIR`; file cũ trên Cloudinary vẫn cần ba khóa).
- Giới hạn của gói Cloudinary áp dụng thêm: gói miễn phí giới hạn dung lượng mỗi file raw (thường 10 MB, nhỏ hơn mức 50 MB của sổ tay), và một số tài khoản mặc định chặn phân phối file PDF (bật ở Settings → Security). `npm run storage:check` sẽ báo lỗi nếu tài khoản chặn tải PDF.
- Một file chứng chỉ đẩy lên Cloudinary lỗi không làm hỏng cả lô: file đó nằm trong `unmatched` kèm lý do để tải lại.
