const { Candidate, Registration } = require('../models');
const { REGISTRATION_STATUS, UPLOAD_SUBDIR } = require('../constants');
const { createError } = require('../errors');
const { normalizeSbd } = require('../utils/sbd');
const { isMasked } = require('../utils/mask');
const storage = require('../utils/storage');
const settingsService = require('./settings');
const serialize = require('./serializers');

const { PENDING, APPROVED, REJECTED } = REGISTRATION_STATUS;

const getConfig = async () =>
  settingsService.toPublicConfig(await settingsService.getDoc());

const findCandidate = async (rawSbd) => {
  const sbd = normalizeSbd(rawSbd);
  const candidate = sbd ? await Candidate.findOne({ sbd }) : null;
  if (!candidate) throw createError('CANDIDATE_NOT_FOUND');
  return candidate;
};

const hasCertificateFile = (candidate) =>
  storage.exists(UPLOAD_SUBDIR.CERTIFICATES, candidate.certificate);

const lookup = async (rawSbd) => {
  const settings = await settingsService.getDoc();
  if (!settings.lookupOpen) throw createError('LOOKUP_CLOSED');
  const candidate = await findCandidate(rawSbd);
  const registration = await Registration.findOne({ candidate: candidate._id });
  return {
    sbd: candidate.sbd,
    fullName: candidate.fullName,
    dob: candidate.dob,
    grade: candidate.grade,
    school: candidate.school,
    province: candidate.province,
    region: candidate.region,
    round2Qualified: settings.round1ResultPublished
      ? !!candidate.round2Qualified
      : null,
    certificateAvailable:
      settings.certificateDownloadOpen && hasCertificateFile(candidate),
    registration: serialize.publicRegistrationStatus(registration),
  };
};

// Lý do KHÔNG được gửi đăng ký lúc này (null = được gửi). Thứ tự ưu tiên:
// chưa công bố kết quả → đã có đăng ký pending/approved → đăng ký đang đóng
// → không đạt vòng 1.
const ineligibleReason = (settings, candidate, registration) => {
  if (!settings.round1ResultPublished) return 'REGISTRATION_CLOSED';
  if (registration?.status === PENDING) return 'ALREADY_PENDING';
  if (registration?.status === APPROVED) return 'ALREADY_APPROVED';
  if (!settings.registrationOpen) return 'REGISTRATION_CLOSED';
  if (!candidate.round2Qualified) return 'NOT_QUALIFIED';
  return null;
};

const checkRegistration = async (rawSbd) => {
  const candidate = await findCandidate(rawSbd);
  const [settings, registration] = await Promise.all([
    settingsService.getDoc(),
    Registration.findOne({ candidate: candidate._id }),
  ]);
  const reason = ineligibleReason(settings, candidate, registration);
  return {
    eligible: reason === null,
    reason,
    candidate: { sbd: candidate.sbd, ...serialize.publicInfo(candidate) },
    registration: registration
      ? {
          ...serialize.publicRegistrationStatus(registration),
          ...serialize.publicInfo(registration),
          updatedAt: registration.updatedAt,
        }
      : null,
  };
};

const submitRegistration = async (body) => {
  const candidate = await findCandidate(body.sbd);
  const [settings, existing] = await Promise.all([
    settingsService.getDoc(),
    Registration.findOne({ candidate: candidate._id }),
  ]);
  const reason = ineligibleReason(settings, candidate, existing);
  if (reason) throw createError(reason);

  // phone / email trống (hoặc vẫn là bản che) → giữ giá trị gốc.
  const keep = (value, original) =>
    !value || isMasked(value) ? original : value;
  const data = {
    sbd: candidate.sbd,
    fullName: body.fullName,
    dob: body.dob,
    grade: body.grade,
    school: body.school,
    province: body.province,
    parentName: body.parentName,
    phone: keep(body.phone, candidate.phone),
    email: keep(body.email, candidate.email),
    status: PENDING,
    rejectReason: null,
  };

  if (existing) {
    // Gửi lại sau khi bị từ chối; điều kiện status chặn hai lần gửi đồng thời.
    const updated = await Registration.findOneAndUpdate(
      { _id: existing._id, status: REJECTED },
      { $set: data },
    );
    if (!updated) throw createError('ALREADY_PENDING');
  } else {
    try {
      await Registration.create({ ...data, candidate: candidate._id });
    } catch (err) {
      if (err.code === 11000) throw createError('ALREADY_PENDING');
      throw err;
    }
  }
  return { status: PENDING };
};

module.exports = {
  getConfig,
  findCandidate,
  lookup,
  checkRegistration,
  submitRegistration,
};
