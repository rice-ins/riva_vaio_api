// Captcha bật: Cloudflare được thay bằng fetch giả, không gọi ra ngoài.
process.env.CAPTCHA_ENABLED = 'true';
process.env.CAPTCHA_SITE_KEY = 'site-key';
process.env.CAPTCHA_SECRET_KEY = 'secret-key';

const { test, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { startDb, stopDb } = require('./helpers');
const { VERIFY_URL } = require('../src/middlewares/captcha');
const app = require('../src/app');

const API = '/api/v1';
const realFetch = global.fetch;
const calls = [];

// outcome: object Cloudflare trả về, hoặc Error để giả lập mất mạng.
const fakeCloudflare = (outcome) => {
  calls.length = 0;
  global.fetch = async (url, options) => {
    calls.push({ url: String(url), body: options.body });
    if (outcome instanceof Error) throw outcome;
    return Response.json(outcome);
  };
};

before(startDb);
after(stopDb);
afterEach(() => {
  global.fetch = realFetch;
});

test('config công khai trả site key, không trả secret key', async () => {
  const res = await request(app).get(`${API}/public/config`);
  assert.deepEqual(res.body.result.captcha, {
    enabled: true,
    siteKey: 'site-key',
  });
  assert.doesNotMatch(JSON.stringify(res.body), /secret-key/);
});

for (const path of ['/public/lookup', '/public/registrations/check']) {
  test(`${path}: thiếu token → 400 CAPTCHA_REQUIRED, không gọi Cloudflare`, async () => {
    fakeCloudflare({ success: true });
    const res = await request(app)
      .post(API + path)
      .send({ sbd: 'HN001' });
    assert.equal(res.status, 400);
    assert.equal(res.body.errorCode, 'CAPTCHA_REQUIRED');
    assert.equal(calls.length, 0);
  });

  test(`${path}: token sai → 400 CAPTCHA_INVALID`, async () => {
    fakeCloudflare({
      success: false,
      'error-codes': ['invalid-input-response'],
    });
    const res = await request(app)
      .post(API + path)
      .send({ sbd: 'HN001', captchaToken: 'bad' });
    assert.equal(res.status, 400);
    assert.equal(res.body.errorCode, 'CAPTCHA_INVALID');
  });

  test(`${path}: token đúng → đi tiếp vào nghiệp vụ`, async () => {
    fakeCloudflare({ success: true });
    const res = await request(app)
      .post(API + path)
      .send({ sbd: 'HN001', captchaToken: 'good-token' });
    // Qua captcha rồi mới tới lỗi nghiệp vụ (tra cứu đang đóng / không có SBD).
    assert.ok(
      ['LOOKUP_CLOSED', 'CANDIDATE_NOT_FOUND'].includes(res.body.errorCode),
      res.body.errorCode,
    );
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, VERIFY_URL);
    assert.equal(calls[0].body.get('secret'), 'secret-key');
    assert.equal(calls[0].body.get('response'), 'good-token');
  });
}

test('không gọi được Cloudflare → 503 CAPTCHA_UNAVAILABLE (không cho qua)', async () => {
  fakeCloudflare(new Error('network down'));
  const res = await request(app)
    .post(`${API}/public/lookup`)
    .send({ sbd: 'HN001', captchaToken: 'x' });
  assert.equal(res.status, 503);
  assert.equal(res.body.errorCode, 'CAPTCHA_UNAVAILABLE');
});

test('token quá dài bị từ chối mà không gọi Cloudflare', async () => {
  fakeCloudflare({ success: true });
  const res = await request(app)
    .post(`${API}/public/lookup`)
    .send({ sbd: 'HN001', captchaToken: 'a'.repeat(3000) });
  assert.equal(res.body.errorCode, 'CAPTCHA_INVALID');
  assert.equal(calls.length, 0);
});

test('gửi đăng ký không cần captcha', async () => {
  fakeCloudflare({ success: true });
  const res = await request(app).post(`${API}/public/registrations`).send({});
  assert.equal(res.body.errorCode, 'VALIDATION_ERROR');
  assert.equal(calls.length, 0);
});
