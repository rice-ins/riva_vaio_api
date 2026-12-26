const mongoose = require('mongoose');
const { Candidate, EditRequest } = require('../models');
const { ROUND1_COLUMNS, UPLOAD_SUBDIR } = require('../constants');
const { createError } = require('../errors');
const { containsRegex, parseBool } = require('../utils/query');
const { normalizeSbd } = require('../utils/sbd');
const { ymdToDmy } = require('../utils/date');
const { buildWorkbookBuffer } = require('../utils/excel');
const storage = require('../utils/storage');
const round2Service = require('./round2');
const serialize = require('./serializers');

const buildFilter = (query) => {
  const filter = {};
  const search = containsRegex(query.search);
  if (search) {
    filter.$or = [
      { sbd: search },
      { sbd2: search },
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
  const certificateStale = parseBool(query.certificateStale);
  if (certificateStale !== undefined) {
    filter.certificateStale = certificateStale ? true : { $ne: true };
  }
  return filter;
};

const list = async (query, { page, limit, skip }) => {
  const filter = buildFilter(query);
  const [docs, total] = await Promise.all([
    Candidate.find(filter).sort({ sbd: 1 }).skip(skip).limit(limit).lean(),
    Candidate.countDocuments(filter),
  ]);
  return { items: docs.map(serialize.candidate), total, page, limit };
};

// Các cột của file xuất, theo đúng thứ tự trong file.
const EXPORT_COLUMNS = [
  ...ROUND1_COLUMNS.map(({ field, header }) => ({
    field,
    header,
    width: 20,
    value: (item) => (field === 'dob' ? ymdToDmy(item.dob) : item[field]),
  })),
  {
    field: 'round2Qualified',
    header: 'Vào vòng 2',
    value: (item) => (item.round2Qualified ? 'Có' : 'Không'),
  },
  {
    field: 'certificate',
    header: 'Chứng chỉ',
    value: (item) => (item.certificate ? 'Có' : 'Chưa có'),
  },
  { field: 'sbd2', header: 'SBD vòng 2', value: (item) => item.sbd2 || '' },
];

// `fields=email,phone`: chỉ xuất các cột được chọn (vẫn theo thứ tự của file).
// Không gửi, hoặc không có tên nào hợp lệ, thì xuất đủ cột.
const pickExportColumns = (fields) => {
  const wanted = new Set(
    []
      .concat(fields ?? [])
      .flatMap((value) => String(value).split(','))
      .map((value) => value.trim()),
  );
  const picked = EXPORT_COLUMNS.filter(({ field }) => wanted.has(field));
  return picked.length ? picked : EXPORT_COLUMNS;
};

const exportXlsx = async (query) => {
  const docs = await Candidate.find(buildFilter(query)).sort({ sbd: 1 }).lean();
  const items = docs.map(serialize.candidate);
  const columns = pickExportColumns(query.fields);
  const rows = items.map((item) => columns.map(({ value }) => value(item)));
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
  const changes = { ...body };

  if (changes.sbd !== undefined) {
    changes.sbd = normalizeSbd(changes.sbd);
    if (changes.sbd !== doc.sbd) {
      if (await Candidate.exists({ sbd: changes.sbd })) {
        throw createError('SBD_EXISTS');
      }
    }
  }
  const needsSbd2 = changes.round2Qualified === true && !doc.sbd2;
  if (needsSbd2) await round2Service.requirePrefix();
  doc.set(changes);
  try {
    await doc.save();
  } catch (err) {
    if (err.code === 11000) throw createError('SBD_EXISTS');
    throw err;
  }
  if (!needsSbd2) return serialize.candidate(doc);
  await round2Service.issueMissingSbd2();
  return serialize.candidate(await findById(id));
};

const remove = async (id) => {
  const doc = await findById(id);
  if (doc.round2Qualified) throw createError('CANDIDATE_QUALIFIED');
  await doc.deleteOne();
  await EditRequest.deleteMany({ candidate: doc._id });
  if (doc.certificate) {
    await storage.remove(UPLOAD_SUBDIR.CERTIFICATES, doc.certificate);
  }
  return { id: String(doc._id) };
};

const stats = async () => {
  const [
    candidates,
    round2Qualified,
    certificates,
    certificatesStale,
    byStatus,
  ] = await Promise.all([
    Candidate.countDocuments({}),
    Candidate.countDocuments({ round2Qualified: true }),
    Candidate.countDocuments({ certificate: { $ne: null } }),
    Candidate.countDocuments({ certificateStale: true }),
    EditRequest.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
  ]);
  const editRequests = { pending: 0, approved: 0, rejected: 0 };
  byStatus.forEach(({ _id, count }) => {
    editRequests[_id] = count;
  });
  return {
    candidates,
    round2Qualified,
    certificates,
    certificatesStale,
    editRequests,
  };
};

module.exports = {
  list,
  exportXlsx,
  findById,
  update,
  remove,
  stats,
};
