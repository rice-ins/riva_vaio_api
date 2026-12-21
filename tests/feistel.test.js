const { test } = require('node:test');
const assert = require('node:assert/strict');
const { permute, unpermute, MAX_SEQ, DOMAIN } = require('../src/utils/feistel');
const {
  sbdKey,
  buildSbd2,
  decodeSbd2,
  normalizeSbd,
} = require('../src/utils/sbd');

const SECRET = 'test-vector-secret';

test('song ánh trên TOÀN BỘ miền 1…999999, giải mã ngược đúng', () => {
  const key = sbdKey(SECRET, 'VA');
  const seen = new Uint8Array(DOMAIN);
  let count = 0;
  for (let seq = 1; seq <= MAX_SEQ; seq += 1) {
    const value = permute(seq, key);
    assert.ok(value >= 1 && value <= MAX_SEQ, `ra ngoài miền: ${value}`);
    assert.equal(seen[value], 0, `trùng giá trị ${value}`);
    seen[value] = 1;
    count += 1;
    if (seq % 997 === 0 || seq === 1 || seq === MAX_SEQ) {
      assert.equal(unpermute(value, key), seq);
    }
  }
  assert.equal(count, MAX_SEQ);
  assert.equal(seen[0], 0);
});

test('unpermute là nghịch đảo của permute (cả hai chiều)', () => {
  const key = sbdKey(SECRET, 'X1');
  for (let n = 1; n <= MAX_SEQ; n += 7919) {
    assert.equal(unpermute(permute(n, key), key), n);
    assert.equal(permute(unpermute(n, key), key), n);
  }
});

// Giá trị mong đợi lấy từ bản Python tham khảo
// (certification/ma_chung_chi.py: permute / unpermute) với
// key = HMAC-SHA256(b'test-vector-secret', 'sbd-v2:' + prefix).
test('khớp vector kiểm thử của bản Python tham khảo', () => {
  const seqs = [1, 2, 3, 10, 1000, 123456, 999998, 999999];
  const vectors = {
    VA: {
      key: '644aaf2a2883dbfd6f51be9e9fbb056b54d9b38e469ad9c803b29010d6430ed8',
      out: [501178, 888919, 778181, 531724, 394010, 74403, 964877, 836291],
      inverse: [839240, 486224], // unpermute(1), unpermute(999999)
    },
    VAIO26: {
      key: 'aa9d07814fcef8d9c7cf87168bb3271d5c512874e44c40a71c9823e05b01ed7f',
      out: [121422, 287152, 779820, 447524, 330525, 928614, 137745, 415309],
      inverse: [92240, 479693],
    },
  };
  Object.entries(vectors).forEach(([prefix, vector]) => {
    const key = sbdKey(SECRET, prefix);
    assert.equal(key.toString('hex'), vector.key);
    assert.deepEqual(
      seqs.map((seq) => permute(seq, key)),
      vector.out,
    );
    assert.deepEqual(
      [unpermute(1, key), unpermute(999999, key)],
      vector.inverse,
    );
  });
});

test('SBD vòng 2: mã + đúng 6 chữ số trong 000001–999999', () => {
  assert.equal(buildSbd2(SECRET, 'VA', 1), 'VA501178');
  assert.equal(buildSbd2(SECRET, 'VA', 123456), 'VA074403'); // có số 0 đầu
  assert.equal(buildSbd2(SECRET, 'VAIO26', 1), 'VAIO26121422');
  for (let seq = 1; seq <= 5000; seq += 1) {
    const sbd2 = buildSbd2(SECRET, 'K9', seq);
    assert.match(sbd2, /^K9\d{6}$/);
    assert.notEqual(sbd2, 'K9000000');
    assert.equal(decodeSbd2(SECRET, 'K9', sbd2), seq);
  }
  assert.equal(decodeSbd2(SECRET, 'VA', ' va 501178 '), 1);
});

test('mã khác nhau cho hoán vị khác nhau', () => {
  const a = sbdKey(SECRET, 'A');
  const b = sbdKey(SECRET, 'B');
  let same = 0;
  for (let seq = 1; seq <= 1000; seq += 1) {
    if (permute(seq, a) === permute(seq, b)) same += 1;
  }
  assert.ok(same < 5, `quá nhiều giá trị trùng: ${same}`);
  assert.notEqual(
    sbdKey('secret-1', 'A').toString('hex'),
    sbdKey('secret-2', 'A').toString('hex'),
  );
});

test('từ chối đầu vào ngoài miền / mã sai', () => {
  const key = sbdKey(SECRET, 'VA');
  [0, -1, 1000000, 1.5, NaN, '1'].forEach((bad) => {
    assert.throws(() => permute(bad, key), RangeError);
    assert.throws(() => unpermute(bad, key), RangeError);
  });
  ['', 'va', 'TOOLONG', 'A-1'].forEach((prefix) => {
    assert.throws(() => buildSbd2(SECRET, prefix, 1), RangeError);
  });
  assert.throws(() => decodeSbd2(SECRET, 'VA', 'XX501178'), RangeError);
  assert.throws(() => decodeSbd2(SECRET, 'VA', 'VA50117'), RangeError);
});

test('normalizeSbd bỏ khoảng trắng và viết hoa', () => {
  assert.equal(normalizeSbd('  hn 00 01\t'), 'HN0001');
  assert.equal(normalizeSbd(12345), '12345');
  assert.equal(normalizeSbd(null), '');
});
