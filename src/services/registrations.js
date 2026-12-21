const mongoose = require('mongoose');
const config = require('../configs');
const { Registration, Counter } = require('../models');
const {
  REGISTRATION_STATUS,
  REGISTRATION_STATUS_LABEL,
  SEQ_COUNTER_ID,
} = require('../constants');
const { createError } = require('../errors');
const { containsRegex } = require('../utils/query');
const { buildSbd2 } = require('../utils/sbd');
const { MAX_SEQ } = require('../utils/feistel');
const { ymdToDmy, formatDateTime } = require('../utils/date');
const { buildWorkbookBuffer } = require('../utils/excel');
const settingsService = require('./settings');
const serialize = require('./serializers');

const { PENDING, APPROVED, REJECTED } = REGISTRATION_STATUS;

// Đăng ký đã "giữ chỗ" (status = approved) nhưng chưa có seq quá lâu nghĩa là
// tiến trình duyệt trước đó chết giữa chừng → lần duyệt sau cấp bù.
const STALE_CLAIM_MS = 60 * 1000;

const buildFilter = (query) => {
  const filter = {};
  if (Object.values(REGISTRATION_STATUS).includes(query.status)) {
    filter.status = query.status;
  }
  const search = containsRegex(query.search);
  if (search) {
    filter.$or = [{ sbd: search }, { sbd2: search }, { fullName: search }];
  }
  return filter;
};

const list = async (query, { page, limit, skip }) => {
  const filter = buildFilter(query);
  const [docs, total] = await Promise.all([
    Registration.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .populate('candidate'),
    Registration.countDocuments(filter),
  ]);
  return { items: docs.map(serialize.registration), total, page, limit };
};

const FIELD_LABEL = {
  fullName: 'Họ tên',
  dob: 'Ngày sinh',
  grade: 'Khối',
  school: 'Trường',
  province: 'Tỉnh/TP',
  parentName: 'Phụ huynh',
  phone: 'Số điện thoại',
  email: 'Email',
};

const exportXlsx = async (query) => {
  const docs = await Registration.find(buildFilter(query))
    .sort({ seq: 1, createdAt: 1 })
    .populate('candidate');
  const columns = [
    { header: 'SBD vòng 1' },
    { header: 'SBD vòng 2' },
    { header: 'Trạng thái' },
    { header: 'Khu vực' },
    { header: 'Họ tên', width: 26 },
    { header: 'Ngày sinh' },
    { header: 'Khối', width: 10 },
    { header: 'Trường', width: 30 },
    { header: 'Tỉnh/TP' },
    { header: 'Phụ huynh', width: 26 },
    { header: 'Số điện thoại' },
    { header: 'Email', width: 28 },
    { header: 'Thông tin đã sửa', width: 28 },
    { header: 'Lý do từ chối', width: 28 },
    { header: 'Thời điểm đăng ký' },
    { header: 'Thời điểm duyệt' },
    { header: 'Người duyệt', width: 24 },
  ];
  const rows = docs.map((doc) => {
    const item = serialize.registration(doc);
    return [
      item.sbd,
      item.sbd2 || '',
      REGISTRATION_STATUS_LABEL[item.status],
      doc.candidate?.region || '',
      item.fullName,
      ymdToDmy(item.dob),
      item.grade,
      item.school,
      item.province,
      item.parentName,
      item.phone,
      item.email,
      item.changedFields.map((field) => FIELD_LABEL[field]).join(', '),
      item.rejectReason || '',
      formatDateTime(item.createdAt),
      formatDateTime(item.approvedAt),
      item.approvedBy || '',
    ];
  });
  return buildWorkbookBuffer('Đăng ký vòng 2', columns, rows);
};

// Lấy seq kế tiếp (nguyên tử trên một document).
const nextSeq = async () => {
  await Counter.updateOne(
    { _id: SEQ_COUNTER_ID },
    { $setOnInsert: { value: 0 } },
    { upsert: true },
  ).catch((err) => {
    if (err.code !== 11000) throw err; // hai upsert đồng thời: đã có là được
  });
  const counter = await Counter.findOneAndUpdate(
    { _id: SEQ_COUNTER_ID, value: { $lt: MAX_SEQ } },
    { $inc: { value: 1 } },
    { returnDocument: 'after' },
  );
  if (!counter) throw createError('SBD_EXHAUSTED');
  return counter.value;
};

// Cấp seq + sbd2 cho một đăng ký ĐÃ được giữ chỗ (status = approved, seq = null).
const issueSbd2 = async (registrationId, prefix) => {
  const seq = await nextSeq();
  const sbd2 = buildSbd2(config.sbdSecret, prefix, seq);
  return Registration.findOneAndUpdate(
    { _id: registrationId, status: APPROVED, seq: null },
    { $set: { seq, sbd2 } },
    { returnDocument: 'after' },
  );
};

// Duyệt một đăng ký, an toàn khi chạy song song mà không cần transaction:
//   1. Giữ chỗ nguyên tử: pending → approved. Chỉ MỘT request thắng, nên một
//      đăng ký không bao giờ được duyệt hai lần.
//   2. Chỉ request thắng mới lấy seq kế tiếp ($inc nguyên tử) → không trùng,
//      và không hao seq cho request thua → không có lỗ trong dãy seq.
//   3. Ghi seq + sbd2. Unique index trên seq / sbd2 là chốt chặn cuối.
// Trả về document sau khi duyệt, hoặc null nếu đăng ký không còn pending.
const approveOne = async (id, admin) => {
  const claimed = await Registration.findOneAndUpdate(
    { _id: id, status: PENDING },
    {
      $set: {
        status: APPROVED,
        rejectReason: null,
        approvedAt: new Date(),
        approvedBy: admin._id,
        approvedByEmail: admin.email,
      },
    },
    { returnDocument: 'after' },
  );
  if (!claimed) return null;

  try {
    const prefix = await settingsService.lockSbdPrefix();
    if (!prefix) throw createError('SBD_PREFIX_REQUIRED');
    return await issueSbd2(claimed._id, prefix);
  } catch (err) {
    // Chưa cấp được SBD → trả đăng ký về pending để duyệt lại.
    await Registration.updateOne(
      { _id: claimed._id, status: APPROVED, seq: null },
      {
        $set: {
          status: PENDING,
          approvedAt: null,
          approvedBy: null,
          approvedByEmail: null,
        },
      },
    );
    throw err;
  }
};

// Cấp bù SBD cho đăng ký bị kẹt (tiến trình chết giữa bước 1 và bước 3).
const finishStaleApprovals = async () => {
  const stale = await Registration.find(
    {
      status: APPROVED,
      seq: null,
      approvedAt: { $lt: new Date(Date.now() - STALE_CLAIM_MS) },
    },
    { _id: 1 },
  ).sort({ approvedAt: 1 });
  if (!stale.length) return;
  const prefix = await settingsService.lockSbdPrefix();
  if (!prefix) return;
  for (const doc of stale) await issueSbd2(doc._id, prefix);
};

const approve = async (ids, admin) => {
  const settings = await settingsService.getDoc();
  if (!settings.sbdPrefix) throw createError('SBD_PREFIX_REQUIRED');
  await finishStaleApprovals();

  const approved = [];
  const skipped = [];
  const seen = new Set();
  // Tuần tự theo đúng thứ tự admin gửi → seq tăng theo thứ tự đó.
  for (const id of ids) {
    if (!seen.has(id)) {
      seen.add(id);
      if (!mongoose.isValidObjectId(id)) {
        skipped.push({ id, reason: 'NOT_FOUND' });
      } else {
        const doc = await approveOne(id, admin);
        if (doc) {
          approved.push({ id: String(doc._id), sbd: doc.sbd, sbd2: doc.sbd2 });
        } else {
          const exists = await Registration.exists({ _id: id });
          skipped.push({ id, reason: exists ? 'INVALID_STATUS' : 'NOT_FOUND' });
        }
      }
    }
  }
  return { approved, skipped };
};

const reject = async (id, reason) => {
  if (!mongoose.isValidObjectId(id)) throw createError('INVALID_ID');
  const doc = await Registration.findOneAndUpdate(
    { _id: id, status: PENDING },
    { $set: { status: REJECTED, rejectReason: reason } },
    { returnDocument: 'after' },
  ).populate('candidate');
  if (doc) return serialize.registration(doc);
  if (await Registration.exists({ _id: id })) {
    throw createError(
      'INVALID_STATUS',
      'Chỉ từ chối được đăng ký đang chờ duyệt',
    );
  }
  throw createError('REGISTRATION_NOT_FOUND');
};

module.exports = { list, exportXlsx, approve, reject };
