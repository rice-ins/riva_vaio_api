const config = require('../configs');
const { createError } = require('../errors');

const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const VERIFY_TIMEOUT_MS = 8000;
const MAX_TOKEN_LENGTH = 2048;

// Xác minh token Cloudflare Turnstile gửi kèm trong body (`captchaToken`).
// Đặt TRƯỚC validateBody vì schema bỏ các trường lạ. Khi CAPTCHA_ENABLED=false
// thì cho qua. Không gọi được Cloudflare thì từ chối (không mở cửa khi lỗi).
const requireCaptcha = async (req, res, next) => {
  if (!config.captcha.enabled) return next();

  const token = req.body?.captchaToken;
  if (typeof token !== 'string' || !token.trim()) {
    throw createError('CAPTCHA_REQUIRED');
  }
  if (token.length > MAX_TOKEN_LENGTH) throw createError('CAPTCHA_INVALID');

  let outcome;
  try {
    const response = await fetch(VERIFY_URL, {
      method: 'POST',
      body: new URLSearchParams({
        secret: config.captcha.secretKey,
        response: token,
        ...(req.ip ? { remoteip: req.ip } : {}),
      }),
      signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    outcome = await response.json();
  } catch (err) {
    throw createError('CAPTCHA_UNAVAILABLE');
  }
  if (!outcome?.success) throw createError('CAPTCHA_INVALID');
  return next();
};

module.exports = { requireCaptcha, VERIFY_URL };
