const mongoose = require('mongoose');
const fileInfoSchema = require('./fileInfo');
const { SETTINGS_ID } = require('../constants');

// Singleton: chỉ có một document với _id = SETTINGS_ID.
const settingSchema = new mongoose.Schema(
  {
    _id: { type: String, default: SETTINGS_ID },
    sbdPrefix: { type: String, default: '' },
    // Bật (nguyên tử) ngay trước khi cấp SBD vòng 2 đầu tiên; từ đó không
    // đổi được sbdPrefix.
    sbdPrefixLocked: { type: Boolean, default: false },
    lookupOpen: { type: Boolean, default: false },
    round1ResultPublished: { type: Boolean, default: false },
    registrationOpen: { type: Boolean, default: false },
    certificateDownloadOpen: { type: Boolean, default: false },
    handbook: { type: fileInfoSchema, default: null },
  },
  { timestamps: true },
);

module.exports = mongoose.model('Setting', settingSchema);
