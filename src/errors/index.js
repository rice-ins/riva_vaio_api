const AppError = require('./AppError');

// Bảng lỗi nghiệp vụ: errorCode → [http status, thông báo mặc định].
const ERRORS = {
  VALIDATION_ERROR: [400, 'Dữ liệu không hợp lệ'],
  INVALID_ID: [400, 'Mã định danh không hợp lệ'],
  INVALID_FILE: [400, 'File không hợp lệ'],
  FILE_REQUIRED: [400, 'Chưa chọn file'],
  UPLOAD_ERROR: [400, 'Tải file lên thất bại'],
  STORAGE_ERROR: [502, 'Không truy cập được kho lưu trữ file'],
  NO_CHANGES: [400, 'Bạn chưa sửa thông tin nào'],
  IMPORT_HAS_ERRORS: [400, 'File có dòng lỗi, chưa ghi dữ liệu nào'],
  SBD_PREFIX_REQUIRED: [400, 'Chưa đặt mã SBD vòng 2 trong phần cài đặt'],
  UNAUTHORIZED: [401, 'Chưa đăng nhập hoặc phiên đăng nhập đã hết hạn'],
  INVALID_CREDENTIALS: [401, 'Email hoặc mật khẩu không đúng'],
  LOOKUP_CLOSED: [403, 'Chức năng tra cứu hiện đang đóng'],
  CERTIFICATE_CLOSED: [403, 'Hiện chưa mở tải chứng chỉ'],
  NOT_FOUND: [404, 'Không tìm thấy'],
  CANDIDATE_NOT_FOUND: [404, 'Không tìm thấy thí sinh với số báo danh này'],
  EDIT_REQUEST_NOT_FOUND: [404, 'Không tìm thấy yêu cầu chỉnh sửa'],
  CERTIFICATE_NOT_FOUND: [404, 'Chưa có chứng chỉ cho thí sinh này'],
  HANDBOOK_NOT_FOUND: [404, 'Chưa có sổ tay'],
  EDIT_REQUEST_PENDING: [
    409,
    'Thí sinh đã gửi yêu cầu chỉnh sửa và đang chờ Ban Tổ chức xử lý',
  ],
  INVALID_STATUS: [409, 'Yêu cầu này đã được xử lý'],
  SBD_PREFIX_LOCKED: [409, 'Đang công bố kết quả nên không thể đổi mã SBD'],
  SBD_EXISTS: [409, 'SBD đã tồn tại'],
  SBD_EXHAUSTED: [409, 'Đã cấp hết 999.999 SBD vòng 2'],
  CANDIDATE_QUALIFIED: [
    409,
    'Thí sinh đang ở danh sách vào vòng 2, hãy bỏ khỏi vòng 2 trước khi xóa',
  ],
  DUPLICATE: [409, 'Dữ liệu bị trùng'],
  PAYLOAD_TOO_LARGE: [413, 'Dữ liệu gửi lên quá lớn'],
  CAPTCHA_REQUIRED: [400, 'Vui lòng hoàn thành bước xác minh'],
  CAPTCHA_INVALID: [
    400,
    'Xác minh không thành công hoặc đã hết hạn, vui lòng thử lại',
  ],
  CAPTCHA_UNAVAILABLE: [
    503,
    'Chưa xác minh được lúc này, vui lòng thử lại sau ít phút',
  ],
  TOO_MANY_REQUESTS: [429, 'Bạn thao tác quá nhanh, vui lòng thử lại sau'],
  INTERNAL_ERROR: [500, 'Lỗi hệ thống, vui lòng thử lại sau'],
};

const createError = (errorCode, message, extra) => {
  const [code, defaultMessage] = ERRORS[errorCode] || ERRORS.INTERNAL_ERROR;
  return new AppError(code, errorCode, message || defaultMessage, extra);
};

module.exports = { AppError, ERRORS, createError };
