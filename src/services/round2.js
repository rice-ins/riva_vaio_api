// Cấp SBD vòng 2 cho thí sinh được vào vòng 2.
const config = require('../configs');
const { Candidate, Counter, Setting } = require('../models');
const { SEQ_COUNTER_ID, SETTINGS_ID } = require('../constants');
const { createError } = require('../errors');
const { buildSbd2 } = require('../utils/sbd');
const { MAX_SEQ } = require('../utils/feistel');

const BATCH = 1000;

const requirePrefix = async () => {
  const doc = await Setting.findById(SETTINGS_ID, { sbdPrefix: 1 }).lean();
  if (!doc?.sbdPrefix) throw createError('SBD_PREFIX_REQUIRED');
};

// Khóa mã SBD và trả về mã (nguyên tử). Chưa đặt mã thì báo lỗi.
const lockSbdPrefix = async () => {
  const doc = await Setting.findOneAndUpdate(
    { _id: SETTINGS_ID, sbdPrefix: { $nin: ['', null] } },
    { $set: { sbdPrefixLocked: true } },
    { returnDocument: 'after' },
  );
  if (!doc) throw createError('SBD_PREFIX_REQUIRED');
  return doc.sbdPrefix;
};

// Giữ `count` seq liên tiếp (nguyên tử), trả về seq đầu tiên.
const reserveSeqs = async (count) => {
  await Counter.updateOne(
    { _id: SEQ_COUNTER_ID },
    { $setOnInsert: { value: 0 } },
    { upsert: true },
  ).catch((err) => {
    if (err.code !== 11000) throw err; // hai upsert đồng thời: đã có là được
  });
  const counter = await Counter.findOneAndUpdate(
    { _id: SEQ_COUNTER_ID, value: { $lte: MAX_SEQ - count } },
    { $inc: { value: count } },
    { returnDocument: 'after' },
  );
  if (!counter) throw createError('SBD_EXHAUSTED');
  return counter.value - count + 1;
};

// Cấp SBD cho MỌI thí sinh được vào vòng 2 mà chưa có. Gọi lại bao nhiêu lần
// cũng được: điều kiện `sbd2: null` nằm trong lệnh ghi nên SBD đã cấp không bao
// giờ bị thay. Hai lần chạy song song chỉ có thể bỏ phí vài seq, không trùng.
const issueMissingSbd2 = async () => {
  const docs = await Candidate.find(
    { round2Qualified: true, sbd2: null },
    { _id: 1 },
  )
    .sort({ sbd: 1 })
    .lean();
  if (!docs.length) return 0;

  const prefix = await lockSbdPrefix();
  const first = await reserveSeqs(docs.length);
  let issued = 0;
  for (let i = 0; i < docs.length; i += BATCH) {
    const result = await Candidate.bulkWrite(
      docs.slice(i, i + BATCH).map((doc, index) => {
        const seq = first + i + index;
        return {
          updateOne: {
            filter: { _id: doc._id, sbd2: null },
            update: {
              $set: { seq, sbd2: buildSbd2(config.sbdSecret, prefix, seq) },
            },
          },
        };
      }),
      { ordered: false },
    );
    issued += result.modifiedCount;
  }
  return issued;
};

module.exports = { requirePrefix, issueMissingSbd2 };
