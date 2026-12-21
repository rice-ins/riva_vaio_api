const mongoose = require('mongoose');
const { REGISTRATION_STATUS } = require('../constants');

const text = { type: String, default: '', trim: true };

// Đăng ký thi vòng 2: mỗi thí sinh tối đa một bản ghi (gửi lại sau khi bị
// từ chối là cập nhật chính bản ghi đó).
const registrationSchema = new mongoose.Schema(
  {
    candidate: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Candidate',
      required: true,
      unique: true,
    },
    sbd: { type: String, required: true, index: true }, // SBD vòng 1
    // Thông tin thí sinh gửi
    fullName: { type: String, required: true, trim: true },
    dob: text,
    grade: text,
    school: text,
    province: text,
    parentName: text,
    phone: text,
    email: text,
    status: {
      type: String,
      enum: Object.values(REGISTRATION_STATUS),
      default: REGISTRATION_STATUS.PENDING,
      index: true,
    },
    rejectReason: { type: String, default: null },
    // Ảnh chụp lúc duyệt
    seq: { type: Number, default: null },
    sbd2: { type: String, default: null },
    approvedAt: { type: Date, default: null },
    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admin',
      default: null,
    },
    approvedByEmail: { type: String, default: null },
  },
  { timestamps: true },
);

registrationSchema.index(
  { seq: 1 },
  { unique: true, partialFilterExpression: { seq: { $type: 'number' } } },
);
registrationSchema.index(
  { sbd2: 1 },
  { unique: true, partialFilterExpression: { sbd2: { $type: 'string' } } },
);

module.exports = mongoose.model('Registration', registrationSchema);
