const mongoose = require('mongoose');

const text = { type: String, default: '', trim: true };

// CHỈ CÒN ĐỂ CHUYỂN DỮ LIỆU CŨ (services/migrations.js). Trước đây thí sinh phải
// đăng ký và được duyệt mới có SBD vòng 2; giờ SBD nằm ở Candidate.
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
      enum: ['pending', 'approved', 'rejected'],
      default: 'pending',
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
    migratedAt: { type: Date, default: null },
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
