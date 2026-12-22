// Nơi DUY NHẤT đọc process.env.
const path = require('path');
require('dotenv').config({ quiet: true });

const { env } = process;
const NODE_ENV = env.NODE_ENV || 'development';
const isProduction = NODE_ENV === 'production';
const isTest = NODE_ENV === 'test';

const DEV_DEFAULTS = {
  JWT_SECRET: 'insecure-dev-jwt-secret-do-not-use-in-production',
  SBD_SECRET: 'insecure-dev-sbd-secret-do-not-use-in-production',
};

const secret = (name) => {
  if (env[name]) return env[name];
  if (isProduction) {
    throw new Error(`Thiếu biến môi trường ${name} (bắt buộc ở production)`);
  }
  if (!isTest) {
    // eslint-disable-next-line no-console
    console.warn(
      `[config] CẢNH BÁO: chưa đặt ${name}, đang dùng giá trị dev KHÔNG AN TOÀN.`,
    );
  }
  return DEV_DEFAULTS[name];
};

const toInt = (value, fallback) => {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

const parseTrustProxy = (value) => {
  const v = (value || '').trim();
  if (!v || v === 'false') return false;
  if (v === 'true') return true;
  if (/^\d+$/.test(v)) return Number(v);
  return v;
};

// Trình duyệt gửi Origin dạng "https://ten-mien" (có giao thức, không có dấu /
// cuối). Chuẩn hóa để ghi "https://x.vn/" hay "x.vn" trong CLIENT_ORIGIN vẫn
// khớp; thiếu giao thức thì coi là https.
const normalizeOrigin = (raw) => {
  const origin = raw.trim().replace(/\/+$/, '');
  if (!origin || origin === '*' || origin.includes('://')) return origin;
  return `https://${origin}`;
};

const parseOrigins = (value) => {
  const list = (value || 'http://localhost:3000')
    .split(',')
    .map(normalizeOrigin)
    .filter(Boolean);
  return list.includes('*') ? '*' : list;
};

// Nơi lưu chứng chỉ và sổ tay: 'local' (đĩa của server) hoặc 'cloudinary'.
const storage = {
  driver: (env.STORAGE_DRIVER || 'local').trim().toLowerCase(),
  cloudinary: {
    cloudName: env.CLOUDINARY_CLOUD_NAME || '',
    apiKey: env.CLOUDINARY_API_KEY || '',
    apiSecret: env.CLOUDINARY_API_SECRET || '',
    folder: (env.CLOUDINARY_FOLDER || 'vaio').replace(/^\/+|\/+$/g, ''),
  },
};
if (!['local', 'cloudinary'].includes(storage.driver)) {
  throw new Error("STORAGE_DRIVER phải là 'local' hoặc 'cloudinary'");
}
if (
  storage.driver === 'cloudinary' &&
  !(
    storage.cloudinary.cloudName &&
    storage.cloudinary.apiKey &&
    storage.cloudinary.apiSecret
  )
) {
  throw new Error(
    'STORAGE_DRIVER=cloudinary cần CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY và CLOUDINARY_API_SECRET',
  );
}

// Captcha (Cloudflare Turnstile) cho tra cứu và kiểm tra SBD khi đăng ký.
const captcha = {
  enabled: (env.CAPTCHA_ENABLED || '').trim().toLowerCase() === 'true',
  siteKey: env.CAPTCHA_SITE_KEY || '',
  secretKey: env.CAPTCHA_SECRET_KEY || '',
};
if (captcha.enabled && !(captcha.siteKey && captcha.secretKey)) {
  throw new Error(
    'CAPTCHA_ENABLED=true cần CAPTCHA_SITE_KEY và CAPTCHA_SECRET_KEY',
  );
}
if (!captcha.enabled && isProduction) {
  // eslint-disable-next-line no-console
  console.warn(
    '[config] CẢNH BÁO: CAPTCHA_ENABLED chưa bật, tra cứu chỉ được bảo vệ bằng giới hạn tần suất.',
  );
}

module.exports = {
  NODE_ENV,
  isProduction,
  isTest,
  port: toInt(env.PORT, 8000),
  mongoUri: env.MONGO_URI || 'mongodb://127.0.0.1:27017/vaio_dev',
  jwtSecret: secret('JWT_SECRET'),
  jwtExpiresIn: env.JWT_EXPIRES_IN || '12h',
  sbdSecret: secret('SBD_SECRET'),
  clientOrigins: parseOrigins(env.CLIENT_ORIGIN),
  parseOrigins,
  uploadDir: path.resolve(env.UPLOAD_DIR || './uploads'),
  storage,
  captcha,
  trustProxy: parseTrustProxy(env.TRUST_PROXY),
  rateLimit: {
    windowMs: toInt(env.RATE_LIMIT_WINDOW_MS, 60 * 1000),
    publicPostMax: toInt(env.RATE_LIMIT_PUBLIC_POST_MAX, 30),
    publicGetMax: toInt(env.RATE_LIMIT_PUBLIC_GET_MAX, 120),
    loginWindowMs: toInt(env.RATE_LIMIT_LOGIN_WINDOW_MS, 15 * 60 * 1000),
    loginMax: toInt(env.RATE_LIMIT_LOGIN_MAX, 10),
  },
};
