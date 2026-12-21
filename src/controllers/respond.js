const { XLSX_MIME } = require('../utils/excel');
const storage = require('../utils/storage');

// { status: 1, result }
const ok = (res, result) => res.json({ status: 1, result });

// Gửi file đã lưu (xem services/files.js → downloadable) từ đĩa hoặc
// Cloudinary, kèm Content-Disposition có filename* (RFC 5987) cho tên tiếng Việt.
const sendStoredFile = (res, { subdir, file }) =>
  storage.send(res, subdir, file);

const sendXlsx = (res, buffer, fileName) => {
  res.type(XLSX_MIME);
  res.attachment(fileName);
  res.send(buffer);
};

module.exports = { ok, sendStoredFile, sendXlsx };
