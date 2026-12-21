const mongoose = require('mongoose');
const { Candidate, Registration } = require('../models');
const {
  ROUND1_COLUMNS,
  REGISTRATION_STATUS_LABEL,
  UPLOAD_SUBDIR,
} = require('../constants');
const { createError } = require('../errors');
const { containsRegex, parseBool } = require('../utils/query');
const { normalizeSbd } = require('../utils/sbd');
const { ymdToDmy } = require('../utils/date');
const { buildWorkbookBuffer } = require('../utils/excel');
const storage = require('../utils/storage');
const serialize = require('./serializers');

const buildFilter = (query) => {
  const filter = {};
  const search = containsRegex(query.search);
  if (search) {
    filter.$or = [
      { sbd: search },
      { fullName: search },
      { school: search },
      { phone: search },
    ];
  }
  if (query.region) filter.region = String(query.region).trim();
  const qualified = parseBool(query.round2Qualified);
  if (qualified !== undefined) filter.round2Qualified = qualified;
  const hasCertificate = parseBool(query.hasCertificate);
  if (hasCertificate !== undefined) {
    filter.certificate = hasCertificate ? { $ne: null } : null;
  }
  return filter;
};

// candidateId (chuỗi) → document Registration
const registrationsByCandidate = async (candidates) => {
  const registrations = await Registration.find(
    { candidate: { $in: candidates.map((c) => c._id) } },
    { candidate: 1, status: 1, sbd2: 1 },
  ).lean();
  return new Map(registrations.map((r) => [String(r.candidate), r]));
};

const withRegistrations = async (candidates) => {
  const map = await registrationsByCandidate(candidates);
  return candidates.map((c) => serialize.candidate(c, map.get(String(c._id))));
};

const list = async (query, { page, limit, skip }) => {
  const filter = buildFilter(query);
  const [docs, total] = await Promise.all([
    Candidate.find(filter).sort({ sbd: 1 }).skip(skip).limit(limit).lean(),
    Candidate.countDocuments(filter),
  ]);
  return { items: await withRegistrations(docs), total, page, limit };
};

const exportXlsx = async (query) => {
  const docs = await Candidate.find(buildFilter(query)).sort({ sbd: 1 }).lean();
  const items = await withRegistrations(docs);
  const columns = [
    ...ROUND1_COLUMNS.map(({ header }) => ({ header, width: 20 })),
    { header: 'Vào vòng 2' },
    { header: 'Chứng chỉ' },
    { header: 'Trạng thái đăng ký' },
    { header: 'SBD vòng 2' },
  ];
  const rows = items.map((item) => [
    ...ROUND1_COLUMNS.map(({ field }) =>
      field === 'dob' ? ymdToDmy(item.dob) : item[field],
    ),
    item.round2Qualified ? 'Có' : 'Không',
    item.certificate ? 'Có' : 'Chưa có',
    item.registration
      ? REGISTRATION_STATUS_LABEL[item.registration.status]
      : '',
    item.registration?.sbd2 || '',
  ]);
  return buildWorkbookBuffer('Thí sinh', columns, rows);
};

const findById = async (id) => {
  if (!mongoose.isValidObjectId(id)) throw createError('INVALID_ID');
  const doc = await Candidate.findById(id);
  if (!doc) throw createError('NOT_FOUND', 'Không tìm thấy thí sinh');
  return doc;
};

const update = async (id, body) => {
  const doc = await findById(id);
  const registration = await Registration.findOne({ candidate: doc._id });
  const changes = { ...body };

  if (changes.sbd !== undefined) {
    changes.sbd = normalizeSbd(changes.sbd);
    if (changes.sbd !== doc.sbd) {
      // SBD vòng 1 đã được ghi vào đăng ký → không cho đổi nữa.
      if (registration) throw createError('CANDIDATE_HAS_REGISTRATION');
      if (await Candidate.exists({ sbd: changes.sbd })) {
        throw createError('SBD_EXISTS');
      }
    }
  }
  doc.set(changes);
  try {
    await doc.save();
  } catch (err) {
    if (err.code === 11000) throw createError('SBD_EXISTS');
    throw err;
  }
  return serialize.candidate(doc, registration);
};

// Candidate kèm tóm tắt đăng ký (như trong danh sách admin).
const toCandidate = async (doc) =>
  serialize.candidate(doc, await Registration.findOne({ candidate: doc._id }));

const remove = async (id) => {
  const doc = await findById(id);
  if (await Registration.exists({ candidate: doc._id })) {
    throw createError('CANDIDATE_HAS_REGISTRATION');
  }
  await doc.deleteOne();
  if (doc.certificate) {
    await storage.remove(UPLOAD_SUBDIR.CERTIFICATES, doc.certificate);
  }
  return { id: String(doc._id) };
};

const stats = async () => {
  const [candidates, round2Qualified, certificates, byStatus] =
    await Promise.all([
      Candidate.countDocuments({}),
      Candidate.countDocuments({ round2Qualified: true }),
      Candidate.countDocuments({ certificate: { $ne: null } }),
      Registration.aggregate([
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
    ]);
  const registrations = { pending: 0, approved: 0, rejected: 0 };
  byStatus.forEach(({ _id, count }) => {
    registrations[_id] = count;
  });
  return { candidates, round2Qualified, certificates, registrations };
};

module.exports = {
  list,
  exportXlsx,
  findById,
  toCandidate,
  update,
  remove,
  stats,
};
