const crypto = require('crypto');
const { permute, unpermute } = require('./feistel');
const { SBD_PREFIX_REGEX } = require('../constants');

// Chuẩn hóa SBD: bỏ mọi khoảng trắng, chữ in hoa.
const normalizeSbd = (raw) =>
  String(raw ?? '')
    .normalize('NFC')
    .replace(/\s+/g, '')
    .toUpperCase();

// Khóa hoán vị của một mã SBD = HMAC-SHA256(SBD_SECRET, "sbd-v2:" + prefix).
const sbdKey = (secret, prefix) =>
  crypto.createHmac('sha256', secret).update(`sbd-v2:${prefix}`).digest();

const assertPrefix = (prefix) => {
  if (!SBD_PREFIX_REGEX.test(prefix)) {
    throw new RangeError('Mã SBD phải gồm 1–6 ký tự chữ in hoa hoặc số');
  }
};

// vd buildSbd2(secret, 'VA', 1) → 'VA' + 6 chữ số.
const buildSbd2 = (secret, prefix, seq) => {
  assertPrefix(prefix);
  const value = permute(seq, sbdKey(secret, prefix));
  return `${prefix}${String(value).padStart(6, '0')}`;
};

// Lấy lại seq từ SBD vòng 2 (để đối soát).
const decodeSbd2 = (secret, prefix, sbd2) => {
  assertPrefix(prefix);
  const code = normalizeSbd(sbd2);
  const digits = code.slice(prefix.length);
  if (!code.startsWith(prefix) || !/^\d{6}$/.test(digits)) {
    throw new RangeError('Sai định dạng SBD vòng 2');
  }
  return unpermute(Number(digits), sbdKey(secret, prefix));
};

module.exports = { normalizeSbd, sbdKey, buildSbd2, decodeSbd2 };
