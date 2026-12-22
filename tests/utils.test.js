const { test } = require('node:test');
const assert = require('node:assert/strict');
const { maskPhone, maskEmail, isMasked } = require('../src/utils/mask');
const { parseDobCell, isValidYmd, ymdToDmy } = require('../src/utils/date');
const { parsePagination } = require('../src/utils/query');

test('che số điện thoại và email', () => {
  assert.equal(maskPhone('0912345567'), '09•••••567');
  assert.equal(maskPhone('+84912345567'), '+8•••••••567');
  assert.equal(maskPhone('12345'), '•••••');
  assert.equal(maskPhone(''), '');
  assert.equal(maskPhone(null), '');
  assert.equal(maskEmail('nguyenvana@gmail.com'), 'ng•••@gmail.com');
  assert.equal(maskEmail('ab@x.vn'), 'a•••@x.vn');
  assert.equal(maskEmail('a@x.vn'), 'a•••@x.vn');
  assert.equal(maskEmail('khong-phai-email'), '•••');
  assert.equal(maskEmail(''), '');
  assert.ok(isMasked('09•••••567'));
  assert.ok(!isMasked('0912345567'));
});

test('đọc ngày sinh từ ô Excel', () => {
  assert.equal(parseDobCell('05/09/2014'), '2014-09-05');
  assert.equal(parseDobCell(' 5/9/2014 '), '2014-09-05');
  assert.equal(parseDobCell('05-09-2014'), '2014-09-05');
  assert.equal(parseDobCell('2014-09-05'), '2014-09-05');
  assert.equal(parseDobCell(new Date(Date.UTC(2014, 8, 5))), '2014-09-05');
  assert.equal(parseDobCell(''), '');
  assert.equal(parseDobCell(null), '');
  // Ngày không có thật / sai định dạng
  assert.equal(parseDobCell('31/02/2014'), null);
  assert.equal(parseDobCell('29/02/2015'), null);
  assert.equal(parseDobCell('29/02/2016'), '2016-02-29');
  assert.equal(parseDobCell('00/01/2014'), null);
  assert.equal(parseDobCell('01/13/2014'), null);
  assert.equal(parseDobCell('01/01/1800'), null);
  assert.equal(parseDobCell('01/01/2999'), null);
  assert.equal(parseDobCell('hôm qua'), null);
  assert.equal(parseDobCell(41887), null);
});

test('isValidYmd / ymdToDmy', () => {
  assert.ok(isValidYmd('2014-09-05'));
  assert.ok(!isValidYmd('2014-9-5'));
  assert.ok(!isValidYmd('2014-02-30'));
  assert.ok(!isValidYmd('05/09/2014'));
  assert.equal(ymdToDmy('2014-09-05'), '05/09/2014');
  assert.equal(ymdToDmy(''), '');
});

test('phân trang: mặc định 10, tối đa 100', () => {
  assert.deepEqual(parsePagination({}), { page: 1, limit: 10, skip: 0 });
  assert.deepEqual(parsePagination({ page: '3', limit: '20' }), {
    page: 3,
    limit: 20,
    skip: 40,
  });
  assert.equal(parsePagination({ limit: '5000' }).limit, 100);
  assert.equal(parsePagination({ page: '-2', limit: 'x' }).page, 1);
});

test('CLIENT_ORIGIN: bỏ khoảng trắng và dấu / cuối, hỗ trợ nhiều địa chỉ', () => {
  // eslint-disable-next-line global-require
  const { parseOrigins } = require('../src/configs');
  assert.deepEqual(
    parseOrigins(' https://riva-vaio.vercel.app/ ,https://x.example// '),
    ['https://riva-vaio.vercel.app', 'https://x.example'],
  );
  assert.deepEqual(parseOrigins('vaio.rivaglobal.vn/, http://localhost:3000'), [
    'https://vaio.rivaglobal.vn',
    'http://localhost:3000',
  ]);
  assert.equal(parseOrigins('https://a.app, *'), '*');
});
