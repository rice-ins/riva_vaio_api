# vaio-api

Backend kỳ thi VAIO. Node 24, CommonJS, Express 5, Mongoose 9 (MongoDB standalone, không dùng transaction). Hợp đồng với frontend (`../vaio_landing_page`) là `docs/API.md`: đổi response ở đó trước, rồi mới đổi code.

## Lệnh

- `npm run dev` / `npm start` — chạy server (cổng 8000)
- `npm test` — `node:test` + supertest + mongodb-memory-server. Chạy một file: `node --test tests/api.test.js`
- `npm run lint` (`lint:fix`) — airbnb-base + Prettier (single quote, trailing comma all, 80 cột)
- `npm run admin:create -- --email x --password y --name z [--reset]`
- `npm run samples` — dữ liệu mẫu vào `samples/`

## Cấu trúc `src/`

| Thư mục | Vai trò |
| --- | --- |
| `configs/` | Nơi DUY NHẤT đọc `process.env`. Thêm biến thì thêm cả vào `.env.example` |
| `constants/` | Hằng số: trạng thái, cột Excel, giới hạn file |
| `errors/` | `AppError` + bảng `ERRORS` (errorCode → http status, thông báo). Ném lỗi bằng `createError('MÃ_LỖI')` |
| `models/` | Mongoose: `Admin`, `Candidate`, `Registration`, `Setting` (singleton `_id: 'main'`), `Counter` |
| `services/` | Toàn bộ nghiệp vụ, gọi model trực tiếp. `serializers.js` chuyển document → kiểu trong API.md |
| `controllers/` | Mỏng: lấy tham số, gọi service, trả `{ status: 1, result }` qua `respond.js` |
| `routes/` | Khai báo route + middleware |
| `middlewares/` | `auth` (JWT), `validate` + `schemas` (Joi, thông báo tiếng Việt), `upload` (multer), `rateLimit`, `errorHandler` |
| `utils/` | Hàm thuần: `feistel`, `sbd`, `mask`, `date`, `excel`, `files`, `query` |

## Quy ước

- Lỗi: luôn `throw createError(code, message?, extra?)`; Express 5 tự chuyển lỗi async về `errorHandler`. Không tự `res.status(4xx)` trong controller. Thông báo lỗi bằng tiếng Việt.
- SBD luôn qua `normalizeSbd` (bỏ khoảng trắng, in hoa) trước khi lưu / so khớp.
- `dob` lưu dạng chuỗi `YYYY-MM-DD` (không dùng `Date`, tránh lệch múi giờ).
- `Candidate` giữ thông tin gốc đã import; thông tin thí sinh sửa khi đăng ký nằm ở `Registration`. `original` / `changedFields` được tính lúc trả về.
- API công khai (`services/public.js`) chỉ trả dữ liệu qua `serialize.publicInfo` — không bao giờ trả `phone` / `email` đầy đủ.
- File upload: multer ghi xuống `UPLOAD_DIR/{certificates,handbook}` với tên do `randomFileName()` sinh; không bao giờ ghép đường dẫn từ tên file người dùng gửi. Mọi thao tác lưu / kiểm tra / xóa / gửi file đi qua `utils/storage.js` (`store`, `exists`, `remove`, `send`), không gọi thẳng `fs` hay SDK Cloudinary trong service. `fileInfo.storage` (`local` \| `cloudinary`) ghi nơi file đang nằm; thay / xóa file phải gọi `storage.remove` cho file cũ. Test Cloudinary (`tests/storage.test.js`) dùng SDK giả, không gọi mạng.
- Captcha: `middlewares/captcha.js` (`requireCaptcha`) đặt TRƯỚC `validateBody` trên các route công khai trả thông tin thí sinh theo SBD; thêm API công khai kiểu đó thì gắn nó vào. Không gọi được Cloudflare thì từ chối (503), không cho qua. Test (`tests/captcha.test.js`) thay `fetch` bằng bản giả.

## Những chỗ dễ sai

- **Duyệt đăng ký** (`services/registrations.js` → `approveOne`): giữ chỗ nguyên tử `pending → approved` trước, rồi mới `$inc` bộ đếm, rồi ghi `seq` + `sbd2`. Đừng đảo thứ tự (lấy seq trước sẽ tạo lỗ khi hai request cùng duyệt một đăng ký). Unique index trên `seq` / `sbd2` là chốt chặn cuối.
- **Feistel** (`utils/feistel.js`) là bản chuyển của `certification/ma_chung_chi.py`; `tests/feistel.test.js` có vector đối chiếu với bản Python. Sửa thuật toán hoặc đổi `SBD_SECRET` sẽ làm sai mọi SBD vòng 2 đã cấp.
- **Mã SBD**: `Setting.sbdPrefixLocked` được bật nguyên tử ngay trước khi cấp SBD đầu tiên (`lockSbdPrefix`); đổi mã dùng điều kiện `sbdPrefixLocked ≠ true` trong chính lệnh ghi.
- Test tích hợp (`tests/api.test.js`) chạy tuần tự trên một DB dùng chung, test sau phụ thuộc trạng thái của test trước.
- Không tạo / sửa file `.env*` nào ngoài `.env.example`.
