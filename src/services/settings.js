const config = require('../configs');
const { Setting, Registration } = require('../models');
const { SETTINGS_ID } = require('../constants');
const { createError } = require('../errors');
const serialize = require('./serializers');

const SWITCHES = [
  'lookupOpen',
  'round1ResultPublished',
  'registrationOpen',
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
  !!(await Registration.exists({ sbd2: { $type: 'string' } }));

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
    // đổi mã chen vào giữa lúc đang duyệt (xem lockSbdPrefix).
    const result = await Setting.updateOne(
      { _id: SETTINGS_ID, sbdPrefixLocked: { $ne: true } },
      { $set: { ...set, sbdPrefix: body.sbdPrefix } },
    );
    if (!result.matchedCount) throw createError('SBD_PREFIX_LOCKED');
  } else if (Object.keys(set).length) {
    await Setting.updateOne({ _id: SETTINGS_ID }, { $set: set });
  }
  return get();
};

// Khóa mã SBD và trả về mã (nguyên tử). null nếu chưa đặt mã.
const lockSbdPrefix = async () => {
  const doc = await Setting.findOneAndUpdate(
    { _id: SETTINGS_ID, sbdPrefix: { $ne: '' } },
    { $set: { sbdPrefixLocked: true } },
    { returnDocument: 'after' },
  );
  return doc ? doc.sbdPrefix : null;
};

module.exports = {
  getDoc,
  get,
  update,
  lockSbdPrefix,
  toSettings,
  toPublicConfig,
};
