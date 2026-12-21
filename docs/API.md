# VAIO API

Hợp đồng giữa `vaio-api` (Express + MongoDB) và `vaio_landing_page` (React). Đổi response ở đây trước, rồi mới đổi code hai bên.

## Quy ước chung

- Base path: `/api/v1`. JSON, key camelCase.
- Thành công: HTTP 200, `{ "status": 1, "result": ... }`.
- Lỗi: HTTP 4xx/5xx, `{ "status": 0, "code": <http status>, "errorCode": "<MÃ_LỖI>", "message": "<tiếng Việt>" }`.
- Admin gửi `Authorization: Bearer <accessToken>` (JWT). Thiếu hoặc sai: 401.
- Danh sách phân trang: query `page` (từ 1), `limit` (mặc định 10, tối đa 100); `result = { items, total, page, limit }`.
- Ngày sinh (`dob`) là chuỗi `YYYY-MM-DD`. Thời điểm là ISO 8601.
- SBD (vòng 1 và vòng 2) được chuẩn hóa: bỏ khoảng trắng, chữ in hoa. So khớp sau khi chuẩn hóa.
- API công khai có rate limit theo IP (429 khi vượt).

## Nghiệp vụ

1. Admin upload danh sách thí sinh vòng 1 (Excel).
2. Admin upload danh sách thí sinh được vào vòng 2 (Excel, cột SBD vòng 1), rồi bật "công bố kết quả vòng 1".
3. Thí sinh tra cứu bằng SBD vòng 1: thấy thông tin, kết quả vòng 1, tải chứng chỉ (PDF do admin upload).
4. Thí sinh đạt vào vòng 2 đăng ký: nhập SBD vòng 1, hệ thống gọi ra thông tin, thí sinh sửa nếu sai, gửi. Đăng ký ở trạng thái `pending`.
5. Admin duyệt đăng ký. Khi duyệt mới cấp SBD vòng 2. Admin có thể từ chối kèm lý do; thí sinh bị từ chối được gửi lại.
6. Thí sinh xem trạng thái đăng ký và SBD vòng 2 ở trang đăng ký hoặc trang tra cứu.

### SBD vòng 2

`<sbdPrefix>` + 6 chữ số. `sbdPrefix` do admin nhập (`^[A-Z0-9]{1,6}$`). `seq` tăng dần từ 1 theo thứ tự duyệt; 6 chữ số = hoán vị Feistel của `seq` trên miền 000001–999999 (8 vòng, HMAC-SHA256, hai nửa 3 chữ số, cycle-walking để bỏ số 0), khóa = `HMAC-SHA256(SBD_SECRET, "sbd-v2:" + sbdPrefix)`. `SBD_SECRET` là biến môi trường. Sau khi cấp SBD đầu tiên, `sbdPrefix` bị khóa (đổi → 409).

### Dữ liệu cá nhân

Tra cứu và đăng ký chỉ cần SBD vòng 1, nên API công khai không bao giờ trả số điện thoại và email đầy đủ: chỉ trả bản che (`phoneMasked` = `09•••••567`, `emailMasked` = `ng•••@gmail.com`). Khi đăng ký, thí sinh để trống `phone` / `email` nghĩa là giữ giá trị gốc.

## Kiểu dữ liệu

```
Candidate {
  id, region, sbd, fullName, dob, grade, school, province,
  parentName, phone, email,
  round2Qualified: boolean,
  certificate: { fileName, size, uploadedAt } | null,
  registration: { id, status, sbd2 } | null,      // chỉ trong danh sách admin
  createdAt, updatedAt
}

Registration {
  id, candidateId, sbd,                  // sbd = SBD vòng 1
  fullName, dob, grade, school, province, parentName, phone, email,   // thông tin thí sinh gửi
  original: { fullName, dob, grade, school, province, parentName, phone, email },  // thông tin gốc, để admin so sánh
  changedFields: string[],               // tên các trường khác bản gốc
  status: 'pending' | 'approved' | 'rejected',
  rejectReason: string | null,
  seq: number | null, sbd2: string | null,
  approvedAt, approvedBy, createdAt, updatedAt
}

Settings {
  sbdPrefix: string,                // '' khi chưa đặt
  sbdPrefixLocked: boolean,         // true khi đã cấp ít nhất một SBD vòng 2
  lookupOpen: boolean,
  round1ResultPublished: boolean,
  registrationOpen: boolean,
  certificateDownloadOpen: boolean,
  handbook: { fileName, size, uploadedAt } | null
}
```

## Auth admin

| Method | Path | Body | Result |
| --- | --- | --- | --- |
| POST | `/auths/login` | `{ email, password }` | `{ accessToken }` |
| GET | `/auths/verify` | | `{ valid: true }` |
| GET | `/me` | | `{ id, email, name }` |

## Công khai

| Method | Path | Body | Result |
| --- | --- | --- | --- |
| GET | `/public/config` | | `{ lookupOpen, round1ResultPublished, registrationOpen, certificateDownloadOpen, handbook: { fileName, size, uploadedAt } \| null }` |
| POST | `/public/lookup` | `{ sbd }` | xem dưới |
| GET | `/public/certificates/:sbd` | | file PDF (`Content-Disposition: attachment`) |
| GET | `/public/handbook` | | file PDF |
| POST | `/public/registrations/check` | `{ sbd }` | xem dưới |
| POST | `/public/registrations` | xem dưới | `{ status: 'pending' }` |

`POST /public/lookup` result:

```
{
  sbd, fullName, dob, grade, school, province, region,
  round2Qualified: boolean | null,        // null khi round1ResultPublished = false
  certificateAvailable: boolean,          // có file và certificateDownloadOpen = true
  registration: { status, sbd2, rejectReason } | null
}
```

Lỗi: `LOOKUP_CLOSED` (403), `CANDIDATE_NOT_FOUND` (404).

`POST /public/registrations/check` result:

```
{
  eligible: boolean,                      // được gửi / gửi lại đăng ký lúc này
  reason: null | 'REGISTRATION_CLOSED' | 'NOT_QUALIFIED' | 'ALREADY_PENDING' | 'ALREADY_APPROVED',
  candidate: { sbd, fullName, dob, grade, school, province, parentName, phoneMasked, emailMasked },
  registration: { status, sbd2, rejectReason, fullName, dob, grade, school, province, parentName, phoneMasked, emailMasked, updatedAt } | null
}
```

`eligible = true` khi đăng ký đang mở, thí sinh đạt vòng 1 và chưa có đăng ký hoặc đăng ký đang `rejected`. Không tìm thấy SBD: `CANDIDATE_NOT_FOUND` (404). Khi kết quả vòng 1 chưa công bố thì `reason = 'REGISTRATION_CLOSED'`.

`POST /public/registrations` body:

```
{ sbd, fullName, dob, grade, school, province, parentName, phone?, email? }
```

`phone` / `email` trống → giữ giá trị gốc của thí sinh. Lỗi: `VALIDATION_ERROR` (400, kèm `errors: [{ field, message }]`), `CANDIDATE_NOT_FOUND` (404), `REGISTRATION_CLOSED` (403), `NOT_QUALIFIED` (403), `ALREADY_PENDING` (409), `ALREADY_APPROVED` (409).

`GET /public/certificates/:sbd`: 404 `CERTIFICATE_NOT_FOUND` khi chưa có file, 403 `CERTIFICATE_CLOSED` khi tắt tải.

## Admin (cần JWT)

| Method | Path | Ghi chú |
| --- | --- | --- |
| GET | `/admin/stats` | `{ candidates, round2Qualified, certificates, registrations: { pending, approved, rejected } }` |
| GET | `/admin/debug/client-ip` | Chẩn đoán proxy: `{ ip, forwardedFor, trustProxy }`. `ip` là IP mà giới hạn tần suất và captcha dùng; phải trùng IP thật của người gọi, nếu không thì chỉnh `TRUST_PROXY` |
| GET | `/admin/settings` | `Settings` |
| PUT | `/admin/settings` | body: bất kỳ trường nào trong `sbdPrefix, lookupOpen, round1ResultPublished, registrationOpen, certificateDownloadOpen` → `Settings`. Lỗi `SBD_PREFIX_LOCKED` (409) |
| POST | `/admin/candidates/import?dryRun=true\|false` | multipart, field `file` (.xlsx). Xem dưới |
| GET | `/admin/candidates` | query `search` (SBD, họ tên, trường, SĐT), `region`, `round2Qualified` (`true\|false`), `hasCertificate` (`true\|false`), `page`, `limit` → trang `Candidate` |
| GET | `/admin/candidates/export` | file .xlsx (cùng bộ lọc với danh sách) |
| PATCH | `/admin/candidates/:id` | sửa các trường thông tin và `round2Qualified` → `Candidate` |
| DELETE | `/admin/candidates/:id` | 409 `CANDIDATE_HAS_REGISTRATION` nếu đã có đăng ký |
| POST | `/admin/round2/import?dryRun=true\|false&replace=true\|false` | multipart, field `file` (.xlsx). Xem dưới |
| GET | `/admin/registrations` | query `status`, `search` (SBD vòng 1, SBD vòng 2, họ tên), `page`, `limit` → trang `Registration` |
| GET | `/admin/registrations/export` | file .xlsx (cùng bộ lọc) |
| POST | `/admin/registrations/approve` | body `{ ids: string[] }` → `{ approved: [{ id, sbd, sbd2 }], skipped: [{ id, reason }] }`. Lỗi `SBD_PREFIX_REQUIRED` (400) khi chưa đặt mã |
| POST | `/admin/registrations/:id/reject` | body `{ reason }` → `Registration`. Chỉ từ chối được đăng ký `pending` (409 `INVALID_STATUS`) |
| POST | `/admin/certificates` | multipart, field `files` (nhiều PDF, tên file = `<SBD vòng 1>.pdf`) → `{ matched: [{ fileName, sbd, fullName, replaced }], unmatched: [{ fileName, reason }] }` |
| GET | `/admin/certificates/:candidateId` | file PDF |
| DELETE | `/admin/certificates/:candidateId` | |
| POST | `/admin/handbook` | multipart, field `file` (PDF) → `Settings` |
| DELETE | `/admin/handbook` | → `Settings` |

### Import danh sách vòng 1

Sheet đầu tiên, dòng 1 là tiêu đề, đúng các cột (so khớp không phân biệt hoa thường, bỏ khoảng trắng thừa):

`Khu vực | SBD | Họ tên | Ngày sinh | Khối | Trường | Tỉnh/TP (ĐK) | Phụ huynh | Số điện thoại | Email`

- Bắt buộc: SBD, Họ tên. Ngày sinh nhận ô kiểu ngày của Excel hoặc chữ `dd/mm/yyyy`.
- Upsert theo SBD: SBD đã có thì cập nhật thông tin (không đụng `round2Qualified`, chứng chỉ, đăng ký).
- SBD trùng trong cùng file là lỗi dòng.
- `dryRun=true`: chỉ kiểm tra, không ghi. `dryRun=false`: nếu có bất kỳ dòng lỗi nào thì không ghi gì (400 `IMPORT_HAS_ERRORS`, vẫn kèm `result`).

Result: `{ dryRun, total, toInsert, toUpdate, errors: [{ row, sbd, message }] }`.

### Import danh sách vào vòng 2

Sheet đầu tiên, cần cột `SBD` (SBD vòng 1); các cột khác bỏ qua.

- `replace=false` (mặc định): đặt `round2Qualified = true` cho các SBD trong file.
- `replace=true`: thêm việc đặt `false` cho mọi thí sinh không có trong file, trừ thí sinh đã có đăng ký `pending` / `approved` (liệt kê trong `keptBecauseRegistered`).
- SBD không tồn tại là lỗi dòng; có lỗi thì `dryRun=false` không ghi gì.

Result: `{ dryRun, total, matched, alreadyQualified, toUnqualify, keptBecauseRegistered: [sbd], errors: [{ row, sbd, message }] }`.

## Bổ sung khi triển khai backend

Phần trên giữ nguyên. Dưới đây là các điểm phần trên chưa nói rõ, ghi lại đúng theo cách backend đã làm.

### Mã lỗi dùng chung

| errorCode | HTTP | Khi nào |
| --- | --- | --- |
| `VALIDATION_ERROR` | 400 | Body sai (mọi endpoint), luôn kèm `errors: [{ field, message }]`; `message` = thông báo của lỗi đầu tiên. JSON hỏng cũng trả mã này |
| `INVALID_ID` | 400 | `:id` / `:candidateId` không phải ObjectId |
| `FILE_REQUIRED` | 400 | Thiếu file trong request multipart |
| `INVALID_FILE` | 400 | File không đọc được / không phải .xlsx / thiếu cột tiêu đề / sổ tay không phải PDF |
| `UPLOAD_ERROR` | 400 | File quá dung lượng, quá số lượng, sai tên field |
| `STORAGE_ERROR` | 502 | Kho lưu trữ file (Cloudinary) không nhận hoặc không trả được file. Riêng khi tải nhiều chứng chỉ, file lỗi nằm trong `unmatched` thay vì làm hỏng cả request |
| `CAPTCHA_REQUIRED` | 400 | Captcha đang bật mà request thiếu `captchaToken` |
| `CAPTCHA_INVALID` | 400 | Token sai, hết hạn hoặc đã dùng (mỗi token dùng một lần) |
| `CAPTCHA_UNAVAILABLE` | 503 | Server không gọi được Cloudflare để xác minh; request bị từ chối chứ không cho qua |
| `UNAUTHORIZED` | 401 | Thiếu / sai / hết hạn token |
| `INVALID_CREDENTIALS` | 401 | Sai email hoặc mật khẩu khi đăng nhập |
| `NOT_FOUND` | 404 | Đường dẫn không tồn tại; không tìm thấy thí sinh theo `:id` (admin) |
| `REGISTRATION_NOT_FOUND` | 404 | `POST /admin/registrations/:id/reject` với id không tồn tại |
| `HANDBOOK_NOT_FOUND` | 404 | `GET /public/handbook` khi chưa có sổ tay |
| `SBD_EXISTS` | 409 | `PATCH /admin/candidates/:id` đổi `sbd` sang SBD đã có |
| `TOO_MANY_REQUESTS` | 429 | Vượt rate limit |
| `INTERNAL_ERROR` | 500 | Lỗi không lường trước |

### Giới hạn

- Rate limit theo IP (cấu hình được bằng biến môi trường): POST công khai 30 lần/phút, GET công khai 120 lần/phút, đăng nhập 10 lần/15 phút.
- File: chứng chỉ ≤ 10 MB mỗi file, tối đa 200 file mỗi request; sổ tay ≤ 50 MB; Excel ≤ 10 MB. PDF được kiểm tra bằng nội dung (`%PDF`), không chỉ đuôi file.
- `POST /admin/registrations/approve`: tối đa 1000 id mỗi request.
- Phân trang: `limit` > 100 được hạ về 100 (không báo lỗi).

### Tải file

- Mọi endpoint trả file đều có `Content-Disposition: attachment` với tên gốc lúc upload (tên tiếng Việt dùng `filename*=UTF-8''…`). CORS có `Access-Control-Expose-Headers: Content-Disposition` để frontend đọc được tên file.
- `GET /public/certificates/:sbd` và `GET /public/handbook` không cần token: dùng thẳng làm `href`.
- `GET /admin/certificates/:candidateId` và hai endpoint `export` cần header `Authorization`, nên frontend phải tải bằng fetch/axios (`responseType: 'blob'`), không dùng `href` được.
- `GET /public/certificates/:sbd`: kiểm tra công tắc trước (403 `CERTIFICATE_CLOSED`); SBD không tồn tại cũng trả 404 `CERTIFICATE_NOT_FOUND`.
- File xuất: thí sinh = 10 cột của file import + `Vào vòng 2`, `Chứng chỉ`, `Trạng thái đăng ký`, `SBD vòng 2` (import lại được); đăng ký = `SBD vòng 1`, `SBD vòng 2`, `Trạng thái`, `Khu vực`, thông tin thí sinh gửi, `Thông tin đã sửa`, `Lý do từ chối`, thời điểm đăng ký / duyệt, người duyệt.

### Đăng ký

- Thứ tự ưu tiên của `reason` (dùng chung cho `check` và lỗi của `POST /public/registrations`): kết quả vòng 1 chưa công bố → `REGISTRATION_CLOSED`; đã có đăng ký `pending` → `ALREADY_PENDING`; `approved` → `ALREADY_APPROVED`; đăng ký đang đóng → `REGISTRATION_CLOSED`; không đạt → `NOT_QUALIFIED`. Nghĩa là khi đã đóng đăng ký, thí sinh đã gửi vẫn nhận `ALREADY_PENDING` / `ALREADY_APPROVED` kèm `registration` để xem trạng thái và SBD vòng 2.
- `phone` / `email`: trống, `null`, không gửi, hoặc gửi lại đúng chuỗi đã che (có ký tự `•`) đều nghĩa là giữ giá trị gốc. `phone` hợp lệ: bắt đầu bằng `0` hoặc `84` / `+84`, theo sau 9–10 chữ số (khoảng trắng, dấu chấm, gạch nối được bỏ).
- Bắt buộc: `sbd`, `fullName`, `dob`, `grade`, `school`, `province`, `parentName`. `grade` nhận chuỗi hoặc số, luôn trả về chuỗi.
- `phoneMasked` / `emailMasked` là `''` khi thí sinh không có số điện thoại / email.
- Gửi lại sau khi bị từ chối cập nhật chính bản ghi cũ (cùng `id`), về `pending`, `rejectReason = null`.

### Admin

- `Registration.approvedBy` là email của admin đã duyệt (chuỗi) hoặc `null`.
- `approve`: `skipped[].reason` là `'NOT_FOUND'` hoặc `'INVALID_STATUS'` (không còn `pending`). Các id được duyệt lần lượt theo thứ tự trong `ids`, `seq` tăng theo thứ tự đó. Id lặp lại trong `ids` chỉ xử lý một lần.
- `PATCH /admin/candidates/:id` nhận: `sbd, region, fullName, dob, grade, school, province, parentName, phone, email, round2Qualified` (ít nhất một trường). Đổi `sbd` khi thí sinh đã có đăng ký → 409 `CANDIDATE_HAS_REGISTRATION`.
- `DELETE /admin/candidates/:id` → `{ id }` (xóa luôn file chứng chỉ). `DELETE /admin/certificates/:candidateId` → `Candidate` (404 `CERTIFICATE_NOT_FOUND` nếu chưa có file).
- `Candidate.registration` cũng có trong kết quả của `PATCH /admin/candidates/:id` và `DELETE /admin/certificates/:candidateId`.
- Upload chứng chỉ: tên file được chuẩn hóa như SBD (`t001.pdf`, ` T001 .PDF` đều khớp `T001`). `unmatched[].reason` là câu tiếng Việt để hiển thị. Hai file cùng SBD trong một request: file sau vào `unmatched`.
- `PUT /admin/settings`: `sbdPrefix` được trim và viết hoa trước khi kiểm tra; gửi lại đúng mã hiện tại sau khi đã khóa thì không lỗi. Các công tắc phải là boolean thật (`true` / `false`).

### Import Excel

- `dryRun` mặc định `false`.
- Thứ tự cột không quan trọng, cột thừa bị bỏ qua, dòng trống bị bỏ qua (`total` = số dòng có dữ liệu). Thiếu cột tiêu đề → 400 `INVALID_FILE`, `message` liệt kê cột thiếu.
- Vòng 1: ngày sinh còn nhận `dd-mm-yyyy`, `dd.mm.yyyy`, `yyyy-mm-dd`; ngày không có thật (31/02) là lỗi dòng. Số điện thoại là ô kiểu số có 9 chữ số (Excel đã bỏ số 0 đầu) được thêm lại số `0`. Email được đổi về chữ thường.
- Vòng 2: SBD lặp lại trong file không phải lỗi (tính một lần trong `matched`); dòng có dữ liệu nhưng thiếu SBD là lỗi dòng. `keptBecauseRegistered` chỉ liệt kê thí sinh đang đạt, không có trong file và có đăng ký `pending` / `approved`.

### Khác

- `GET /health` (ngoài `/api/v1`) → `{ status: 1, result: { ok: true } }`.

## Captcha (Cloudflare Turnstile)

Bật bằng `CAPTCHA_ENABLED=true` + `CAPTCHA_SITE_KEY` + `CAPTCHA_SECRET_KEY` ở backend. Frontend không cần biến môi trường riêng: nó đọc `GET /public/config`.

- `GET /public/config` có thêm `captcha: { enabled: boolean, siteKey: string | null }`.
- Khi bật, hai API trả thông tin thí sinh theo SBD bắt buộc có `captchaToken` (token Turnstile) trong body: `POST /public/lookup` và `POST /public/registrations/check`. Body thành `{ sbd, captchaToken }`.
- `POST /public/registrations` (gửi đăng ký) không cần captcha: nó không trả thông tin thí sinh và vẫn có giới hạn tần suất.
- Khi tắt, `captchaToken` bị bỏ qua.
