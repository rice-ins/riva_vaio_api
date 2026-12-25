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
2. Admin đặt mã SBD vòng 2, upload danh sách thí sinh được vào vòng 2 (Excel, cột SBD vòng 1). Hệ thống cấp luôn SBD vòng 2 cho từng thí sinh. Sau đó bật "công bố kết quả vòng 1".
3. Thí sinh tra cứu bằng SBD vòng 1: thấy thông tin, kết quả vòng 1, SBD vòng 2 (nếu đạt), tải chứng chỉ (PDF do admin upload).
4. Thông tin sai thì thí sinh gửi yêu cầu chỉnh sửa ngay ở trang tra cứu (mọi thí sinh, không chỉ thí sinh vào vòng 2).
5. Admin duyệt thì thông tin mới được ghi vào hồ sơ; hoặc từ chối kèm lý do, thí sinh gửi lại được. SBD vòng 2 không phụ thuộc yêu cầu chỉnh sửa.

### SBD vòng 2

`<sbdPrefix>` + 6 chữ số. `sbdPrefix` do admin nhập (`^[A-Z0-9]{1,6}$`). `seq` tăng dần từ 1 theo thứ tự cấp; 6 chữ số = hoán vị Feistel của `seq` trên miền 000001–999999 (8 vòng, HMAC-SHA256, hai nửa 3 chữ số, cycle-walking để bỏ số 0), khóa = `HMAC-SHA256(SBD_SECRET, "sbd-v2:" + sbdPrefix)`. `SBD_SECRET` là biến môi trường. `seq` cho ra 6 chữ số bắt đầu bằng 0 bị bỏ qua, nên số 0 không bao giờ đứng ngay sau mã. Đổi `sbdPrefix` khi chưa công bố kết quả thì mọi SBD vòng 2 đã cấp được thay bằng số mới; đã cấp SBD và đang công bố (`round1ResultPublished`) thì bị khóa (đổi → 409).

SBD được cấp ngay khi thí sinh được vào vòng 2 (import danh sách vòng 2, hoặc `PATCH` `round2Qualified = true`). Chưa đặt mã → 400 `SBD_PREFIX_REQUIRED`, kể cả khi `dryRun`. Ngoài việc đổi mã, SBD đã cấp không đổi, không thu hồi: thí sinh bị bỏ khỏi vòng 2 thì SBD được giấu (`sbd2 = null`), vào lại thì hiện đúng số cũ.

### Dữ liệu cá nhân

Tra cứu và yêu cầu chỉnh sửa chỉ cần SBD vòng 1, nên API công khai không bao giờ trả số điện thoại và email đầy đủ: chỉ trả bản che (`phoneMasked` = `09•••••567`, `emailMasked` = `ng•••@gmail.com`). Khi yêu cầu chỉnh sửa, để trống `phone` / `email` nghĩa là giữ giá trị gốc.

## Kiểu dữ liệu

```
Candidate {
  id, region, sbd, fullName, dob, grade, school, province,
  parentName, phone, email,
  round2Qualified: boolean,
  certificate: { fileName, size, uploadedAt } | null,
  certificateStale: boolean,             // giấy đang lưu in thông tin cũ, cần tạo lại
  sbd2: string | null,                   // null khi chưa cấp hoặc không ở vòng 2
  createdAt, updatedAt
}

EditRequest {
  id, candidateId, sbd, fullName,        // sbd, fullName hiện tại của thí sinh
  original: { fullName, dob, grade, school, province, parentName, phone, email },   // đang chờ: thông tin hiện tại; đã xử lý: thông tin lúc xử lý
  requested: { ... cùng các trường ... },  // original sau khi áp dụng yêu cầu
  changedFields: string[],               // tên các trường khác nhau
  status: 'pending' | 'approved' | 'rejected',
  rejectReason: string | null,
  handledAt, handledBy: string | null,   // email admin
  createdAt
}

Settings {
  sbdPrefix: string,                // '' khi chưa đặt
  sbdPrefixLocked: boolean,         // true khi đã cấp SBD vòng 2 và đang công bố kết quả
  sbd2Issued: boolean,              // đã cấp ít nhất một SBD vòng 2
  lookupOpen: boolean,
  round1ResultPublished: boolean,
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
| GET | `/public/config` | | `{ lookupOpen, round1ResultPublished, certificateDownloadOpen, handbook: { fileName, size, uploadedAt } \| null }` |
| POST | `/public/lookup` | `{ sbd }` | xem dưới |
| GET | `/public/certificates/:sbd` | | file PDF (`Content-Disposition: attachment`) |
| GET | `/public/handbook` | | file PDF |
| POST | `/public/edit-requests` | xem dưới | `{ status: 'pending' }` |

`POST /public/lookup` result:

```
{
  sbd, fullName, dob, grade, school, province, region, parentName, phoneMasked, emailMasked,
  round2Qualified: boolean | null,        // null khi round1ResultPublished = false
  sbd2: string | null,                    // null khi chưa công bố hoặc không đạt
  certificateAvailable: boolean,          // có file và certificateDownloadOpen = true
  editRequest: { status, rejectReason, createdAt } | null   // yêu cầu chỉnh sửa gần nhất
}
```

Lỗi: `LOOKUP_CLOSED` (403), `CANDIDATE_NOT_FOUND` (404).

`POST /public/edit-requests` body (chỉ gửi trường muốn sửa):

```
{ sbd, fullName?, dob?, grade?, school?, province?, parentName?, phone?, email? }
```

Lỗi: `VALIDATION_ERROR` (400, kèm `errors: [{ field, message }]`), `NO_CHANGES` (400), `LOOKUP_CLOSED` (403), `CANDIDATE_NOT_FOUND` (404), `EDIT_REQUEST_PENDING` (409, mỗi thí sinh một yêu cầu đang chờ).

`phone` / `email` đã nhập luôn được tính là có thay đổi, kể cả khi trùng hồ sơ, để không ai dò được số đầy đủ qua `NO_CHANGES`.

`GET /public/certificates/:sbd`: 404 `CERTIFICATE_NOT_FOUND` khi chưa có file, 403 `CERTIFICATE_CLOSED` khi tắt tải.

## Admin (cần JWT)

| Method | Path | Ghi chú |
| --- | --- | --- |
| GET | `/admin/stats` | `{ candidates, round2Qualified, certificates, certificatesStale, editRequests: { pending, approved, rejected } }` |
| GET | `/admin/debug/client-ip` | Chẩn đoán proxy: `{ ip, forwardedFor, trustProxy }`. `ip` là IP mà giới hạn tần suất và captcha dùng; phải trùng IP thật của người gọi, nếu không thì chỉnh `TRUST_PROXY` |
| GET | `/admin/settings` | `Settings` |
| PUT | `/admin/settings` | body: bất kỳ trường nào trong `sbdPrefix, lookupOpen, round1ResultPublished, certificateDownloadOpen` → `Settings`. Lỗi `SBD_PREFIX_LOCKED` (409) |
| POST | `/admin/candidates/import?dryRun=true\|false` | multipart, field `file` (.xlsx). Xem dưới |
| GET | `/admin/candidates` | query `search` (SBD vòng 1, SBD vòng 2, họ tên, trường, SĐT), `region`, `round2Qualified` (`true\|false`), `hasCertificate` (`true\|false`), `certificateStale` (`true\|false`), `page`, `limit` → trang `Candidate` |
| GET | `/admin/candidates/export` | file .xlsx (cùng bộ lọc với danh sách). Query `fields` (tùy chọn): các cột cần xuất, cách nhau bằng dấu phẩy |
| PATCH | `/admin/candidates/:id` | sửa các trường thông tin và `round2Qualified` → `Candidate`. Bật `round2Qualified` thì cấp luôn SBD vòng 2 |
| DELETE | `/admin/candidates/:id` | 409 `CANDIDATE_QUALIFIED` nếu đang ở danh sách vào vòng 2 |
| POST | `/admin/round2/import?dryRun=true\|false&replace=true\|false` | multipart, field `file` (.xlsx). Xem dưới |
| GET | `/admin/edit-requests` | query `status`, `search` (SBD vòng 1, SBD vòng 2, họ tên), `page`, `limit` → trang `EditRequest` |
| POST | `/admin/edit-requests/:id/approve` | ghi thông tin mới vào thí sinh → `{ request: EditRequest, candidate: Candidate }`. 409 `INVALID_STATUS` nếu đã xử lý |
| POST | `/admin/edit-requests/:id/reject` | body `{ reason }` → `EditRequest`. 409 `INVALID_STATUS` nếu đã xử lý |
| POST | `/admin/certificates` | multipart, field `files` (nhiều PDF, tên file = `<SBD vòng 1>.pdf`), field `printed` (không bắt buộc: JSON `{ "<SBD>": { fullName, grade, school } }`, thông tin đã in trên giấy) → `{ matched: [{ fileName, sbd, fullName, replaced }], unmatched: [{ fileName, reason }] }` |
| GET | `/admin/certificates/:candidateId` | file PDF |
| DELETE | `/admin/certificates/:candidateId` | |
| POST | `/admin/handbook` | multipart, field `file` (PDF) → `Settings` |
| DELETE | `/admin/handbook` | → `Settings` |

### Import danh sách vòng 1

Sheet đầu tiên, dòng 1 là tiêu đề, đúng các cột (so khớp không phân biệt hoa thường, bỏ khoảng trắng thừa):

`Khu vực | SBD | Họ tên | Ngày sinh | Khối | Trường | Tỉnh/TP (ĐK) | Phụ huynh | Số điện thoại | Email`

- Bắt buộc: SBD, Họ tên. Ngày sinh nhận ô kiểu ngày của Excel hoặc chữ `dd/mm/yyyy`.
- Upsert theo SBD: SBD đã có thì cập nhật thông tin (không đụng `round2Qualified`, SBD vòng 2, chứng chỉ, yêu cầu chỉnh sửa).
- SBD trùng trong cùng file là lỗi dòng.
- `dryRun=true`: chỉ kiểm tra, không ghi. `dryRun=false`: nếu có bất kỳ dòng lỗi nào thì không ghi gì (400 `IMPORT_HAS_ERRORS`, vẫn kèm `result`).

Result: `{ dryRun, total, toInsert, toUpdate, errors: [{ row, sbd, message }] }`.

### Import danh sách vào vòng 2

Sheet đầu tiên, cần cột `SBD` (SBD vòng 1); các cột khác bỏ qua.

- `replace=false` (mặc định): đặt `round2Qualified = true` và cấp SBD vòng 2 cho các SBD trong file.
- `replace=true`: thêm việc đặt `false` cho mọi thí sinh không có trong file.
- SBD không tồn tại là lỗi dòng; có lỗi thì `dryRun=false` không ghi gì.

Result: `{ dryRun, total, matched, alreadyQualified, toUnqualify, errors: [{ row, sbd, message }] }`.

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
| `EDIT_REQUEST_NOT_FOUND` | 404 | Duyệt / từ chối yêu cầu chỉnh sửa với id không tồn tại |
| `HANDBOOK_NOT_FOUND` | 404 | `GET /public/handbook` khi chưa có sổ tay |
| `SBD_EXISTS` | 409 | `PATCH /admin/candidates/:id` đổi `sbd` sang SBD đã có |
| `TOO_MANY_REQUESTS` | 429 | Vượt rate limit |
| `INTERNAL_ERROR` | 500 | Lỗi không lường trước |

### Giới hạn

- Rate limit theo IP (cấu hình được bằng biến môi trường): POST công khai 30 lần/phút, GET công khai 120 lần/phút, đăng nhập 10 lần/15 phút.
- File: chứng chỉ ≤ 10 MB mỗi file, tối đa 200 file mỗi request; sổ tay ≤ 50 MB; Excel ≤ 10 MB. PDF được kiểm tra bằng nội dung (`%PDF`), không chỉ đuôi file.
- Phân trang: `limit` > 100 được hạ về 100 (không báo lỗi).

### Tải file

- Mọi endpoint trả file đều có `Content-Disposition: attachment` với tên gốc lúc upload (tên tiếng Việt dùng `filename*=UTF-8''…`). CORS có `Access-Control-Expose-Headers: Content-Disposition` để frontend đọc được tên file.
- `GET /public/certificates/:sbd` và `GET /public/handbook` không cần token: dùng thẳng làm `href`.
- `GET /admin/certificates/:candidateId` và endpoint `export` cần header `Authorization`, nên frontend phải tải bằng fetch/axios (`responseType: 'blob'`), không dùng `href` được.
- `GET /public/certificates/:sbd`: kiểm tra công tắc trước (403 `CERTIFICATE_CLOSED`); SBD không tồn tại cũng trả 404 `CERTIFICATE_NOT_FOUND`.
- File xuất: thí sinh = 10 cột của file import + `Vào vòng 2`, `Chứng chỉ`, `SBD vòng 2` (import lại được).
- `fields` của endpoint `export` nhận các tên `region, sbd, fullName, dob, grade, school, province, parentName, phone, email, round2Qualified, certificate, sbd2`, ví dụ `fields=email` chỉ xuất cột Email. Cột trong file luôn theo thứ tự trên; tên không hợp lệ bị bỏ qua; không gửi `fields` thì xuất đủ cột. File thiếu cột bắt buộc của file import thì không import lại được.

### Yêu cầu chỉnh sửa

- `phone` / `email`: trống, `null`, không gửi, hoặc gửi lại đúng chuỗi đã che (có ký tự `•`) đều nghĩa là giữ giá trị gốc. `phone` hợp lệ: bắt đầu bằng `0` hoặc `84` / `+84`, theo sau 9–10 chữ số (khoảng trắng, dấu chấm, gạch nối được bỏ).
- `grade` nhận chuỗi hoặc số, luôn trả về chuỗi. `phoneMasked` / `emailMasked` là `''` khi thí sinh không có số điện thoại / email.
- Duyệt chỉ ghi các trường thí sinh xin sửa, không đụng các trường admin đã sửa trong lúc chờ.

### Dữ liệu từ luồng đăng ký cũ

Trước đây thí sinh phải đăng ký và được duyệt mới có SBD vòng 2. Lúc khởi động, server tự chuyển dữ liệu cũ (mỗi đăng ký một lần): đã duyệt → giữ nguyên SBD, ghi thông tin đã duyệt vào thí sinh; chờ duyệt có sửa thông tin → yêu cầu chỉnh sửa; thí sinh vào vòng 2 chưa có SBD → cấp bù (chưa đặt mã thì cấp lúc đặt mã).

### Admin

- `PATCH /admin/candidates/:id` nhận: `sbd, region, fullName, dob, grade, school, province, parentName, phone, email, round2Qualified` (ít nhất một trường).
- `DELETE /admin/candidates/:id` → `{ id }` (xóa luôn file chứng chỉ). `DELETE /admin/certificates/:candidateId` → `Candidate` (404 `CERTIFICATE_NOT_FOUND` nếu chưa có file).
- Upload chứng chỉ: tên file được chuẩn hóa như SBD (`t001.pdf`, ` T001 .PDF` đều khớp `T001`). `unmatched[].reason` là câu tiếng Việt để hiển thị. Hai file cùng SBD trong một request: file sau vào `unmatched`.
- `certificateStale` bật khi thí sinh đã có giấy mà `fullName`, `grade` hoặc `school` đổi (admin sửa, duyệt yêu cầu chỉnh sửa, import vòng 1); tắt khi lưu giấy mới hoặc xóa giấy. Có gửi `printed` mà thông tin in khác thông tin hiện tại (thí sinh vừa bị sửa trong lúc tạo giấy) thì cờ vẫn bật. Thí sinh vẫn tải được giấy cũ khi cờ đang bật.
- Giấy lưu từ trước khi có cờ này: lần khởi động đầu tiên, thí sinh được cập nhật sau khi lưu giấy (hơn 1 phút) thì được bật cờ.
- `PUT /admin/settings`: `sbdPrefix` được trim và viết hoa trước khi kiểm tra; gửi lại đúng mã hiện tại sau khi đã khóa thì không lỗi. Các công tắc phải là boolean thật (`true` / `false`).

### Import Excel

- `dryRun` mặc định `false`.
- Thứ tự cột không quan trọng, cột thừa bị bỏ qua, dòng trống bị bỏ qua (`total` = số dòng có dữ liệu). Thiếu cột tiêu đề → 400 `INVALID_FILE`, `message` liệt kê cột thiếu.
- Vòng 1: ngày sinh còn nhận `dd-mm-yyyy`, `dd.mm.yyyy`, `yyyy-mm-dd`; ngày không có thật (31/02) là lỗi dòng. Số điện thoại là ô kiểu số có 9 chữ số (Excel đã bỏ số 0 đầu) được thêm lại số `0`. Email được đổi về chữ thường.
- Vòng 2: SBD lặp lại trong file không phải lỗi (tính một lần trong `matched`); dòng có dữ liệu nhưng thiếu SBD là lỗi dòng.

### Khác

- `GET /health` (ngoài `/api/v1`) → `{ status: 1, result: { ok: true } }`.

## Captcha (Cloudflare Turnstile)

Bật bằng `CAPTCHA_ENABLED=true` + `CAPTCHA_SITE_KEY` + `CAPTCHA_SECRET_KEY` ở backend. Frontend không cần biến môi trường riêng: nó đọc `GET /public/config`.

- `GET /public/config` có thêm `captcha: { enabled: boolean, siteKey: string | null }`.
- Khi bật, `POST /public/lookup` bắt buộc có `captchaToken` (token Turnstile) trong body. Body thành `{ sbd, captchaToken }`.
- `POST /public/edit-requests` (gửi yêu cầu chỉnh sửa) không cần captcha: nó không trả thông tin thí sinh và vẫn có giới hạn tần suất.
- Khi tắt, `captchaToken` bị bỏ qua.
