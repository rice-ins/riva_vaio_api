const express = require('express');
const authController = require('../controllers/auth');
const { requireAdmin } = require('../middlewares/auth');
const { validateBody } = require('../middlewares/validate');
const { loginLimiter } = require('../middlewares/rateLimit');
const schemas = require('../middlewares/schemas');
const publicRoutes = require('./public');
const adminRoutes = require('./admin');

const router = express.Router();

router.post(
  '/auths/login',
  loginLimiter,
  validateBody(schemas.login),
  authController.login,
);
router.get('/auths/verify', requireAdmin, authController.verify);
router.get('/me', requireAdmin, authController.me);

router.use('/public', publicRoutes);
router.use('/admin', requireAdmin, adminRoutes);

module.exports = router;
