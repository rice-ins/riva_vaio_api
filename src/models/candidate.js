const mongoose = require('mongoose');
const { CERTIFICATE_FIELDS } = require('../constants');
const fileInfoSchema = require('./fileInfo');

const text = { type: String, default: '', trim: true };

// Thí sinh. Thông tin thí sinh xin sửa nằm ở EditRequest cho tới khi được duyệt.
const candidateSchema = new mongoose.Schema(
  {
    sbd: { type: String, required: true, unique: true, trim: true },
    region: text,
    fullName: { type: String, required: true, trim: true },
    dob: text, // 'YYYY-MM-DD' hoặc ''
    grade: text,
    school: text,
    province: text,
    parentName: text,
    phone: text,
    email: text,
    round2Qualified: { type: Boolean, default: false, index: true },
    // Cấp khi được vào vòng 2 (services/round2.js), không thu hồi: bị bỏ khỏi
    // vòng 2 rồi vào lại thì vẫn là số cũ. Chỉ đổi khi admin đổi mã SBD lúc
    // chưa công bố kết quả.
    seq: { type: Number, default: null },
    sbd2: { type: String, default: null },
    certificate: { type: fileInfoSchema, default: null },
    // Giấy đang lưu in thông tin cũ, cần tạo lại. Luôn false khi chưa có giấy.
    certificateStale: { type: Boolean, default: false },
  },
  { timestamps: true },
);

candidateSchema.index(
  { seq: 1 },
  { unique: true, partialFilterExpression: { seq: { $type: 'number' } } },
);
candidateSchema.index(
  { sbd2: 1 },
  { unique: true, partialFilterExpression: { sbd2: { $type: 'string' } } },
);

// Mọi lần sửa thí sinh qua save() (admin sửa, duyệt yêu cầu, chuyển dữ liệu
// cũ) đều đi qua đây. Các lệnh ghi thẳng (import vòng 1, lưu giấy) tự đặt cờ.
candidateSchema.pre('save', function markStaleCertificate() {
  if (!this.certificate) this.certificateStale = false;
  else if (CERTIFICATE_FIELDS.some((field) => this.isModified(field))) {
    this.certificateStale = true;
  }
});

module.exports = mongoose.model('Candidate', candidateSchema);
