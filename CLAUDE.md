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
| `models/` | Mongoose: `Admin`, `Candidate`, `EditRequest`, `Registration` (chỉ để chuyển dữ liệu cũ), `Setting` (singleton `_id: 'main'`), `Counter` |
| `services/` | Toàn bộ nghiệp vụ, gọi model trực tiếp. `serializers.js` chuyển document → kiểu trong API.md |
| `controllers/` | Mỏng: lấy tham số, gọi service, trả `{ status: 1, result }` qua `respond.js` |
| `routes/` | Khai báo route + middleware |
| `middlewares/` | `auth` (JWT), `validate` + `schemas` (Joi, thông báo tiếng Việt), `upload` (multer), `rateLimit`, `errorHandler` |
| `utils/` | Hàm thuần: `feistel`, `sbd`, `mask`, `date`, `excel`, `files`, `query` |

## Quy ước

- Lỗi: luôn `throw createError(code, message?, extra?)`; Express 5 tự chuyển lỗi async về `errorHandler`. Không tự `res.status(4xx)` trong controller. Thông báo lỗi bằng tiếng Việt.
- SBD luôn qua `normalizeSbd` (bỏ khoảng trắng, in hoa) trước khi lưu / so khớp.
- `dob` lưu dạng chuỗi `YYYY-MM-DD` (không dùng `Date`, tránh lệch múi giờ).
- `Candidate` giữ thông tin hiện hành; thông tin thí sinh xin sửa nằm ở `EditRequest.changes`, chỉ ghi vào `Candidate` khi admin duyệt. `requested` / `changedFields` được tính lúc trả về.
- `submit` trong `services/editRequests.js`: không trả `NO_CHANGES` dựa trên `phone` / `email`, nếu không người lạ dò được số đầy đủ.
- API công khai (`services/public.js`) chỉ trả dữ liệu qua `serialize.publicInfo` — không bao giờ trả `phone` / `email` đầy đủ.
- File upload: multer ghi xuống `UPLOAD_DIR/{certificates,handbook}` với tên do `randomFileName()` sinh; không bao giờ ghép đường dẫn từ tên file người dùng gửi. Mọi thao tác lưu / kiểm tra / xóa / gửi file đi qua `utils/storage.js` (`store`, `exists`, `remove`, `send`), không gọi thẳng `fs` hay SDK Cloudinary trong service. `fileInfo.storage` (`local` \| `cloudinary`) ghi nơi file đang nằm; thay / xóa file phải gọi `storage.remove` cho file cũ. Test Cloudinary (`tests/storage.test.js`) dùng SDK giả, không gọi mạng.
- Captcha: `middlewares/captcha.js` (`requireCaptcha`) đặt TRƯỚC `validateBody` trên các route công khai trả thông tin thí sinh theo SBD; thêm API công khai kiểu đó thì gắn nó vào. Không gọi được Cloudflare thì từ chối (503), không cho qua. Test (`tests/captcha.test.js`) thay `fetch` bằng bản giả.

## Những chỗ dễ sai

- **Cấp SBD vòng 2** (`services/round2.js` → `issueMissingSbd2`): giữ một dải `seq` bằng một `$inc` nguyên tử rồi ghi với điều kiện `sbd2: null`, nên gọi lại hay chạy song song đều an toàn. Mọi chỗ bật `round2Qualified` phải gọi `requirePrefix` trước và hàm này sau. Bỏ qua `seq` cho ra 6 chữ số bắt đầu bằng 0 (tránh `O` đứng cạnh `0`). Chỉ `reissueSbd2` được thu lại `seq` / `sbd2`, và chỉ khi chưa công bố kết quả. Unique index là chốt chặn cuối.
- **Chứng chỉ cần tạo lại** (`certificateStale`): hook `save` của `Candidate` tự bật khi đổi trường trong `CERTIFICATE_FIELDS`. Lệnh ghi thẳng (`updateOne`, `bulkWrite`) không qua hook nên phải tự đặt cờ, như import vòng 1 và lưu giấy.
- **Feistel** (`utils/feistel.js`) là bản chuyển của `certification/ma_chung_chi.py`; `tests/feistel.test.js` có vector đối chiếu với bản Python. Sửa thuật toán hoặc đổi `SBD_SECRET` sẽ làm sai mọi SBD vòng 2 đã cấp.
- **Mã SBD**: khóa khi đã cấp SBD và đang bật `round1ResultPublished` (điều kiện nằm trong chính lệnh ghi). Đổi mã lúc chưa công bố thì mọi SBD vòng 2 được cấp lại; `issueMissingSbd2` đọc lại mã sau khi ghi để không sót số mang mã cũ.
- Test tích hợp (`tests/api.test.js`) chạy tuần tự trên một DB dùng chung, test sau phụ thuộc trạng thái của test trước.
- Không tạo / sửa file `.env*` nào ngoài `.env.example`.
