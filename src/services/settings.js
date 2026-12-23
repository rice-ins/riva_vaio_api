const config = require('../configs');
const { Setting, Candidate } = require('../models');
const { SETTINGS_ID } = require('../constants');
const { createError } = require('../errors');
const round2Service = require('./round2');
const serialize = require('./serializers');

const SWITCHES = [
  'lookupOpen',
  'round1ResultPublished',
  'certificateDownloadOpen',
];

// Lấy document cài đặt, tạo với giá trị mặc định nếu chưa có.
const getDoc = async () => {
  const existing = await Setting.findById(SETTINGS_ID);
  if (existing) return existing;
  try {
    return await Setting.create({ _id: SETTINGS_ID });
  } catch (err) {
    if (err.code === 11000) return Setting.findById(SETTINGS_ID);
    throw err;
  }
};

const hasIssuedSbd2 = async () =>
  !!(await Candidate.exists({ sbd2: { $type: 'string' } }));

// Mã chỉ khóa khi đã cấp SBD VÀ đang công bố kết quả (thí sinh thấy được SBD).
const toSettings = async (doc) => {
  const sbd2Issued = await hasIssuedSbd2();
  return {
    sbdPrefix: doc.sbdPrefix,
    sbdPrefixLocked: sbd2Issued && !!doc.round1ResultPublished,
    sbd2Issued,
    ...Object.fromEntries(SWITCHES.map((key) => [key, !!doc[key]])),
    handbook: serialize.fileInfo(doc.handbook),
  };
};

const toPublicConfig = (doc) => ({
  ...Object.fromEntries(SWITCHES.map((key) => [key, !!doc[key]])),
  handbook: serialize.fileInfo(doc.handbook),
  captcha: {
    enabled: config.captcha.enabled,
    siteKey: config.captcha.enabled ? config.captcha.siteKey : null,
  },
});

const get = async () => toSettings(await getDoc());

const update = async (body) => {
  const doc = await getDoc();
  const set = {};
  SWITCHES.forEach((key) => {
    if (typeof body[key] === 'boolean') set[key] = body[key];
  });

  if (body.sbdPrefix !== undefined && body.sbdPrefix !== doc.sbdPrefix) {
    // Điều kiện chưa công bố nằm ngay trong lệnh ghi nên không đổi được mã khi
    // người khác vừa bật công bố.
    const filter = { _id: SETTINGS_ID };
    if (await hasIssuedSbd2()) filter.round1ResultPublished = { $ne: true };
    const result = await Setting.updateOne(filter, {
      $set: { ...set, sbdPrefix: body.sbdPrefix },
    });
    if (!result.matchedCount) throw createError('SBD_PREFIX_LOCKED');
    // Mọi SBD đã cấp được thay theo mã mới; ai chưa có thì được cấp luôn.
    await round2Service.reissueSbd2();
  } else if (Object.keys(set).length) {
    await Setting.updateOne({ _id: SETTINGS_ID }, { $set: set });
  }
  return get();
};

module.exports = {
  getDoc,
  get,
  update,
  toSettings,
  toPublicConfig,
};
