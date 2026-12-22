const mongoose = require('mongoose');
const { EDIT_REQUEST_STATUS, INFO_FIELDS } = require('../constants');

// Các trường thông tin; trường không đổi thì không có trong `changes`.
const infoSchema = new mongoose.Schema(
  Object.fromEntries(
    INFO_FIELDS.map((field) => [field, { type: String, trim: true }]),
  ),
  { _id: false },
);

// Yêu cầu chỉnh sửa thông tin do thí sinh gửi từ trang tra cứu. Chỉ khi admin
// duyệt thì `changes` mới được ghi vào Candidate.
const editRequestSchema = new mongoose.Schema(
  {
    candidate: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Candidate',
      required: true,
      index: true,
    },
    changes: { type: infoSchema, required: true },
    // Ảnh chụp thông tin của thí sinh lúc admin xử lý (trước khi sửa).
    original: { type: infoSchema, default: null },
    status: {
      type: String,
      enum: Object.values(EDIT_REQUEST_STATUS),
      default: EDIT_REQUEST_STATUS.PENDING,
      index: true,
    },
    rejectReason: { type: String, default: null },
    handledAt: { type: Date, default: null },
    handledByEmail: { type: String, default: null },
  },
  { timestamps: true },
);

// Mỗi thí sinh có tối đa một yêu cầu đang chờ (chốt chặn khi gửi đồng thời).
editRequestSchema.index(
  { candidate: 1, status: 1 },
  {
    unique: true,
    partialFilterExpression: { status: EDIT_REQUEST_STATUS.PENDING },
  },
);

module.exports = mongoose.model('EditRequest', editRequestSchema);
