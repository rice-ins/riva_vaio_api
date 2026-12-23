const API_PREFIX = '/api/v1';

// Trạng thái của yêu cầu chỉnh sửa thông tin.
const EDIT_REQUEST_STATUS = {
  PENDING: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
};

const SETTINGS_ID = 'main';
// Tên cũ từ thời còn đăng ký vòng 2; đổi tên sẽ làm bộ đếm chạy lại từ đầu.
const SEQ_COUNTER_ID = 'registrationSeq';

const SBD_PREFIX_REGEX = /^[A-Z0-9]{1,6}$/;

// Các trường thông tin thí sinh có thể yêu cầu chỉnh sửa.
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

// Thông tin in trên giấy chứng nhận: đổi thì giấy đang lưu phải tạo lại.
const CERTIFICATE_FIELDS = ['fullName', 'grade', 'school'];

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
  EDIT_REQUEST_STATUS,
  SETTINGS_ID,
  SEQ_COUNTER_ID,
  SBD_PREFIX_REGEX,
  INFO_FIELDS,
  CERTIFICATE_FIELDS,
  ROUND1_COLUMNS,
  FILE_LIMITS,
  UPLOAD_SUBDIR,
};
