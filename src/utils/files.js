const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const config = require('../configs');

const dirOf = (subdir) => path.join(config.uploadDir, subdir);

const ensureDir = (subdir) => {
  const dir = dirOf(subdir);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
};

// Tên file trên đĩa luôn do server sinh, không bao giờ lấy từ tên người dùng gửi.
const randomFileName = (ext = '.pdf') =>
  `${crypto.randomBytes(16).toString('hex')}${ext}`;

// Chỉ nhận tên do randomFileName sinh ra.
const isStoredName = (name) => /^[a-f0-9]{32}\.pdf$/.test(String(name));

const storedPath = (subdir, storedName) =>
  isStoredName(storedName) ? path.join(dirOf(subdir), storedName) : null;

const storedFileExists = (subdir, storedName) => {
  const filePath = storedPath(subdir, storedName);
  return !!filePath && fs.existsSync(filePath);
};

// Xóa file, bỏ qua nếu không còn.
const removeFile = async (filePath) => {
  if (!filePath) return;
  await fs.promises.rm(filePath, { force: true });
};

const removeStoredFile = (subdir, storedName) =>
  removeFile(storedPath(subdir, storedName));

// Kiểm tra PDF bằng magic bytes "%PDF".
const isPdfFile = async (filePath) => {
  let handle;
  try {
    handle = await fs.promises.open(filePath, 'r');
    const buffer = Buffer.alloc(4);
    const { bytesRead } = await handle.read(buffer, 0, 4, 0);
    return bytesRead === 4 && buffer.toString('latin1') === '%PDF';
  } catch (err) {
    return false;
  } finally {
    if (handle) await handle.close();
  }
};

// multer trả originalname dạng latin1 → chuyển về utf8, chỉ giữ tên file.
const decodeOriginalName = (originalname) => {
  const utf8 = Buffer.from(String(originalname ?? ''), 'latin1').toString(
    'utf8',
  );
  // Nếu chuỗi gốc vốn không phải utf8-trong-latin1 thì giữ nguyên.
  const name = utf8.includes('\uFFFD') ? String(originalname) : utf8;
  return path.basename(name.replace(/\\/g, '/')).normalize('NFC').slice(0, 200);
};

module.exports = {
  ensureDir,
  dirOf,
  randomFileName,
  isStoredName,
  storedPath,
  storedFileExists,
  removeFile,
  removeStoredFile,
  isPdfFile,
  decodeOriginalName,
};
