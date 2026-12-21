const multer = require('multer');
const { FILE_LIMITS, UPLOAD_SUBDIR } = require('../constants');
const { createError } = require('../errors');
const { ensureDir, randomFileName } = require('../utils/files');

// Lưu thẳng xuống đĩa với tên ngẫu nhiên do server sinh.
const pdfStorage = (subdir) =>
  multer.diskStorage({
    destination: (req, file, cb) => cb(null, ensureDir(subdir)),
    filename: (req, file, cb) => cb(null, randomFileName('.pdf')),
  });

const xlsxUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: FILE_LIMITS.XLSX_SIZE, files: 1 },
}).single('file');

const certificatesUpload = multer({
  storage: pdfStorage(UPLOAD_SUBDIR.CERTIFICATES),
  limits: {
    fileSize: FILE_LIMITS.CERTIFICATE_SIZE,
    files: FILE_LIMITS.CERTIFICATE_COUNT,
  },
}).array('files', FILE_LIMITS.CERTIFICATE_COUNT);

const handbookUpload = multer({
  storage: pdfStorage(UPLOAD_SUBDIR.HANDBOOK),
  limits: { fileSize: FILE_LIMITS.HANDBOOK_SIZE, files: 1 },
}).single('file');

// Bắt buộc phải có file sau khi multer chạy xong.
const requireFile = (req, res, next) => {
  const has = req.file || (Array.isArray(req.files) && req.files.length);
  if (!has) throw createError('FILE_REQUIRED');
  next();
};

module.exports = {
  xlsxUpload,
  certificatesUpload,
  handbookUpload,
  requireFile,
};
