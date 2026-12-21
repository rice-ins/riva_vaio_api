const authService = require('../services/auth');
const { createError } = require('../errors');

// Yêu cầu `Authorization: Bearer <accessToken>`; gắn req.admin.
const requireAdmin = async (req, res, next) => {
  const [scheme, token] = (req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) throw createError('UNAUTHORIZED');
  req.admin = await authService.authenticate(token);
  next();
};

module.exports = { requireAdmin };
