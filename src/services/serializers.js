// Chuyển document Mongoose → kiểu dữ liệu trong docs/API.md.
const { INFO_FIELDS } = require('../constants');
const { maskPhone, maskEmail } = require('../utils/mask');

const fileInfo = (file) =>
  file
    ? { fileName: file.fileName, size: file.size, uploadedAt: file.uploadedAt }
    : null;

const pickInfo = (doc) =>
  Object.fromEntries(INFO_FIELDS.map((field) => [field, doc[field] ?? '']));

// SBD vòng 2 chỉ có nghĩa khi thí sinh đang ở danh sách vào vòng 2.
const sbd2Of = (doc) => (doc.round2Qualified && doc.sbd2) || null;

// Candidate cho admin.
const candidate = (doc) => ({
  id: String(doc._id),
  region: doc.region,
  sbd: doc.sbd,
  ...pickInfo(doc),
  round2Qualified: !!doc.round2Qualified,
  sbd2: sbd2Of(doc),
  certificate: fileInfo(doc.certificate),
  certificateStale: !!doc.certificateStale,
  createdAt: doc.createdAt,
  updatedAt: doc.updatedAt,
});

// EditRequest cho admin. doc.candidate phải được populate. Đang chờ thì so với
// thông tin hiện tại; đã xử lý thì so với thông tin tại lúc xử lý.
const editRequest = (doc) => {
  const current = doc.candidate;
  const original = pickInfo(doc.original || current || {});
  const requested = { ...original };
  INFO_FIELDS.forEach((field) => {
    if (doc.changes[field]) requested[field] = doc.changes[field];
  });
  return {
    id: String(doc._id),
    candidateId: current ? String(current._id) : null,
    sbd: current ? current.sbd : '',
    fullName: current ? current.fullName : original.fullName,
    original,
    requested,
    changedFields: INFO_FIELDS.filter(
      (field) => requested[field] !== original[field],
    ),
    status: doc.status,
    rejectReason: doc.rejectReason ?? null,
    handledAt: doc.handledAt ?? null,
    handledBy: doc.handledByEmail ?? null,
    createdAt: doc.createdAt,
  };
};

// Thông tin công khai: không bao giờ có phone / email đầy đủ.
const publicInfo = (doc) => ({
  fullName: doc.fullName,
  dob: doc.dob,
  grade: doc.grade,
  school: doc.school,
  province: doc.province,
  parentName: doc.parentName,
  phoneMasked: maskPhone(doc.phone),
  emailMasked: maskEmail(doc.email),
});

const publicEditRequest = (doc) =>
  doc
    ? {
        status: doc.status,
        rejectReason: doc.rejectReason ?? null,
        createdAt: doc.createdAt,
      }
    : null;

module.exports = {
  fileInfo,
  pickInfo,
  candidate,
  sbd2Of,
  editRequest,
  publicInfo,
  publicEditRequest,
};
