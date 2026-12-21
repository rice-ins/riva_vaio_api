const API_PREFIX = '/api/v1';

const REGISTRATION_STATUS = {
  PENDING: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
};

const REGISTRATION_STATUS_LABEL = {
  pending: 'Chờ duyệt',
  approved: 'Đã duyệt',
  rejected: 'Từ chối',
};

const SETTINGS_ID = 'main';
const SEQ_COUNTER_ID = 'registrationSeq';

const SBD_PREFIX_REGEX = /^[A-Z0-9]{1,6}$/;

// Các trường thông tin thí sinh có thể sửa khi đăng ký (dùng để so sánh
// bản gửi với bản gốc).
const INFO_FIELDS = [
  'fullName',
  'dob',
  'grade',
  'school',
  'province',
  'parentName',
  'phone',
  'email',
];

// Cột của file danh sách vòng 1, đúng thứ tự trong docs/API.md.
const ROUND1_COLUMNS = [
  { field: 'region', header: 'Khu vực' },
  { field: 'sbd', header: 'SBD' },
  { field: 'fullName', header: 'Họ tên' },
  { field: 'dob', header: 'Ngày sinh' },
  { field: 'grade', header: 'Khối' },
  { field: 'school', header: 'Trường' },
  { field: 'province', header: 'Tỉnh/TP (ĐK)' },
  { field: 'parentName', header: 'Phụ huynh' },
  { field: 'phone', header: 'Số điện thoại' },
  { field: 'email', header: 'Email' },
];

const FILE_LIMITS = {
  CERTIFICATE_SIZE: 10 * 1024 * 1024,
  CERTIFICATE_COUNT: 200,
  HANDBOOK_SIZE: 50 * 1024 * 1024,
  XLSX_SIZE: 10 * 1024 * 1024,
};

const UPLOAD_SUBDIR = {
  CERTIFICATES: 'certificates',
  HANDBOOK: 'handbook',
};

module.exports = {
  API_PREFIX,
  REGISTRATION_STATUS,
  REGISTRATION_STATUS_LABEL,
  SETTINGS_ID,
  SEQ_COUNTER_ID,
  SBD_PREFIX_REGEX,
  INFO_FIELDS,
  ROUND1_COLUMNS,
  FILE_LIMITS,
  UPLOAD_SUBDIR,
};
