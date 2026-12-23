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

const toSettings = async (doc) => ({
  sbdPrefix: doc.sbdPrefix,
  sbdPrefixLocked: doc.sbdPrefixLocked || (await hasIssuedSbd2()),
  ...Object.fromEntries(SWITCHES.map((key) => [key, !!doc[key]])),
  handbook: serialize.fileInfo(doc.handbook),
});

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
    if (await hasIssuedSbd2()) throw createError('SBD_PREFIX_LOCKED');
    // Điều kiện sbdPrefixLocked ≠ true nằm ngay trong lệnh ghi nên không thể
    // đổi mã chen vào giữa lúc đang cấp SBD (xem services/round2.js).
    const result = await Setting.updateOne(
      { _id: SETTINGS_ID, sbdPrefixLocked: { $ne: true } },
      { $set: { ...set, sbdPrefix: body.sbdPrefix } },
    );
    if (!result.matchedCount) throw createError('SBD_PREFIX_LOCKED');
    // Thí sinh đã vào vòng 2 từ khi chưa có mã thì được cấp SBD ngay.
    await round2Service.issueMissingSbd2();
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
