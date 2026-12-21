const multer = require('multer');
const mongoose = require('mongoose');
const { AppError, createError } = require('../errors');
const config = require('../configs');

const MULTER_MESSAGES = {
  LIMIT_FILE_SIZE: 'File vượt quá dung lượng cho phép',
  LIMIT_FILE_COUNT: 'Số lượng file vượt quá giới hạn cho phép',
  LIMIT_UNEXPECTED_FILE: 'Tên trường file không đúng hoặc gửi quá nhiều file',
  LIMIT_PART_COUNT: 'Dữ liệu gửi lên có quá nhiều phần',
  LIMIT_FIELD_KEY: 'Tên trường quá dài',
  LIMIT_FIELD_VALUE: 'Giá trị trường quá dài',
  LIMIT_FIELD_COUNT: 'Quá nhiều trường dữ liệu',
};

// Đưa mọi loại lỗi về AppError.
const toAppError = (err) => {
  if (err instanceof AppError) return err;
  if (err instanceof multer.MulterError) {
    return createError(
      'UPLOAD_ERROR',
      MULTER_MESSAGES[err.code] || 'Tải file lên thất bại',
    );
  }
  if (err instanceof mongoose.Error.ValidationError) {
    const errors = Object.values(err.errors).map((item) => ({
      field: item.path,
      message: 'Giá trị không hợp lệ',
    }));
    return createError('VALIDATION_ERROR', undefined, { errors });
  }
  if (err instanceof mongoose.Error.CastError) return createError('INVALID_ID');
  if (err.code === 11000) return createError('DUPLICATE');
  if (err.type === 'entity.parse.failed') {
    return createError('VALIDATION_ERROR', 'Dữ liệu JSON không hợp lệ');
  }
  if (err.type === 'entity.too.large') return createError('PAYLOAD_TOO_LARGE');
  // Lỗi từ busboy khi multipart hỏng.
  if (/multipart|unexpected end of form/i.test(err.message || '')) {
    return createError('UPLOAD_ERROR', 'Dữ liệu tải lên không hợp lệ');
  }
  return null;
};

const notFound = (req, res, next) =>
  next(createError('NOT_FOUND', 'Không tìm thấy đường dẫn'));

// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  let appError = toAppError(err);
  if (!appError) {
    if (!config.isTest) {
      // eslint-disable-next-line no-console
      console.error(err);
    }
    appError = createError('INTERNAL_ERROR');
  }
  res.status(appError.code).json({
    status: 0,
    code: appError.code,
    errorCode: appError.errorCode,
    message: appError.message,
    ...appError.extra,
  });
};

module.exports = { notFound, errorHandler };
