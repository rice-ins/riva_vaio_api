const mongoose = require('mongoose');

// Thông tin một file đã upload. storedName là tên ngẫu nhiên do server sinh,
// storage là nơi file đang nằm (đĩa của server hoặc Cloudinary),
// fileName là tên gốc để hiển thị / đặt tên khi tải về.
const fileInfoSchema = new mongoose.Schema(
  {
    fileName: { type: String, required: true },
    storedName: { type: String, required: true },
    storage: {
      type: String,
      enum: ['local', 'cloudinary'],
      default: 'local',
    },
    size: { type: Number, required: true },
    uploadedAt: { type: Date, required: true },
  },
  { _id: false },
);

module.exports = fileInfoSchema;
