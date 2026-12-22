const mongoose = require('mongoose');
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
    // Cấp một lần khi được vào vòng 2 (services/round2.js), không đổi, không
    // thu hồi: bị bỏ khỏi vòng 2 rồi vào lại thì vẫn là số cũ.
    seq: { type: Number, default: null },
    sbd2: { type: String, default: null },
    certificate: { type: fileInfoSchema, default: null },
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

module.exports = mongoose.model('Candidate', candidateSchema);
