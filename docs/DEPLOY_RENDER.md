# Deploy backend lên Render

Render build thẳng từ `Dockerfile` trong repo `rice-ins/riva_vaio_api` (nhánh `main`), không cần cài Node ở đâu cả. Mỗi lần push lên `main`, Render tự deploy lại.

Render không có MongoDB nên database đặt ở **MongoDB Atlas**. Ổ đĩa của Render bị xóa mỗi lần deploy / khởi động lại (và ở gói Free còn bị xóa mỗi lần service ngủ), nên chứng chỉ và sổ tay phải lưu trên **Cloudinary**.

## 1. MongoDB Atlas

1. Tạo cluster miễn phí (M0), chọn vùng gần Render nhất: AWS Singapore (`ap-southeast-1`).
2. **Database Access** → thêm user, mật khẩu chỉ gồm chữ và số (ví dụ `openssl rand -hex 16`) để khỏi phải mã hóa trong URI.
3. **Network Access** → thêm `0.0.0.0/0`. Gói Free của Render không có IP cố định; gói trả phí có danh sách IP ra ngoài, khi đó có thể giới hạn chặt hơn.
4. **Connect → Drivers** → chép chuỗi `mongodb+srv://...`, thay mật khẩu và chèn tên database `vaio` ngay trước dấu `?`:

   ```
   mongodb+srv://<user>:<mật khẩu>@<cluster>.mongodb.net/vaio?retryWrites=true&w=majority
   ```

## 2. Cloudinary

Lấy Cloud name, API key, API secret ở trang Dashboard của Cloudinary, rồi kiểm tra ngay trên máy (trong thư mục `vaio-api`):

```bash
STORAGE_DRIVER=cloudinary CLOUDINARY_CLOUD_NAME=<...> CLOUDINARY_API_KEY=<...> \
  CLOUDINARY_API_SECRET=<...> CLOUDINARY_FOLDER=vaio npm run storage:check
```

Ba dòng `OK` là dùng được. Lưu ý gói miễn phí giới hạn dung lượng mỗi file (xem README, mục Cloudinary).

## 3. Tạo Web Service trên Render

Render Dashboard → **New → Web Service** → chọn repo `rice-ins/riva_vaio_api`:

| Mục | Giá trị |
| --- | --- |
| Branch | `main` |
| Language | Docker |
| Region | Singapore |
| Instance Type | **Starter** (khuyên dùng), hoặc Free để thử (xem "Gói Free" bên dưới) |
| Health Check Path | `/health` (trong Advanced) |

Environment Variables (không đặt `PORT`, Render tự cấp):

| Biến | Giá trị |
| --- | --- |
| `NODE_ENV` | `production` |
| `MONGO_URI` | Chuỗi Atlas ở bước 1 |
| `JWT_SECRET` | `openssl rand -hex 32` |
| `SBD_SECRET` | `openssl rand -hex 32`. **Lưu lại ở nơi an toàn, không bao giờ đổi** sau khi cấp SBD vòng 2 đầu tiên |
| `CLIENT_ORIGIN` | Địa chỉ frontend, ví dụ `https://<tên>.vercel.app` (không có `/` cuối; nhiều địa chỉ phân tách bằng dấu phẩy) |
| `TRUST_PROXY` | `1` (kiểm tra lại ở bước 6) |
| `STORAGE_DRIVER` | `cloudinary` |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Ở bước 2 |
| `CLOUDINARY_FOLDER` | `vaio` |
| `CAPTCHA_ENABLED` | `false`, hoặc `true` kèm `CAPTCHA_SITE_KEY` và `CAPTCHA_SECRET_KEY` |

Bấm **Create Web Service**. Log build xong sẽ có dòng `[vaio-api] đang chạy ở cổng ... (production)`. Kiểm tra:

```bash
curl https://<tên-service>.onrender.com/health
```

## 4. Tạo tài khoản admin

Gói Free không có Shell trên Render, nên chạy lệnh tạo admin từ máy của bạn, nối thẳng vào Atlas (trong thư mục `vaio-api`):

```bash
MONGO_URI='mongodb+srv://...' npm run admin:create -- \
  --email <email> --password '<mật khẩu>' --name '<tên>'
```

Các dòng cảnh báo về `JWT_SECRET` / `SBD_SECRET` lúc chạy lệnh này là bình thường: lệnh chỉ ghi tài khoản vào database.

## 5. Nối frontend trên Vercel

1. Vercel → Project → Settings → Environment Variables: `BACKEND_URL` = `https://<tên-service>.onrender.com` (không có `/api/v1`). Dùng `BACKEND_URL` thay cho `REACT_APP_API_URL` vì Vercel cảnh báo với biến có tiền tố `REACT_APP_`; frontend tự đổi sang khi build (xem `config-overrides.js` của repo frontend).
2. Deploy lại frontend (biến này được đóng vào lúc build).
3. Nếu bật captcha: thêm tên miền Vercel vào widget Turnstile trên Cloudflare.

## 6. Kiểm tra `TRUST_PROXY`

Giới hạn tần suất và captcha dựa vào IP của người dùng. Render đứng sau Cloudflare và bộ cân bằng tải của nó, và không công bố cố định số lớp proxy, nên phải đo sau khi deploy:

```bash
API=https://<tên-service>.onrender.com/api/v1
TOKEN=$(curl -s -X POST $API/auths/login -H 'Content-Type: application/json' \
  -d '{"email":"<email>","password":"<mật khẩu>"}' | sed -E 's/.*"accessToken":"([^"]+)".*/\1/')
curl -s $API/admin/debug/client-ip -H "Authorization: Bearer $TOKEN"
curl -s https://api.ipify.org   # IP thật của bạn
```

- `ip` trùng IP thật của bạn: đúng, không cần làm gì.
- `ip` khác: tìm IP thật của bạn trong `forwardedFor`, đếm số địa chỉ đứng **sau** nó, cộng 1, đặt làm `TRUST_PROXY`. Ví dụ `"113.161.1.2, 172.71.3.4"` với IP thật là `113.161.1.2` → `TRUST_PROXY=2`. Đổi biến trên Render (service tự deploy lại) rồi đo lại.
- Không đặt `TRUST_PROXY=true`: khi đó ai cũng giả được IP bằng header và lách được giới hạn tần suất.

## Gói Free

- Service ngủ sau 15 phút không có request; request đầu tiên sau đó phải chờ khoảng một phút. Không phù hợp cho ngày công bố kết quả.
- Render có thể khởi động lại service bất cứ lúc nào, và ổ đĩa bị xóa mỗi lần như vậy (vì thế bắt buộc dùng Cloudinary).
- Không có Shell, không gắn được ổ đĩa lưu trữ.

Gói Starter trở lên không ngủ. Nếu muốn lưu file trên đĩa thay cho Cloudinary, gắn **Persistent Disk** vào `/app/uploads` và đặt `STORAGE_DRIVER=local` (service có disk chỉ chạy được một instance).

## Cập nhật

Push lên nhánh `main` là Render tự build và deploy lại. Database ở Atlas và file ở Cloudinary không bị ảnh hưởng.
