# Deploy backend lên VPS

VPS **không cần cài Node/npm**: chỉ cần Docker. Node 24 và các package được cài bên trong image lúc build (`Dockerfile`). Bộ chạy production là `docker-compose.prod.yml`, gồm 3 container:

| Container | Vai trò |
| --- | --- |
| `caddy` | Mở cổng 80/443, tự xin và gia hạn HTTPS (Let's Encrypt), chuyển request vào `api` |
| `api` | `vaio-api` (cổng 8000, chỉ trong mạng Docker) |
| `mongo` | MongoDB có mật khẩu, không mở cổng ra ngoài, dữ liệu nằm trên volume |

Frontend trên Vercel chạy HTTPS nên API bắt buộc cũng phải HTTPS (trình duyệt chặn gọi `http://` từ trang `https://`). Vì vậy cần một tên miền cho API.

## Chuẩn bị

- VPS Ubuntu 22.04 / 24.04 (hoặc Debian 12), tối thiểu 1 GB RAM, nên 2 GB.
- Một tên miền con cho API, ví dụ `api.<tên-miền>`: tạo bản ghi **A** trỏ về IP của VPS. Kiểm tra bằng `ping api.<tên-miền>` thấy đúng IP.
- Mở cổng 22, 80, 443 ở tường lửa của nhà cung cấp VPS (security group), nếu có.

## 1. Cài Docker trên VPS

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
# Đăng xuất SSH rồi vào lại để nhóm docker có hiệu lực
docker compose version
```

Tường lửa trên máy:

```bash
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443
sudo ufw enable
```

## 2. Đưa code lên VPS

Trên VPS:

```bash
sudo mkdir -p /opt/vaio-api && sudo chown $USER /opt/vaio-api
```

Trên máy của bạn, trong thư mục `vaio-api` (không cần commit trước):

```bash
rsync -av --delete \
  --exclude node_modules --exclude .env --exclude uploads \
  --exclude samples --exclude .git \
  ./ <user>@<ip-vps>:/opt/vaio-api/
```

Cách khác: commit + push lên `rice-ins/riva_vaio_api` rồi `git clone` trên VPS (cần thêm deploy key cho VPS).

## 3. Tạo file `.env` trên VPS

```bash
cd /opt/vaio-api
cp .env.example .env
nano .env
chmod 600 .env
```

Điền các giá trị sau (các dòng `NODE_ENV`, `PORT`, `MONGO_URI`, `TRUST_PROXY`, `UPLOAD_DIR` để nguyên, compose tự ghi đè cho container):

| Biến | Giá trị |
| --- | --- |
| `API_DOMAIN` | `api.<tên-miền>` (không có `https://`) |
| `MONGO_ROOT_PASSWORD` | `openssl rand -hex 24`. Chỉ có tác dụng ở lần chạy đầu tiên |
| `JWT_SECRET` | `openssl rand -hex 32` |
| `SBD_SECRET` | `openssl rand -hex 32`. **Không bao giờ đổi** sau khi cấp SBD vòng 2 đầu tiên; lưu thêm một bản ở nơi an toàn |
| `CLIENT_ORIGIN` | Địa chỉ frontend, ví dụ `https://<tên>.vercel.app` (có `https://`, không có `/` cuối). Nhiều địa chỉ thì phân tách bằng dấu phẩy |
| `STORAGE_DRIVER`, `CLOUDINARY_*` | Nếu lưu file trên Cloudinary (xem README) |
| `CAPTCHA_*` | Nếu bật captcha Turnstile |

## 4. Chạy

```bash
cd /opt/vaio-api
docker compose -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs -f caddy api   # Ctrl+C để thoát
```

Lần đầu build mất vài phút. Khi `caddy` báo đã có chứng chỉ:

```bash
curl https://api.<tên-miền>/health
```

Nếu dùng Cloudinary, kiểm tra tài khoản:

```bash
docker compose -f docker-compose.prod.yml exec api node scripts/checkStorage.js
```

## 5. Tạo tài khoản admin

```bash
docker compose -f docker-compose.prod.yml exec api \
  node scripts/createAdmin.js --email <email> --password '<mật khẩu>' --name '<tên>'
```

## 6. Nối frontend trên Vercel

1. Vercel → Project → Settings → Environment Variables: `REACT_APP_API_URL` = `https://api.<tên-miền>` (không có `/api/v1`, không có `/` cuối).
2. Deploy lại (biến này được đóng vào lúc build).
3. Nếu bật captcha: thêm tên miền Vercel vào widget Turnstile trên Cloudflare.

## 7. Sao lưu hằng ngày

```bash
sudo mkdir -p /var/backups/vaio && sudo chown $USER /var/backups/vaio
sh /opt/vaio-api/deploy/backup.sh          # chạy thử
crontab -e
# thêm dòng:
0 2 * * * sh /opt/vaio-api/deploy/backup.sh >> /var/backups/vaio/backup.log 2>&1
```

Script ghi `mongo-<thời điểm>.archive.gz` và `uploads-<thời điểm>.tar.gz`, giữ 14 ngày (`KEEP_DAYS`). Nên chép định kỳ các file này ra ngoài VPS.

Khôi phục:

```bash
cd /opt/vaio-api
docker compose -f docker-compose.prod.yml exec -T mongo sh -c \
  'mongorestore --archive --gzip --drop -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin' \
  < /var/backups/vaio/mongo-<thời điểm>.archive.gz
docker compose -f docker-compose.prod.yml exec -T api tar xzf - -C /app/uploads \
  < /var/backups/vaio/uploads-<thời điểm>.tar.gz
```

## Cập nhật code

Chạy lại lệnh `rsync` ở bước 2, rồi trên VPS:

```bash
cd /opt/vaio-api
docker compose -f docker-compose.prod.yml up -d --build
```

Dữ liệu MongoDB, file upload và chứng chỉ HTTPS nằm trên volume nên không mất khi build lại. **Không chạy `down -v`**: lệnh đó xóa luôn volume, tức là xóa database.

## Khi gặp lỗi

- **Không có HTTPS / Caddy báo lỗi chứng chỉ**: bản ghi A chưa trỏ đúng IP hoặc chưa lan truyền, hoặc cổng 80/443 bị chặn (ufw hoặc tường lửa nhà cung cấp). Xem `docker compose -f docker-compose.prod.yml logs caddy`.
- **`mongo` khởi động lại liên tục, log nhắc tới AVX**: CPU của VPS không hỗ trợ MongoDB 5 trở lên. Thêm `MONGO_IMAGE=mongo:4.4` vào `.env` rồi chạy lại. Chỉ làm được trước khi có dữ liệu (không hạ phiên bản trên dữ liệu đã tạo bởi bản mới hơn).
- **`api` dừng ngay sau khi chạy**: xem `logs api`; thường là thiếu `JWT_SECRET` / `SBD_SECRET` hoặc cấu hình Cloudinary / captcha chưa đủ.
- **Trình duyệt báo lỗi CORS**: `CLIENT_ORIGIN` phải khớp chính xác địa chỉ frontend (giao thức, tên miền, không có `/` cuối). Bản preview của Vercel có địa chỉ khác bản production.
