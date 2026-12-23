// Cấp SBD vòng 2 cho thí sinh được vào vòng 2.
const config = require('../configs');
const { Candidate, Counter, Setting } = require('../models');
const { SEQ_COUNTER_ID, SETTINGS_ID } = require('../constants');
const { createError } = require('../errors');
const { buildSbd2 } = require('../utils/sbd');
const { MAX_SEQ } = require('../utils/feistel');

const BATCH = 1000;

// Mã SBD hiện tại. Chưa đặt mã thì báo lỗi.
const requirePrefix = async () => {
  const doc = await Setting.findById(SETTINGS_ID, { sbdPrefix: 1 }).lean();
  if (!doc?.sbdPrefix) throw createError('SBD_PREFIX_REQUIRED');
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

// Lấy `count` seq cùng SBD tương ứng. Bỏ qua seq cho ra 6 chữ số bắt đầu bằng 0
// để số 0 không đứng ngay sau mã (dễ nhầm với chữ O, vd VAIO0…).
const takeSbd2s = async (prefix, count) => {
  const taken = [];
  while (taken.length < count) {
    const need = count - taken.length;
    const first = await reserveSeqs(need);
    for (let seq = first; seq < first + need; seq += 1) {
      const sbd2 = buildSbd2(config.sbdSecret, prefix, seq);
      if (sbd2[prefix.length] !== '0') taken.push({ seq, sbd2 });
    }
  }
  return taken;
};

// Thu lại SBD không đúng dạng hiện hành: khác mã đang dùng, hoặc 6 chữ số bắt
// đầu bằng 0. CHỈ gọi khi chưa công bố kết quả (chưa thí sinh nào thấy SBD).
const clearOutdatedSbd2 = async (prefix) => {
  await Candidate.updateMany(
    { sbd2: { $type: 'string', $not: new RegExp(`^${prefix}[1-9]\\d{5}$`) } },
    { $set: { seq: null, sbd2: null } },
  );
};

// Cấp SBD cho MỌI thí sinh được vào vòng 2 mà chưa có. Gọi lại bao nhiêu lần
// cũng được: điều kiện `sbd2: null` nằm trong lệnh ghi nên SBD đã cấp không bị
// thay. Hai lần chạy song song chỉ có thể bỏ phí vài seq, không trùng.
const issueMissingSbd2 = async () => {
  const docs = await Candidate.find(
    { round2Qualified: true, sbd2: null },
    { _id: 1 },
  )
    .sort({ sbd: 1 })
    .lean();
  if (!docs.length) return 0;

  const prefix = await requirePrefix();
  const sbd2s = await takeSbd2s(prefix, docs.length);
  let issued = 0;
  for (let i = 0; i < docs.length; i += BATCH) {
    const result = await Candidate.bulkWrite(
      docs.slice(i, i + BATCH).map((doc, index) => ({
        updateOne: {
          filter: { _id: doc._id, sbd2: null },
          update: { $set: sbd2s[i + index] },
        },
      })),
      { ordered: false },
    );
    issued += result.modifiedCount;
  }

  // Admin đổi mã đúng lúc đang cấp: số vừa ghi mang mã cũ, cấp lại theo mã mới.
  const current = await requirePrefix();
  if (current === prefix) return issued;
  await clearOutdatedSbd2(current);
  return issueMissingSbd2();
};

// Cấp lại SBD sai dạng hiện hành rồi cấp cho người chưa có.
const reissueSbd2 = async () => {
  await clearOutdatedSbd2(await requirePrefix());
  return issueMissingSbd2();
};

module.exports = { requirePrefix, issueMissingSbd2, reissueSbd2 };
