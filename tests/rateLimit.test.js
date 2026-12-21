process.env.RATE_LIMIT_PUBLIC_POST_MAX = '3';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { startDb, stopDb } = require('./helpers');
const app = require('../src/app');

before(startDb);
after(stopDb);

test('POST công khai bị giới hạn theo IP, GET không bị tính chung', async () => {
  for (let i = 0; i < 3; i += 1) {
    const res = await request(app)
      .post('/api/v1/public/lookup')
      .send({ sbd: 'X' });
    assert.equal(res.status, 403); // tra cứu đang đóng, chưa bị chặn
  }
  const blocked = await request(app)
    .post('/api/v1/public/registrations/check')
    .send({ sbd: 'X' });
  assert.equal(blocked.status, 429);
  assert.deepEqual(
    { status: blocked.body.status, errorCode: blocked.body.errorCode },
    { status: 0, errorCode: 'TOO_MANY_REQUESTS' },
  );
  const config = await request(app).get('/api/v1/public/config');
  assert.equal(config.status, 200);
});
