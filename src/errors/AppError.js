// Lỗi nghiệp vụ duy nhất của ứng dụng. Middleware lỗi chuyển nó thành
// { status: 0, code, errorCode, message, ...extra }.
class AppError extends Error {
  constructor(code, errorCode, message, extra = {}) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.errorCode = errorCode;
    this.extra = extra;
  }
}

module.exports = AppError;
