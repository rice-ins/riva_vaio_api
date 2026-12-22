const { Candidate } = require('../models');
const { UPLOAD_SUBDIR } = require('../constants');
const { createError } = require('../errors');
const { normalizeSbd } = require('../utils/sbd');
const storage = require('../utils/storage');
const settingsService = require('./settings');
const editRequestsService = require('./editRequests');
const serialize = require('./serializers');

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
  const editRequest = await editRequestsService.latestOf(candidate._id);
  const published = settings.round1ResultPublished;
  return {
    sbd: candidate.sbd,
    ...serialize.publicInfo(candidate),
    region: candidate.region,
    round2Qualified: published ? !!candidate.round2Qualified : null,
    // Chưa công bố thì cũng không trả SBD vòng 2 (có SBD nghĩa là đã đạt).
    sbd2: published ? serialize.sbd2Of(candidate) : null,
    certificateAvailable:
      settings.certificateDownloadOpen && hasCertificateFile(candidate),
    editRequest: serialize.publicEditRequest(editRequest),
  };
};

const submitEditRequest = async (body) =>
  editRequestsService.submit(await findCandidate(body.sbd), body);

module.exports = { getConfig, findCandidate, lookup, submitEditRequest };
