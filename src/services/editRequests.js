// Yêu cầu chỉnh sửa thông tin: thí sinh gửi ở trang tra cứu, admin duyệt.
const mongoose = require('mongoose');
const { Candidate, EditRequest } = require('../models');
const { EDIT_REQUEST_STATUS, INFO_FIELDS } = require('../constants');
const { createError } = require('../errors');
const { containsRegex } = require('../utils/query');
const { isMasked } = require('../utils/mask');
const settingsService = require('./settings');
const candidatesService = require('./candidates');
const serialize = require('./serializers');

const { PENDING, APPROVED, REJECTED } = EDIT_REQUEST_STATUS;

// --- Thí sinh

// phone / email luôn được coi là có đổi khi thí sinh nhập: nếu trả NO_CHANGES
// khi số trùng với hồ sơ thì người lạ dò được số đầy đủ từ bản che.
const CONTACT_FIELDS = ['phone', 'email'];

const pickChanges = (candidate, body) => {
  const changes = {};
  INFO_FIELDS.forEach((field) => {
    const value = body[field];
    if (!value || isMasked(value)) return; // trống / bản che → giữ nguyên
    if (CONTACT_FIELDS.includes(field) || value !== candidate[field]) {
      changes[field] = value;
    }
  });
  return changes;
};

const submit = async (candidate, body) => {
  const settings = await settingsService.getDoc();
  if (!settings.lookupOpen) throw createError('LOOKUP_CLOSED');
  const changes = pickChanges(candidate, body);
  if (!Object.keys(changes).length) throw createError('NO_CHANGES');
  try {
    await EditRequest.create({ candidate: candidate._id, changes });
  } catch (err) {
    if (err.code === 11000) throw createError('EDIT_REQUEST_PENDING');
    throw err;
  }
  return { status: PENDING };
};

const latestOf = (candidateId) =>
  EditRequest.findOne({ candidate: candidateId }).sort({
    createdAt: -1,
    _id: -1,
  });

// --- Admin

const buildFilter = async (query) => {
  const filter = {};
  if (Object.values(EDIT_REQUEST_STATUS).includes(query.status)) {
    filter.status = query.status;
  }
  const search = containsRegex(query.search);
  if (search) {
    const ids = await Candidate.find({
      $or: [{ sbd: search }, { sbd2: search }, { fullName: search }],
    }).distinct('_id');
    filter.$or = [{ candidate: { $in: ids } }, { 'changes.fullName': search }];
  }
  return filter;
};

const list = async (query, { page, limit, skip }) => {
  const filter = await buildFilter(query);
  const [docs, total] = await Promise.all([
    EditRequest.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .populate('candidate'),
    EditRequest.countDocuments(filter),
  ]);
  return { items: docs.map(serialize.editRequest), total, page, limit };
};

// Chuyển pending → approved / rejected. Nguyên tử: chỉ một request thắng.
const claim = async (id, set, admin) => {
  if (!mongoose.isValidObjectId(id)) throw createError('INVALID_ID');
  const pending = await EditRequest.findById(id).populate('candidate');
  if (!pending) throw createError('EDIT_REQUEST_NOT_FOUND');
  if (!pending.candidate) throw createError('CANDIDATE_NOT_FOUND');
  const claimed = await EditRequest.findOneAndUpdate(
    { _id: id, status: PENDING },
    {
      $set: {
        ...set,
        original: serialize.pickInfo(pending.candidate),
        handledAt: new Date(),
        handledByEmail: admin.email,
      },
    },
    { returnDocument: 'after' },
  ).populate('candidate');
  if (!claimed) throw createError('INVALID_STATUS');
  return claimed;
};

const approve = async (id, admin) => {
  const doc = await claim(id, { status: APPROVED }, admin);
  let candidate;
  try {
    candidate = await candidatesService.update(
      doc.candidate._id,
      doc.toObject().changes,
    );
  } catch (err) {
    // Chưa sửa được thông tin → trả yêu cầu về hàng chờ để duyệt lại.
    await EditRequest.updateOne(
      { _id: doc._id, status: APPROVED },
      {
        $set: {
          status: PENDING,
          original: null,
          handledAt: null,
          handledByEmail: null,
        },
      },
    );
    throw err;
  }
  return { request: serialize.editRequest(doc), candidate };
};

const reject = async (id, reason, admin) =>
  serialize.editRequest(
    await claim(id, { status: REJECTED, rejectReason: reason }, admin),
  );

module.exports = { submit, latestOf, list, approve, reject };
