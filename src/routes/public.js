const express = require('express');
const controller = require('../controllers/public');
const { validateBody } = require('../middlewares/validate');
const {
  publicPostLimiter,
  publicGetLimiter,
} = require('../middlewares/rateLimit');
const { requireCaptcha } = require('../middlewares/captcha');
const schemas = require('../middlewares/schemas');

const router = express.Router();

router.use(publicPostLimiter, publicGetLimiter);

router.get('/config', controller.getConfig);
// Hai API trả thông tin thí sinh theo SBD đều qua captcha (nếu bật).
router.post(
  '/lookup',
  requireCaptcha,
  validateBody(schemas.sbdOnly),
  controller.lookup,
);
router.get('/certificates/:sbd', controller.downloadCertificate);
router.get('/handbook', controller.downloadHandbook);
router.post(
  '/registrations/check',
  requireCaptcha,
  validateBody(schemas.sbdOnly),
  controller.checkRegistration,
);
router.post(
  '/registrations',
  validateBody(schemas.registration),
  controller.submitRegistration,
);

module.exports = router;
