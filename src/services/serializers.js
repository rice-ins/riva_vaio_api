// Chuyển document Mongoose → kiểu dữ liệu trong docs/API.md.
const { INFO_FIELDS } = require('../constants');
const { maskPhone, maskEmail } = require('../utils/mask');

const fileInfo = (file) =>
  file
    ? { fileName: file.fileName, size: file.size, uploadedAt: file.uploadedAt }
    : null;

const pickInfo = (doc) =>
  Object.fromEntries(INFO_FIELDS.map((field) => [field, doc[field] ?? '']));

// Candidate cho admin. registration (nếu truyền) là document Registration.
const candidate = (doc, registration) => ({
  id: String(doc._id),
  region: doc.region,
  sbd: doc.sbd,
  ...pickInfo(doc),
  round2Qualified: !!doc.round2Qualified,
  certificate: fileInfo(doc.certificate),
  registration: registration
    ? {
        id: String(registration._id),
        status: registration.status,
        sbd2: registration.sbd2 ?? null,
      }
    : null,
  createdAt: doc.createdAt,
  updatedAt: doc.updatedAt,
});

// Registration cho admin. doc.candidate phải được populate.
const registration = (doc) => {
  const submitted = pickInfo(doc);
  const populated = doc.candidate && doc.candidate._id ? doc.candidate : null;
  const original = populated ? pickInfo(populated) : null;
  return {
    id: String(doc._id),
    candidateId: String(populated ? populated._id : doc.candidate),
    sbd: doc.sbd,
    ...submitted,
    original,
    changedFields: original
      ? INFO_FIELDS.filter((field) => submitted[field] !== original[field])
      : [],
    status: doc.status,
    rejectReason: doc.rejectReason ?? null,
    seq: doc.seq ?? null,
    sbd2: doc.sbd2 ?? null,
    approvedAt: doc.approvedAt ?? null,
    approvedBy: doc.approvedByEmail ?? null,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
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

const publicRegistrationStatus = (doc) =>
  doc
    ? {
        status: doc.status,
        sbd2: doc.sbd2 ?? null,
        rejectReason: doc.rejectReason ?? null,
      }
    : null;

module.exports = {
  fileInfo,
  pickInfo,
  candidate,
  registration,
  publicInfo,
  publicRegistrationStatus,
};
