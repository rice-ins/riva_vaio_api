const express = require('express');
const controller = require('../controllers/admin');
const { validateBody } = require('../middlewares/validate');
const {
  xlsxUpload,
  certificatesUpload,
  handbookUpload,
  requireFile,
} = require('../middlewares/upload');
const schemas = require('../middlewares/schemas');

// Mọi route ở đây đã qua requireAdmin (xem routes/index.js).
const router = express.Router();

router.get('/stats', controller.stats);
// Chẩn đoán proxy: xem server nhận IP người dùng ra sao (chỉnh TRUST_PROXY).
router.get('/debug/client-ip', controller.clientIp);

router.get('/settings', controller.getSettings);
router.put(
  '/settings',
  validateBody(schemas.settings),
  controller.updateSettings,
);

router.post(
  '/candidates/import',
  xlsxUpload,
  requireFile,
  controller.importCandidates,
);
router.get('/candidates', controller.listCandidates);
router.get('/candidates/export', controller.exportCandidates);
router.patch(
  '/candidates/:id',
  validateBody(schemas.candidateUpdate),
  controller.updateCandidate,
);
router.delete('/candidates/:id', controller.deleteCandidate);

router.post('/round2/import', xlsxUpload, requireFile, controller.importRound2);

router.get('/registrations', controller.listRegistrations);
router.get('/registrations/export', controller.exportRegistrations);
router.post(
  '/registrations/approve',
  validateBody(schemas.approve),
  controller.approveRegistrations,
);
router.post(
  '/registrations/:id/reject',
  validateBody(schemas.reject),
  controller.rejectRegistration,
);

router.post(
  '/certificates',
  certificatesUpload,
  requireFile,
  controller.uploadCertificates,
);
router.get('/certificates/:candidateId', controller.downloadCertificate);
router.delete('/certificates/:candidateId', controller.deleteCertificate);

router.post(
  '/handbook',
  handbookUpload,
  requireFile,
  controller.uploadHandbook,
);
router.delete('/handbook', controller.deleteHandbook);

module.exports = router;
