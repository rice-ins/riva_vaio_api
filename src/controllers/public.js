const publicService = require('../services/public');
const filesService = require('../services/files');
const { ok, sendStoredFile } = require('./respond');

const getConfig = async (req, res) => ok(res, await publicService.getConfig());

const lookup = async (req, res) =>
  ok(res, await publicService.lookup(req.body.sbd));

const checkRegistration = async (req, res) =>
  ok(res, await publicService.checkRegistration(req.body.sbd));

const submitRegistration = async (req, res) =>
  ok(res, await publicService.submitRegistration(req.body));

const downloadCertificate = async (req, res) =>
  sendStoredFile(res, await filesService.publicCertificate(req.params.sbd));

const downloadHandbook = async (req, res) =>
  sendStoredFile(res, await filesService.handbook());

module.exports = {
  getConfig,
  lookup,
  checkRegistration,
  submitRegistration,
  downloadCertificate,
  downloadHandbook,
};
