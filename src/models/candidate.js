const mongoose = require('mongoose');
const fileInfoSchema = require('./fileInfo');

const text = { type: String, default: '', trim: true };

// Thí sinh vòng 1. Giữ nguyên thông tin gốc đã import; thông tin thí sinh
// sửa khi đăng ký nằm ở Registration.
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
    certificate: { type: fileInfoSchema, default: null },
  },
  { timestamps: true },
);

module.exports = mongoose.model('Candidate', candidateSchema);
