// Schema Joi cho body của request. Thông báo lỗi bằng tiếng Việt.
const Joi = require('joi');
const { SBD_PREFIX_REGEX } = require('../constants');
const { isValidYmd } = require('../utils/date');
const { isMasked } = require('../utils/mask');

const J = Joi.defaults((schema) =>
  schema.messages({
    'any.required': '{{#label}} là bắt buộc',
    'any.only': '{{#label}} không hợp lệ',
    'any.invalid': '{{#label}} không hợp lệ',
    'string.base': '{{#label}} phải là chuỗi',
    'string.empty': '{{#label}} không được để trống',
    'string.max': '{{#label}} tối đa {{#limit}} ký tự',
    'string.min': '{{#label}} tối thiểu {{#limit}} ký tự',
    'string.email': '{{#label}} không hợp lệ',
    'string.pattern.base': '{{#label}} không hợp lệ',
    'boolean.base': '{{#label}} phải là true hoặc false',
    'array.base': '{{#label}} phải là danh sách',
    'array.min': '{{#label}} phải có ít nhất {{#limit}} phần tử',
    'array.max': '{{#label}} tối đa {{#limit}} phần tử',
    'object.base': 'Dữ liệu gửi lên không hợp lệ',
    'object.min': 'Chưa có trường nào để cập nhật',
  }),
);

// Không kiểm tra TLD theo danh sách IANA (tránh từ chối tên miền mới).
const EMAIL_OPTIONS = { tlds: { allow: false } };

const text = (label, max = 200) => J.string().trim().max(max).label(label);

const dob = J.string()
  .trim()
  .custom((value, helpers) =>
    isValidYmd(value) ? value : helpers.error('any.invalid'),
  )
  .label('Ngày sinh');

// Khối có thể được gửi dạng số (5) hoặc chữ ("5").
const grade = J.alternatives()
  .try(J.string().trim().max(20), J.number())
  .custom((value) => String(value))
  .messages({ 'alternatives.match': '{{#label}} không hợp lệ' })
  .label('Khối');

// Bỏ khoảng trắng, dấu chấm, gạch nối trong số điện thoại trước khi kiểm tra.
const cleanPhone = (value) => String(value).replace(/[\s.-]/g, '');
const PHONE_REGEX = /^(\+?84|0)\d{9,10}$/;

const sbd = text('Số báo danh', 50).required();

const login = J.object({
  email: J.string().trim().email(EMAIL_OPTIONS).required().label('Email'),
  password: J.string().required().label('Mật khẩu'),
});

const sbdOnly = J.object({ sbd });

// phone / email: trống hoặc vẫn là bản che → giữ giá trị gốc.
const optionalContact = (label, check) =>
  J.string()
    .trim()
    .allow('', null)
    .max(100)
    .custom((value, helpers) => {
      if (!value || isMasked(value)) return '';
      return check(value, helpers);
    })
    .label(label);

const registration = J.object({
  sbd,
  fullName: text('Họ tên', 100).required(),
  dob: dob.required(),
  grade: grade.required(),
  school: text('Trường').required(),
  province: text('Tỉnh/TP', 100).required(),
  parentName: text('Phụ huynh', 100).required(),
  phone: optionalContact('Số điện thoại', (value, helpers) => {
    const phone = cleanPhone(value);
    return PHONE_REGEX.test(phone) ? phone : helpers.error('any.invalid');
  }),
  email: optionalContact('Email', (value, helpers) => {
    const { error } = Joi.string().email(EMAIL_OPTIONS).validate(value);
    return error ? helpers.error('any.invalid') : value.toLowerCase();
  }),
});

const settings = J.object({
  sbdPrefix: J.string()
    .trim()
    .uppercase()
    .pattern(SBD_PREFIX_REGEX)
    .messages({
      'string.pattern.base':
        'Mã SBD phải gồm 1–6 ký tự chữ in hoa (A–Z) hoặc số',
      'string.empty': 'Mã SBD phải gồm 1–6 ký tự chữ in hoa (A–Z) hoặc số',
    })
    .label('Mã SBD'),
  lookupOpen: J.boolean().strict().label('Mở tra cứu'),
  round1ResultPublished: J.boolean().strict().label('Công bố kết quả vòng 1'),
  registrationOpen: J.boolean().strict().label('Mở đăng ký'),
  certificateDownloadOpen: J.boolean().strict().label('Mở tải chứng chỉ'),
});

const optionalText = (label, max = 200) => text(label, max).allow('');

const candidateUpdate = J.object({
  sbd: text('Số báo danh', 50),
  region: optionalText('Khu vực', 100),
  fullName: text('Họ tên', 100),
  dob: dob.allow(''),
  grade: grade.allow(''),
  school: optionalText('Trường'),
  province: optionalText('Tỉnh/TP', 100),
  parentName: optionalText('Phụ huynh', 100),
  phone: optionalText('Số điện thoại', 30),
  email: J.string()
    .trim()
    .lowercase()
    .email(EMAIL_OPTIONS)
    .allow('')
    .label('Email'),
  round2Qualified: J.boolean().strict().label('Vào vòng 2'),
}).min(1);

const approve = J.object({
  ids: J.array()
    .items(J.string().trim().max(50).label('Mã đăng ký'))
    .min(1)
    .max(1000)
    .required()
    .label('Danh sách đăng ký'),
});

const reject = J.object({
  reason: text('Lý do từ chối', 500).required(),
});

module.exports = {
  login,
  sbdOnly,
  registration,
  settings,
  candidateUpdate,
  approve,
  reject,
};
