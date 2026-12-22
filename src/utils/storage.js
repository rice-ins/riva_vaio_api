// Kho lưu file PDF (chứng chỉ, sổ tay): đĩa của server hoặc Cloudinary.
// Mỗi file ghi lại nơi nó đang nằm (fileInfo.storage) nên đổi
// STORAGE_DRIVER không làm mất các file đã tải lên trước đó.
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const { v2: cloudinary } = require('cloudinary');
const config = require('../configs');
const { createError } = require('../errors');
const {
  dirOf,
  isStoredName,
  storedFileExists,
  removeFile,
  removeStoredFile,
} = require('./files');

const LOCAL = 'local';
const CLOUDINARY = 'cloudinary';

const { cloudName, apiKey, apiSecret, folder } = config.storage.cloudinary;
if (cloudName && apiKey && apiSecret) {
  cloudinary.config({
    cloud_name: cloudName,
    api_key: apiKey,
    api_secret: apiSecret,
    secure: true,
  });
}

// File "raw" + "authenticated": không có URL công khai, chỉ tải được bằng URL
// có chữ ký do server tạo. public_id của file raw gồm cả đuôi .pdf.
const CLOUD_OPTIONS = { resource_type: 'raw', type: 'authenticated' };

const publicId = (subdir, storedName) => `${folder}/${subdir}/${storedName}`;

const storageOf = (info) => info?.storage || LOCAL;

// file: file của multer, đã nằm trên đĩa với tên ngẫu nhiên do server sinh.
// Trả về phần cần lưu vào DB. Với Cloudinary, file tạm trên đĩa luôn bị xóa.
const store = async (subdir, file) => {
  if (config.storage.driver !== CLOUDINARY) {
    return { storedName: file.filename, storage: LOCAL };
  }
  try {
    await cloudinary.uploader.upload(file.path, {
      ...CLOUD_OPTIONS,
      public_id: publicId(subdir, file.filename),
      overwrite: false,
    });
  } catch (err) {
    throw createError('STORAGE_ERROR', 'Không tải được file lên Cloudinary', {
      cause: err?.message,
    });
  } finally {
    await removeFile(file.path);
  }
  return { storedName: file.filename, storage: CLOUDINARY };
};

// Với Cloudinary không gọi mạng để kiểm tra: tin bản ghi trong DB.
const exists = (subdir, info) => {
  if (!info) return false;
  if (storageOf(info) === CLOUDINARY) return isStoredName(info.storedName);
  return storedFileExists(subdir, info.storedName);
};

// Xóa file, bỏ qua nếu không còn.
const remove = async (subdir, info) => {
  if (!info) return;
  if (storageOf(info) !== CLOUDINARY) {
    await removeStoredFile(subdir, info.storedName);
    return;
  }
  if (!isStoredName(info.storedName)) return;
  try {
    await cloudinary.uploader.destroy(publicId(subdir, info.storedName), {
      ...CLOUD_OPTIONS,
      invalidate: true,
    });
  } catch (err) {
    // Bản ghi trong DB đã gỡ; file mồ côi trên Cloudinary không chặn thao tác.
    // eslint-disable-next-line no-console
    console.error('[storage] Không xóa được file trên Cloudinary:', err);
  }
};

const sendLocal = (res, subdir, info) =>
  new Promise((resolve, reject) => {
    res.download(
      info.storedName,
      info.fileName,
      { root: dirOf(subdir) },
      (err) => (err && !res.headersSent ? reject(err) : resolve()),
    );
  });

// Cách lấy file từ Cloudinary, theo thứ tự thử:
// 1. URL CDN có chữ ký: nhanh, nhưng nhiều tài khoản (nhất là gói miễn phí)
//    chặn giao file PDF qua CDN và trả 401 "deny or ACL failure".
// 2. API tải file riêng tư (private_download_url): chạy được cả khi CDN bị
//    chặn. Link chỉ sống EXPIRES_SECONDS giây và không bao giờ lộ ra ngoài.
// CDN bị chặn thì nhớ lại CDN_RETRY_MS để khỏi thử thừa mỗi lần tải.
const EXPIRES_SECONDS = 60;
const CDN_RETRY_MS = 10 * 60 * 1000;
let cdnDeniedUntil = 0;

const storageError = (status) =>
  createError(
    'STORAGE_ERROR',
    `Không lấy được file từ Cloudinary (HTTP ${status})`,
  );

// { res } khi tải được; { status } khi Cloudinary từ chối.
const tryFetch = async (url) => {
  let upstream;
  try {
    upstream = await fetch(url);
  } catch (err) {
    throw createError('STORAGE_ERROR');
  }
  if (upstream.ok && upstream.body) return { res: upstream };
  if (upstream.body) await upstream.body.cancel();
  return { status: upstream.status };
};

const openCloudinary = async (subdir, info) => {
  const id = publicId(subdir, info.storedName);

  if (Date.now() >= cdnDeniedUntil) {
    const cdn = await tryFetch(
      cloudinary.url(id, { ...CLOUD_OPTIONS, sign_url: true, secure: true }),
    );
    if (cdn.res) return cdn.res;
    if (![401, 403].includes(cdn.status)) throw storageError(cdn.status);
    cdnDeniedUntil = Date.now() + CDN_RETRY_MS;
    // eslint-disable-next-line no-console
    console.warn(
      `[storage] Cloudinary chặn giao file qua CDN (HTTP ${cdn.status}), chuyển sang tải qua API. Bật "Allow delivery of PDF and ZIP files" (Settings → Security) để dùng CDN.`,
    );
  }

  const api = await tryFetch(
    cloudinary.utils.private_download_url(id, '', {
      ...CLOUD_OPTIONS,
      expires_at: Math.floor(Date.now() / 1000) + EXPIRES_SECONDS,
    }),
  );
  if (api.res) return api.res;
  throw storageError(api.status);
};

// Server tải file từ Cloudinary rồi chuyển tiếp: link Cloudinary không lộ ra
// ngoài, các công tắc (tải chứng chỉ) và tên file gốc vẫn do server quyết định.
const sendCloudinary = async (res, subdir, info) => {
  const upstream = await openCloudinary(subdir, info);
  res.type('application/pdf');
  res.attachment(info.fileName);
  const length = upstream.headers.get('content-length');
  if (length) res.set('Content-Length', length);
  await pipeline(Readable.fromWeb(upstream.body), res);
};

// Gửi file về client dưới dạng tải xuống, tên file = tên gốc (RFC 5987).
const send = (res, subdir, info) =>
  storageOf(info) === CLOUDINARY
    ? sendCloudinary(res, subdir, info)
    : sendLocal(res, subdir, info);

module.exports = { LOCAL, CLOUDINARY, store, exists, remove, send, publicId };
