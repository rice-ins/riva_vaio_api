// Hoán vị Feistel trên miền 000001 … 999999.
// Bản chuyển từ certification/ma_chung_chi.py (permute / unpermute):
// hai nửa 3 chữ số, 8 vòng, hàm vòng = HMAC-SHA256, cycle-walking để bỏ số 0.
const crypto = require('crypto');

const HALF = 1000;
const DOMAIN = HALF * HALF;
const MAX_SEQ = DOMAIN - 1;
const ROUNDS = 8;
const HALF_BIG = BigInt(HALF);

const roundFn = (key, i, half) => {
  const digest = crypto
    .createHmac('sha256', key)
    .update(`${i}:${half}`)
    .digest();
  // 8 byte đầu, big-endian, mod 1000 (cần BigInt vì vượt 2^53).
  return Number(digest.readBigUInt64BE(0) % HALF_BIG);
};

const feistel = (x, key) => {
  let left = Math.floor(x / HALF);
  let right = x % HALF;
  for (let i = 0; i < ROUNDS; i += 1) {
    [left, right] = [right, (left + roundFn(key, i, right)) % HALF];
  }
  return left * HALF + right;
};

const feistelInverse = (y, key) => {
  let left = Math.floor(y / HALF);
  let right = y % HALF;
  for (let i = ROUNDS - 1; i >= 0; i -= 1) {
    [left, right] = [(right - roundFn(key, i, left) + HALF) % HALF, left];
  }
  return left * HALF + right;
};

const assertInDomain = (n, name) => {
  if (!Number.isInteger(n) || n < 1 || n > MAX_SEQ) {
    throw new RangeError(`${name} phải trong khoảng 1 … 999.999`);
  }
};

// seq ∈ [1, 999999] → số ∈ [1, 999999] (song ánh).
const permute = (seq, key) => {
  assertInDomain(seq, 'seq');
  let y = feistel(seq, key);
  while (y === 0) y = feistel(y, key);
  return y;
};

// Ngược của permute.
const unpermute = (value, key) => {
  assertInDomain(value, 'value');
  let x = feistelInverse(value, key);
  while (x === 0) x = feistelInverse(x, key);
  return x;
};

module.exports = { HALF, DOMAIN, MAX_SEQ, ROUNDS, permute, unpermute };
