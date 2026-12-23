const candidatesService = require('../services/candidates');
const importsService = require('../services/imports');
const editRequestsService = require('../services/editRequests');
const settingsService = require('../services/settings');
const filesService = require('../services/files');
const { parsePagination, parseBool } = require('../utils/query');
const { ok, sendStoredFile, sendXlsx } = require('./respond');

const today = () => new Date().toISOString().slice(0, 10);

// --- Tổng quan & cài đặt
const stats = async (req, res) => ok(res, await candidatesService.stats());

// IP mà giới hạn tần suất và captcha đang dùng (req.ip) so với chuỗi
// X-Forwarded-For nhận được. req.ip phải là IP thật của người gọi.
const clientIp = (req, res) =>
  ok(res, {
    ip: req.ip,
    forwardedFor: req.get('x-forwarded-for') || null,
    trustProxy: req.app.get('trust proxy'),
  });

const getSettings = async (req, res) => ok(res, await settingsService.get());

const updateSettings = async (req, res) =>
  ok(res, await settingsService.update(req.body));

// --- Thí sinh
const importCandidates = async (req, res) =>
  ok(
    res,
    await importsService.importRound1(req.file.buffer, {
      dryRun: parseBool(req.query.dryRun) === true,
    }),
  );

const importRound2 = async (req, res) =>
  ok(
    res,
    await importsService.importRound2(req.file.buffer, {
      dryRun: parseBool(req.query.dryRun) === true,
      replace: parseBool(req.query.replace) === true,
    }),
  );

const listCandidates = async (req, res) =>
  ok(res, await candidatesService.list(req.query, parsePagination(req.query)));

const exportCandidates = async (req, res) =>
  sendXlsx(
    res,
    await candidatesService.exportXlsx(req.query),
    `thi-sinh-vong-1_${today()}.xlsx`,
  );

const updateCandidate = async (req, res) =>
  ok(res, await candidatesService.update(req.params.id, req.body));

const deleteCandidate = async (req, res) =>
  ok(res, await candidatesService.remove(req.params.id));

// --- Yêu cầu chỉnh sửa thông tin
const listEditRequests = async (req, res) =>
  ok(
    res,
    await editRequestsService.list(req.query, parsePagination(req.query)),
  );

const approveEditRequest = async (req, res) =>
  ok(res, await editRequestsService.approve(req.params.id, req.admin));

const rejectEditRequest = async (req, res) =>
  ok(
    res,
    await editRequestsService.reject(req.params.id, req.body.reason, req.admin),
  );

// --- Chứng chỉ & sổ tay
const uploadCertificates = async (req, res) =>
  ok(res, await filesService.uploadCertificates(req.files, req.body.printed));

const downloadCertificate = async (req, res) =>
  sendStoredFile(
    res,
    await filesService.adminCertificate(req.params.candidateId),
  );

const deleteCertificate = async (req, res) =>
  ok(res, await filesService.deleteCertificate(req.params.candidateId));

const uploadHandbook = async (req, res) =>
  ok(res, await filesService.uploadHandbook(req.file));

const deleteHandbook = async (req, res) =>
  ok(res, await filesService.deleteHandbook());

module.exports = {
  stats,
  clientIp,
  getSettings,
  updateSettings,
  importCandidates,
  importRound2,
  listCandidates,
  exportCandidates,
  updateCandidate,
  deleteCandidate,
  listEditRequests,
  approveEditRequest,
  rejectEditRequest,
  uploadCertificates,
  downloadCertificate,
  deleteCertificate,
  uploadHandbook,
  deleteHandbook,
};
