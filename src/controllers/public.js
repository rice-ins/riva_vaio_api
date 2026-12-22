const publicService = require('../services/public');
const filesService = require('../services/files');
const { ok, sendStoredFile } = require('./respond');

const getConfig = async (req, res) => ok(res, await publicService.getConfig());

const lookup = async (req, res) =>
  ok(res, await publicService.lookup(req.body.sbd));

const submitEditRequest = async (req, res) =>
  ok(res, await publicService.submitEditRequest(req.body));

const downloadCertificate = async (req, res) =>
  sendStoredFile(res, await filesService.publicCertificate(req.params.sbd));

const downloadHandbook = async (req, res) =>
  sendStoredFile(res, await filesService.handbook());

module.exports = {
  getConfig,
  lookup,
  submitEditRequest,
  downloadCertificate,
  downloadHandbook,
};
