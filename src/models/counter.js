const mongoose = require('mongoose');

// Bộ đếm tăng dần (dùng cho seq của SBD vòng 2).
const counterSchema = new mongoose.Schema({
  _id: { type: String },
  value: { type: Number, default: 0 },
});

module.exports = mongoose.model('Counter', counterSchema);
