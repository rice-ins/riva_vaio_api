const { rateLimit } = require('express-rate-limit');
const config = require('../configs');
const { createError } = require('../errors');

const limiter = (windowMs, limit, options = {}) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res, next) => next(createError('TOO_MANY_REQUESTS')),
    ...options,
  });

const { windowMs, publicPostMax, publicGetMax, loginWindowMs, loginMax } =
  config.rateLimit;

// Mỗi nhóm có bộ đếm riêng theo IP.
const publicPostLimiter = limiter(windowMs, publicPostMax, {
  skip: (req) => req.method !== 'POST',
});
const publicGetLimiter = limiter(windowMs, publicGetMax, {
  skip: (req) => req.method === 'POST',
});
const loginLimiter = limiter(loginWindowMs, loginMax);

module.exports = { publicPostLimiter, publicGetLimiter, loginLimiter };
