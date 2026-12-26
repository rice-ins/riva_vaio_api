// Test tích hợp toàn bộ luồng nghiệp vụ. Các test chạy tuần tự và dùng chung
// một DB trong bộ nhớ, nên thứ tự test có ý nghĩa.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const {
  startDb,
  stopDb,
  xlsx,
  readXlsx,
  pdf,
  binary,
  filesIn,
  ROUND1_HEADER,
} = require('./helpers');
const app = require('../src/app');
const {
  Admin,
  Candidate,
  Counter,
  EditRequest,
  Registration,
} = require('../src/models');
const migrations = require('../src/services/migrations');
const authService = require('../src/services/auth');
const { buildSbd2, decodeSbd2 } = require('../src/utils/sbd');

const API = '/api/v1';
const SECRET = 'test-vector-secret';
const ADMIN = { email: 'admin@vaio.test', password: 'mat-khau-123' };

let token;
const auth = (req) => req.set('Authorization', `Bearer ${token}`);
const get = (path) => auth(request(app).get(API + path));
const post = (path) => auth(request(app).post(API + path));
const put = (path) => auth(request(app).put(API + path));
const patch = (path) => auth(request(app).patch(API + path));
const del = (path) => auth(request(app).delete(API + path));
const pub = (path, body) =>
  request(app).post(`${API}/public${path}`).send(body);

const setSettings = async (body) => {
  const res = await put('/admin/settings').send(body);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.result;
};

const importFile = (path, rows) =>
  xlsx(rows).then((buffer) =>
    post(path).attach('file', buffer, 'danh-sach.xlsx'),
  );

const assertError = (res, code, errorCode) => {
  assert.equal(res.status, code, JSON.stringify(res.body));
  assert.equal(res.body.status, 0);
  assert.equal(res.body.code, code);
  assert.equal(res.body.errorCode, errorCode);
  assert.equal(typeof res.body.message, 'string');
  assert.ok(res.body.message.length > 0);
};

const PHONE = '0912345567';
const EMAIL = 'nguyenvana@gmail.com';

// 12 thí sinh: T001 … T012
const candidateRow = (i) => [
  i <= 6 ? 'Miền Bắc' : 'Miền Nam',
  `T${String(i).padStart(3, '0')}`,
  `Thí Sinh ${i}`,
  '05/09/2014',
  5,
  'Trường Tiểu học Lê Quý Đôn',
  'Hà Nội',
  `Phụ Huynh ${i}`,
  PHONE,
  EMAIL,
];

const findIn = async (path, sbd) => {
  const res = await get(`${path}?search=${sbd}&limit=100`);
  return res.body.result.items.find((item) => item.sbd === sbd);
};
const candidateOf = (sbd) => findIn('/admin/candidates', sbd);
// Yêu cầu chỉnh sửa mới nhất của thí sinh (danh sách sắp theo mới nhất).
const requestOf = (sbd) => findIn('/admin/edit-requests', sbd);

before(async () => {
  await startDb();
  await Admin.create({
    email: ADMIN.email,
    name: 'Quản trị',
    passwordHash: await authService.hashPassword(ADMIN.password),
  });
});
after(stopDb);

// ---------------------------------------------------------------- auth

test('đăng nhập, verify, me', async () => {
  let res = await request(app)
    .post(`${API}/auths/login`)
    .send({ email: ADMIN.email, password: 'sai-mat-khau' });
  assertError(res, 401, 'INVALID_CREDENTIALS');

  res = await request(app)
    .post(`${API}/auths/login`)
    .send({ email: 'khong-co@vaio.test', password: 'x' });
  assertError(res, 401, 'INVALID_CREDENTIALS');

  res = await request(app).post(`${API}/auths/login`).send({ email: 'abc' });
  assertError(res, 400, 'VALIDATION_ERROR');
  assert.ok(res.body.errors.some((e) => e.field === 'password'));

  res = await request(app)
    .post(`${API}/auths/login`)
    .send({ email: ' Admin@VAIO.test ', password: ADMIN.password });
  assert.equal(res.status, 200);
  assert.equal(res.body.status, 1);
  token = res.body.result.accessToken;
  assert.ok(token);

  res = await get('/auths/verify');
  assert.deepEqual(res.body, { status: 1, result: { valid: true } });

  res = await get('/me');
  assert.equal(res.body.result.email, ADMIN.email);
  assert.equal(res.body.result.name, 'Quản trị');
  assert.ok(res.body.result.id);
  assert.equal(res.body.result.passwordHash, undefined);
});

test('route admin trả 401 khi thiếu / sai token', async () => {
  const routes = [
    ['get', '/auths/verify'],
    ['get', '/me'],
    ['get', '/admin/stats'],
    ['get', '/admin/debug/client-ip'],
    ['get', '/admin/settings'],
    ['put', '/admin/settings'],
    ['post', '/admin/candidates/import'],
    ['get', '/admin/candidates'],
    ['get', '/admin/candidates/export'],
    ['patch', '/admin/candidates/000000000000000000000000'],
    ['delete', '/admin/candidates/000000000000000000000000'],
    ['post', '/admin/round2/import'],
    ['get', '/admin/edit-requests'],
    ['post', '/admin/edit-requests/000000000000000000000000/approve'],
    ['post', '/admin/edit-requests/000000000000000000000000/reject'],
    ['post', '/admin/certificates'],
    ['get', '/admin/certificates/000000000000000000000000'],
    ['delete', '/admin/certificates/000000000000000000000000'],
    ['post', '/admin/handbook'],
    ['delete', '/admin/handbook'],
  ];
  for (const [method, path] of routes) {
    assertError(await request(app)[method](API + path), 401, 'UNAUTHORIZED');
    assertError(
      await request(app)
        [method](API + path)
        .set('Authorization', 'Bearer khong-hop-le'),
      401,
      'UNAUTHORIZED',
    );
  }
});

test('admin: chẩn đoán IP trả req.ip và X-Forwarded-For', async () => {
  const res = await request(app)
    .get(`${API}/admin/debug/client-ip`)
    .set('Authorization', `Bearer ${token}`)
    .set('X-Forwarded-For', '203.0.113.7');
  assert.equal(res.status, 200);
  assert.equal(res.body.result.forwardedFor, '203.0.113.7');
  assert.equal(typeof res.body.result.ip, 'string');
  // Test chạy với TRUST_PROXY mặc định (false): không tin header giả mạo.
  assert.notEqual(res.body.result.ip, '203.0.113.7');
});

test('đường dẫn không tồn tại → 404, JSON hỏng → 400', async () => {
  assertError(await request(app).get(`${API}/khong-co`), 404, 'NOT_FOUND');
  const res = await request(app)
    .post(`${API}/public/lookup`)
    .set('Content-Type', 'application/json')
    .send('{"sbd":');
  assertError(res, 400, 'VALIDATION_ERROR');
});

// ---------------------------------------------------------------- import vòng 1

test('import vòng 1: dry run không ghi, import thật ghi', async () => {
  const rows = [ROUND1_HEADER];
  for (let i = 1; i <= 12; i += 1) rows.push(candidateRow(i));

  let res = await importFile('/admin/candidates/import?dryRun=true', rows);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(res.body.result, {
    dryRun: true,
    total: 12,
    toInsert: 12,
    toUpdate: 0,
    errors: [],
  });
  assert.equal(await Candidate.countDocuments(), 0);

  res = await importFile('/admin/candidates/import?dryRun=false', rows);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.result.toInsert, 12);
  assert.equal(await Candidate.countDocuments(), 12);

  const doc = await Candidate.findOne({ sbd: 'T001' }).lean();
  assert.equal(doc.fullName, 'Thí Sinh 1');
  assert.equal(doc.dob, '2014-09-05');
  assert.equal(doc.grade, '5');
  assert.equal(doc.phone, PHONE);
  assert.equal(doc.round2Qualified, false);
  assert.equal(doc.certificate, null);
});

test('import vòng 1: tiêu đề lệch hoa thường / khoảng trắng, ô số, ô ngày', async () => {
  const header = ROUND1_HEADER.map((h) => `  ${h.toUpperCase()}  `);
  header[6] = 'tỉnh / tp  (đk)';
  const res = await importFile('/admin/candidates/import', [
    header.reverse(), // thứ tự cột không quan trọng
    [
      'So@Example.COM',
      912345678, // số điện thoại bị Excel bỏ số 0 đầu
      'Phụ Huynh Số',
      'Đà Nẵng',
      'Trường THCS Nguyễn Du',
      '6',
      new Date(Date.UTC(2013, 0, 31)), // ô kiểu ngày
      '  Thí Sinh Số  ',
      20260001, // SBD là ô số
      'Miền Trung',
    ],
    ['', '0087654321', '', '', '', '', '', 'Số Không Đầu', ' n 002 ', ''],
  ]);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.result.toInsert, 2);

  const a = await Candidate.findOne({ sbd: '20260001' }).lean();
  assert.equal(a.fullName, 'Thí Sinh Số');
  assert.equal(a.dob, '2013-01-31');
  assert.equal(a.phone, '0912345678');
  assert.equal(a.email, 'so@example.com');
  assert.equal(a.province, 'Đà Nẵng');
  assert.equal(a.region, 'Miền Trung');

  const b = await Candidate.findOne({ sbd: 'N002' }).lean();
  assert.equal(b.phone, '0087654321'); // ô chữ giữ nguyên số 0 đầu
  assert.equal(b.dob, '');

  await Candidate.deleteMany({ sbd: { $in: ['20260001', 'N002'] } });
});

test('import vòng 1: lỗi dòng → không ghi gì, vẫn trả result', async () => {
  const rows = [
    ROUND1_HEADER,
    candidateRow(50),
    ['', '', 'Thiếu SBD', '', '', '', '', '', '', ''],
    ['', 'T051', '', '', '', '', '', '', '', ''],
    ['', 'T052', 'Sai Ngày', '31/02/2014', '', '', '', '', '', ''],
    ['', ' t050 ', 'Trùng SBD', '', '', '', '', '', '', ''],
    [],
    ['', 'T053', 'Sai Ngày 2', 'abc', '', '', '', '', '', ''],
  ];
  const dry = await importFile('/admin/candidates/import?dryRun=true', rows);
  assert.equal(dry.status, 200);
  assert.equal(dry.body.result.total, 6); // bỏ qua dòng trống
  assert.equal(dry.body.result.toInsert, 1);
  assert.deepEqual(
    dry.body.result.errors.map((e) => [e.row, e.sbd]),
    [
      [3, ''],
      [4, 'T051'],
      [5, 'T052'],
      [6, 'T050'],
      [8, 'T053'],
    ],
  );
  assert.match(dry.body.result.errors[3].message, /trùng với dòng 2/);
  dry.body.result.errors.forEach((e) => assert.ok(e.message));

  const real = await importFile('/admin/candidates/import?dryRun=false', rows);
  assertError(real, 400, 'IMPORT_HAS_ERRORS');
  assert.equal(real.body.result.errors.length, 5);
  assert.equal(real.body.result.dryRun, false);
  assert.equal(await Candidate.countDocuments({ sbd: 'T050' }), 0);
  assert.equal(await Candidate.countDocuments(), 12);
});

test('import vòng 1: file sai định dạng / thiếu cột / thiếu file', async () => {
  let res = await post('/admin/candidates/import').attach(
    'file',
    Buffer.from('không phải excel'),
    'a.xlsx',
  );
  assertError(res, 400, 'INVALID_FILE');

  res = await importFile('/admin/candidates/import', [
    ['SBD', 'Họ tên'],
    ['T900', 'A'],
  ]);
  assertError(res, 400, 'INVALID_FILE');
  assert.match(res.body.message, /Ngày sinh/);

  res = await post('/admin/candidates/import');
  assertError(res, 400, 'FILE_REQUIRED');

  res = await post('/admin/candidates/import').attach(
    'sai-ten-truong',
    await xlsx([ROUND1_HEADER]),
    'a.xlsx',
  );
  assertError(res, 400, 'UPLOAD_ERROR');
  assert.equal(await Candidate.countDocuments(), 12);
});

test('import vòng 1: upsert theo SBD, không đụng round2Qualified', async () => {
  await Candidate.updateOne({ sbd: 'T012' }, { round2Qualified: true });
  const updated = candidateRow(12);
  updated[2] = 'Tên Đã Sửa';
  updated[5] = 'Trường Mới';
  const res = await importFile('/admin/candidates/import', [
    ROUND1_HEADER,
    updated,
    candidateRow(13),
  ]);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.result.toInsert, 1);
  assert.equal(res.body.result.toUpdate, 1);
  assert.equal(await Candidate.countDocuments(), 13);

  const doc = await Candidate.findOne({ sbd: 'T012' }).lean();
  assert.equal(doc.fullName, 'Tên Đã Sửa');
  assert.equal(doc.school, 'Trường Mới');
  assert.equal(doc.round2Qualified, true);

  // Trả về như cũ cho các test sau.
  await Candidate.updateOne(
    { sbd: 'T012' },
    { round2Qualified: false, fullName: 'Thí Sinh 12' },
  );
  await Candidate.deleteOne({ sbd: 'T013' });
});

// ---------------------------------------------------------------- import vòng 2

test('import vòng 2: chưa đặt mã SBD → không import được', async () => {
  for (const path of ['?dryRun=true', '']) {
    assertError(
      await importFile(`/admin/round2/import${path}`, [['SBD'], ['T001']]),
      400,
      'SBD_PREFIX_REQUIRED',
    );
  }
  const t1 = await candidateOf('T001');
  assertError(
    await patch(`/admin/candidates/${t1.id}`).send({ round2Qualified: true }),
    400,
    'SBD_PREFIX_REQUIRED',
  );
  assert.equal(await Candidate.countDocuments({ round2Qualified: true }), 0);
});

test('admin: mã SBD — kiểm tra định dạng, đổi được khi chưa cấp SBD', async () => {
  for (const bad of ['', 'TOOLONG', 'A-B', 'Đ1']) {
    assertError(
      await put('/admin/settings').send({ sbdPrefix: bad }),
      400,
      'VALIDATION_ERROR',
    );
  }
  assertError(
    await put('/admin/settings').send({ lookupOpen: 'yes' }),
    400,
    'VALIDATION_ERROR',
  );
  let settings = await setSettings({ sbdPrefix: 'XX' });
  assert.equal(settings.sbdPrefix, 'XX');
  settings = await setSettings({ sbdPrefix: ' va ' });
  assert.equal(settings.sbdPrefix, 'VA');
  assert.equal(settings.sbdPrefixLocked, false);
});

test('import vòng 2: dry run, lỗi SBD lạ, ghi thật thì cấp luôn SBD vòng 2', async () => {
  const good = [['Họ tên', ' sbd ']];
  for (let i = 1; i <= 8; i += 1) good.push(['x', ` t00${i} `]);
  good.push(['lặp lại', 'T001']);

  let res = await importFile('/admin/round2/import?dryRun=true', good);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(res.body.result, {
    dryRun: true,
    total: 9,
    matched: 8,
    alreadyQualified: 0,
    toUnqualify: 0,
    errors: [],
  });
  assert.equal(await Candidate.countDocuments({ round2Qualified: true }), 0);
  assert.equal(await Candidate.countDocuments({ sbd2: { $ne: null } }), 0);

  res = await importFile('/admin/round2/import', [
    ['SBD'],
    ['T001'],
    ['KHONGCO'],
  ]);
  assertError(res, 400, 'IMPORT_HAS_ERRORS');
  assert.deepEqual(
    res.body.result.errors.map((e) => [e.row, e.sbd]),
    [[3, 'KHONGCO']],
  );
  assert.equal(await Candidate.countDocuments({ round2Qualified: true }), 0);

  res = await importFile('/admin/round2/import', [['Họ tên'], ['x']]);
  assertError(res, 400, 'INVALID_FILE');

  res = await importFile('/admin/round2/import?dryRun=false', good);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.result.matched, 8);

  const docs = await Candidate.find({ round2Qualified: true })
    .sort({ sbd: 1 })
    .lean();
  assert.deepEqual(
    docs.map((doc) => doc.seq),
    [1, 2, 3, 4, 5, 6, 7, 8],
  );
  docs.forEach((doc) => {
    assert.match(doc.sbd2, /^VA\d{6}$/);
    assert.equal(doc.sbd2, buildSbd2(SECRET, 'VA', doc.seq));
    assert.equal(decodeSbd2(SECRET, 'VA', doc.sbd2), doc.seq);
  });
  assert.equal(docs[0].sbd2, 'VA501178'); // vector của bản Python

  // Import lại: giữ nguyên SBD, không hao seq.
  res = await importFile('/admin/round2/import', good);
  assert.equal(res.body.result.alreadyQualified, 8);
  assert.equal((await candidateOf('T001')).sbd2, 'VA501178');
  assert.equal((await Counter.findById('registrationSeq')).value, 8);
});

test('admin: đổi mã SBD khi chưa công bố → cấp lại mọi SBD vòng 2', async () => {
  const issued = () =>
    Candidate.find({ sbd2: { $ne: null } })
      .sort({ sbd: 1 })
      .lean();
  const initial = await issued();

  const settings = await setSettings({ sbdPrefix: 'VAIO' });
  assert.equal(settings.sbdPrefix, 'VAIO');
  assert.equal(settings.sbdPrefixLocked, false);
  assert.equal(settings.sbd2Issued, true);
  let docs = await issued();
  assert.deepEqual(
    docs.map((doc) => doc.sbd),
    initial.map((doc) => doc.sbd),
  );
  docs.forEach((doc) => {
    assert.match(doc.sbd2, /^VAIO[1-9]\d{5}$/);
    assert.equal(doc.sbd2, buildSbd2(SECRET, 'VAIO', doc.seq));
  });

  // Nhập danh sách đúng lúc đổi mã: không sót số mang mã cũ.
  const [, imported] = await Promise.all([
    setSettings({ sbdPrefix: 'VA' }),
    importFile('/admin/round2/import', [['SBD'], ['T001'], ['T002']]),
  ]);
  assert.equal(imported.status, 200);
  docs = await issued();
  assert.equal(docs.length, initial.length);
  docs.forEach((doc) => assert.match(doc.sbd2, /^VA[1-9]\d{5}$/));

  // Trả về trạng thái ban đầu cho các test sau.
  await Candidate.updateMany({}, { $set: { seq: null, sbd2: null } });
  await Candidate.bulkWrite(
    initial.map(({ _id, seq, sbd2 }) => ({
      updateOne: { filter: { _id }, update: { $set: { seq, sbd2 } } },
    })),
  );
});

test('SBD vòng 2: bản cũ có số 0 ngay sau mã → chỉ cấp lại khi chưa công bố', async () => {
  const t001 = await candidateOf('T001');
  const zeroSeq = 123456; // 'VA' → VA074403 (xem feistel.test.js)
  const zero = buildSbd2(SECRET, 'VA', zeroSeq);
  assert.equal(zero, 'VA074403');
  const old = await Candidate.findById(t001.id).lean();
  const others = () =>
    Candidate.find({ _id: { $ne: t001.id }, sbd2: { $ne: null } })
      .sort({ sbd: 1 })
      .distinct('sbd2');
  const initial = await others();
  await Candidate.updateOne(
    { _id: t001.id },
    { $set: { seq: zeroSeq, sbd2: zero } },
  );

  await setSettings({ round1ResultPublished: true });
  await migrations.run();
  assert.equal((await Candidate.findById(t001.id)).sbd2, zero);

  await setSettings({ round1ResultPublished: false });
  await migrations.run();
  assert.match((await Candidate.findById(t001.id)).sbd2, /^VA[1-9]\d{5}$/);
  assert.deepEqual(await others(), initial); // số khác giữ nguyên

  await Candidate.updateOne(
    { _id: t001.id },
    { $set: { seq: old.seq, sbd2: old.sbd2 } },
  );
});

test('admin: mã SBD bị khóa khi đã cấp SBD và đang công bố', async () => {
  await setSettings({ round1ResultPublished: true });
  const res = await put('/admin/settings').send({ sbdPrefix: 'ZZ' });
  assertError(res, 409, 'SBD_PREFIX_LOCKED');
  // Gửi lại đúng mã cũ kèm trường khác thì không lỗi.
  const settings = await setSettings({
    sbdPrefix: 'VA',
    certificateDownloadOpen: false,
  });
  assert.equal(settings.sbdPrefix, 'VA');
  assert.equal(settings.sbdPrefixLocked, true);
  await setSettings({ round1ResultPublished: false });
});

test('import vòng 2 song song: SBD không trùng, không bị thay', async () => {
  const file = [['SBD'], ['T009'], ['T010']];
  const results = await Promise.all(
    Array.from({ length: 5 }, () => importFile('/admin/round2/import', file)),
  );
  results.forEach((res) => assert.equal(res.status, 200));
  const docs = await Candidate.find({ sbd2: { $ne: null } }).lean();
  assert.equal(docs.length, 10);
  assert.equal(new Set(docs.map((doc) => doc.sbd2)).size, 10);
  docs.forEach((doc) => {
    assert.equal(doc.sbd2, buildSbd2(SECRET, 'VA', doc.seq));
  });
  // Unique index là chốt chặn cuối.
  await assert.rejects(
    Candidate.updateOne({ sbd: 'T012' }, { seq: 1 }),
    (err) => err.code === 11000,
  );
  await assert.rejects(
    Candidate.updateOne({ sbd: 'T012' }, { sbd2: 'VA501178' }),
    (err) => err.code === 11000,
  );
});

test('import vòng 2 với replace: bỏ thí sinh ngoài file; vào lại thì SBD cũ', async () => {
  const before10 = (await candidateOf('T010')).sbd2;
  const file = [['SBD']];
  for (let i = 1; i <= 9; i += 1) file.push([`T00${i}`]);

  let res = await importFile(
    '/admin/round2/import?dryRun=true&replace=true',
    file,
  );
  assert.equal(res.body.result.toUnqualify, 1);
  assert.equal(await Candidate.countDocuments({ round2Qualified: true }), 10);
  // Không có replace thì không ai bị bỏ
  res = await importFile('/admin/round2/import?dryRun=true', file);
  assert.equal(res.body.result.toUnqualify, 0);

  res = await importFile('/admin/round2/import?replace=true', file);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  let t10 = await candidateOf('T010');
  assert.equal(t10.round2Qualified, false);
  assert.equal(t10.sbd2, null); // không đạt thì không hiện SBD vòng 2

  res = await patch(`/admin/candidates/${t10.id}`).send({
    round2Qualified: true,
  });
  assert.equal(res.body.result.sbd2, before10);
  res = await patch(`/admin/candidates/${t10.id}`).send({
    round2Qualified: false,
  });
  assert.equal(res.body.result.sbd2, null);
  t10 = await candidateOf('T010');
  assert.equal(t10.round2Qualified, false);
});

// ---------------------------------------------------------------- tra cứu

test('tra cứu: đóng → 403; chưa công bố → không lộ kết quả và SBD vòng 2', async () => {
  assertError(await pub('/lookup', { sbd: 'T001' }), 403, 'LOOKUP_CLOSED');
  assertError(
    await pub('/edit-requests', { sbd: 'T001', school: 'x' }),
    403,
    'LOOKUP_CLOSED',
  );
  assertError(await pub('/lookup', {}), 400, 'VALIDATION_ERROR');

  await setSettings({ lookupOpen: true });
  assertError(await pub('/lookup', { sbd: 'XXX' }), 404, 'CANDIDATE_NOT_FOUND');

  const res = await pub('/lookup', { sbd: '  t 001 ' });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(res.body.result, {
    sbd: 'T001',
    fullName: 'Thí Sinh 1',
    dob: '2014-09-05',
    grade: '5',
    school: 'Trường Tiểu học Lê Quý Đôn',
    province: 'Hà Nội',
    parentName: 'Phụ Huynh 1',
    phoneMasked: '09•••••567',
    emailMasked: 'ng•••@gmail.com',
    region: 'Miền Bắc',
    round2Qualified: null,
    sbd2: null,
    certificateAvailable: false,
    editRequest: null,
  });
});

test('tra cứu: đã công bố → đạt thì có luôn SBD vòng 2', async () => {
  await setSettings({ round1ResultPublished: true });
  let res = await pub('/lookup', { sbd: 'T001' });
  assert.equal(res.body.result.round2Qualified, true);
  assert.equal(res.body.result.sbd2, 'VA501178');
  // T010 từng có SBD nhưng đã bị bỏ khỏi vòng 2.
  for (const sbd of ['T010', 'T012']) {
    res = await pub('/lookup', { sbd });
    assert.equal(res.body.result.round2Qualified, false);
    assert.equal(res.body.result.sbd2, null);
  }

  res = await request(app).get(`${API}/public/config`);
  assert.deepEqual(res.body.result, {
    lookupOpen: true,
    round1ResultPublished: true,
    certificateDownloadOpen: false,
    handbook: null,
    captcha: { enabled: false, siteKey: null },
  });
  assertError(await pub('/registrations', { sbd: 'T001' }), 404, 'NOT_FOUND');
});

// ---------------------------------------------------------------- yêu cầu chỉnh sửa

test('yêu cầu chỉnh sửa: dữ liệu sai, không có gì đổi', async () => {
  assertError(
    await pub('/edit-requests', { sbd: 'XXX', school: 'x' }),
    404,
    'CANDIDATE_NOT_FOUND',
  );
  const res = await pub('/edit-requests', {
    sbd: 'T001',
    fullName: '',
    dob: '2014-02-30',
    phone: '123',
    email: 'khong-phai-email',
  });
  assertError(res, 400, 'VALIDATION_ERROR');
  assert.deepEqual(res.body.errors.map((e) => e.field).sort(), [
    'dob',
    'email',
    'fullName',
    'phone',
  ]);
  for (const body of [
    {},
    { fullName: ' Thí Sinh 1 ', grade: 5 },
    { phone: '', email: 'ng•••@gmail.com' },
  ]) {
    assertError(
      await pub('/edit-requests', { sbd: 'T001', ...body }),
      400,
      'NO_CHANGES',
    );
  }
  assert.equal(await EditRequest.countDocuments(), 0);
});

test('yêu cầu chỉnh sửa: gửi được, chưa duyệt thì thông tin gốc giữ nguyên', async () => {
  let res = await pub('/edit-requests', {
    sbd: 't001',
    fullName: '  Thí Sinh Một  ',
    school: 'Trường Khác',
    grade: 5,
    sbd2: 'VA000001',
    round2Qualified: false,
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(res.body, { status: 1, result: { status: 'pending' } });
  assert.equal((await candidateOf('T001')).fullName, 'Thí Sinh 1');

  assertError(
    await pub('/edit-requests', { sbd: 'T001', school: 'y' }),
    409,
    'EDIT_REQUEST_PENDING',
  );
  res = await pub('/lookup', { sbd: 'T001' });
  assert.equal(res.body.result.fullName, 'Thí Sinh 1');
  assert.equal(res.body.result.sbd2, 'VA501178'); // vẫn thấy SBD vòng 2
  assert.equal(res.body.result.editRequest.status, 'pending');
  assert.equal(res.body.result.editRequest.rejectReason, null);
  assert.ok(res.body.result.editRequest.createdAt);

  // Thí sinh không vào vòng 2 cũng gửi được; gửi đồng thời chỉ nhận một.
  const results = await Promise.all(
    Array.from({ length: 5 }, () =>
      pub('/edit-requests', {
        sbd: 'T012',
        phone: '098 765 4321',
        email: ' Moi@Example.com ',
      }),
    ),
  );
  assert.equal(results.filter((r) => r.status === 200).length, 1);
  results
    .filter((r) => r.status !== 200)
    .forEach((r) => assertError(r, 409, 'EDIT_REQUEST_PENDING'));
});

test('yêu cầu chỉnh sửa: không dò được số điện thoại qua NO_CHANGES', async () => {
  // Đoán trúng số đang lưu vẫn trả lời y như đoán sai.
  const res = await pub('/edit-requests', { sbd: 'T002', phone: PHONE });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.result, { status: 'pending' });
  assert.deepEqual((await requestOf('T002')).changedFields, []);
  await EditRequest.deleteOne({
    candidate: (await candidateOf('T002')).id,
  });
});

test('API công khai không bao giờ lộ phone / email đầy đủ', async () => {
  const bodies = [
    await pub('/lookup', { sbd: 'T001' }),
    await pub('/lookup', { sbd: 'T012' }),
    await pub('/edit-requests', { sbd: 'T012', school: 'x' }),
    await request(app).get(`${API}/public/config`),
  ].map((res) => JSON.stringify(res.body));
  bodies.forEach((body) => {
    [PHONE, EMAIL, '0987654321', 'moi@example.com', 'nguyenvana'].forEach(
      (secret) => assert.ok(!body.includes(secret), `lộ ${secret}: ${body}`),
    );
    assert.ok(!/"(phone|email)"/.test(body), body);
  });
});

test('admin: danh sách yêu cầu, so sánh, lọc, tìm kiếm', async () => {
  const t1 = await requestOf('T001');
  assert.deepEqual(t1.changedFields, ['fullName', 'school']);
  assert.equal(t1.original.fullName, 'Thí Sinh 1');
  assert.equal(t1.requested.fullName, 'Thí Sinh Một');
  assert.equal(t1.requested.phone, PHONE);
  assert.equal(t1.status, 'pending');
  assert.equal(t1.handledBy, null);
  const t12 = await requestOf('T012');
  assert.equal(t12.requested.phone, '0987654321');
  assert.equal(t12.requested.email, 'moi@example.com');

  let res = await get('/admin/edit-requests?limit=1&page=2');
  assert.equal(res.body.result.total, 2);
  assert.equal(res.body.result.items.length, 1);
  res = await get('/admin/edit-requests?status=approved');
  assert.equal(res.body.result.total, 0);
  for (const search of ['sinh một', 'Thí Sinh 1', 'VA501178', 't001']) {
    res = await get(
      `/admin/edit-requests?search=${encodeURIComponent(search)}`,
    );
    assert.ok(
      res.body.result.items.some((item) => item.sbd === 'T001'),
      search,
    );
  }
});

test('admin: duyệt yêu cầu → sửa thông tin thí sinh, giữ SBD vòng 2', async () => {
  // Admin vừa sửa trường khác: duyệt không được ghi đè.
  const { id: candidateId } = await candidateOf('T001');
  await patch(`/admin/candidates/${candidateId}`).send({ province: 'Huế' });

  const t1 = await requestOf('T001');
  const results = await Promise.all(
    Array.from({ length: 4 }, () =>
      post(`/admin/edit-requests/${t1.id}/approve`).send(),
    ),
  );
  const okResults = results.filter((r) => r.status === 200);
  assert.equal(okResults.length, 1);
  results
    .filter((r) => r.status !== 200)
    .forEach((r) => assertError(r, 409, 'INVALID_STATUS'));
  const { request: handled, candidate } = okResults[0].body.result;
  assert.equal(handled.status, 'approved');
  assert.equal(handled.handledBy, ADMIN.email);
  assert.ok(handled.handledAt);
  assert.equal(candidate.fullName, 'Thí Sinh Một');
  assert.equal(candidate.school, 'Trường Khác');
  assert.equal(candidate.province, 'Huế');
  assert.equal(candidate.phone, PHONE);
  assert.equal(candidate.sbd2, 'VA501178');

  // Yêu cầu đã xử lý vẫn cho thấy trước đó là gì.
  const after1 = await requestOf('T001');
  assert.equal(after1.original.fullName, 'Thí Sinh 1');
  assert.deepEqual(after1.changedFields, ['fullName', 'school']);

  const res = await pub('/lookup', { sbd: 'T001' });
  assert.equal(res.body.result.fullName, 'Thí Sinh Một');
  assert.equal(res.body.result.editRequest.status, 'approved');

  await patch(`/admin/candidates/${candidateId}`).send({
    fullName: 'Thí Sinh 1',
    school: 'Trường Tiểu học Lê Quý Đôn',
    province: 'Hà Nội',
  });
});

test('admin: từ chối yêu cầu kèm lý do, thí sinh gửi lại được', async () => {
  const t12 = await requestOf('T012');
  const path = `/admin/edit-requests/${t12.id}/reject`;
  assertError(await post(path).send({}), 400, 'VALIDATION_ERROR');
  let res = await post(path).send({ reason: 'Cần ảnh giấy khai sinh' });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.result.status, 'rejected');
  assertError(await post(path).send({ reason: 'x' }), 409, 'INVALID_STATUS');
  assertError(
    await post(`/admin/edit-requests/${t12.id}/approve`).send(),
    409,
    'INVALID_STATUS',
  );
  assert.equal((await candidateOf('T012')).phone, PHONE);

  const missing = '000000000000000000000000';
  assertError(
    await post(`/admin/edit-requests/${missing}/approve`).send(),
    404,
    'EDIT_REQUEST_NOT_FOUND',
  );
  assertError(
    await post('/admin/edit-requests/abc/approve').send(),
    400,
    'INVALID_ID',
  );

  res = await pub('/lookup', { sbd: 'T012' });
  assert.equal(
    res.body.result.editRequest.rejectReason,
    'Cần ảnh giấy khai sinh',
  );
  res = await pub('/edit-requests', { sbd: 'T012', school: 'Trường Đúng' });
  assert.equal(res.status, 200);
  res = await pub('/lookup', { sbd: 'T012' });
  assert.equal(res.body.result.editRequest.status, 'pending');
});

// ---------------------------------------------------------------- admin: thí sinh

test('admin: danh sách thí sinh, bộ lọc, thống kê', async () => {
  let res = await get('/admin/candidates');
  assert.equal(res.status, 200);
  assert.equal(res.body.result.total, 12);
  assert.equal(res.body.result.limit, 10);
  assert.equal(res.body.result.items.length, 10);
  const first = res.body.result.items[0];
  assert.equal(first.sbd, 'T001');
  assert.equal(first.phone, PHONE); // admin thấy đầy đủ
  assert.equal(first.round2Qualified, true);
  assert.equal(first.sbd2, 'VA501178');
  assert.equal(first.certificate, null);
  assert.ok(first.id && first.createdAt);

  res = await get('/admin/candidates?limit=500');
  assert.equal(res.body.result.limit, 100);
  res = await get('/admin/candidates?round2Qualified=false');
  assert.deepEqual(
    res.body.result.items.map((c) => c.sbd),
    ['T010', 'T011', 'T012'],
  );
  res = await get(`/admin/candidates?region=${encodeURIComponent('Miền Nam')}`);
  assert.equal(res.body.result.total, 6);
  res = await get('/admin/candidates?search=t01');
  assert.equal(res.body.result.total, 3);
  res = await get('/admin/candidates?search=va501178');
  assert.equal(res.body.result.total, 1);
  res = await get(`/admin/candidates?search=${encodeURIComponent('sinh 12')}`);
  assert.equal(res.body.result.total, 1);
  res = await get('/admin/candidates?search=.*');
  assert.equal(res.body.result.total, 0); // ký tự regex được coi là chữ thường
  res = await get('/admin/candidates?hasCertificate=true');
  assert.equal(res.body.result.total, 0);

  res = await get('/admin/stats');
  assert.deepEqual(res.body.result, {
    candidates: 12,
    round2Qualified: 9,
    certificates: 0,
    certificatesStale: 0,
    editRequests: { pending: 1, approved: 1, rejected: 1 },
  });
});

test('admin: sửa / xóa thí sinh', async () => {
  const { id: id12 } = await candidateOf('T012');
  const { id: id1 } = await candidateOf('T001');

  let res = await patch(`/admin/candidates/${id12}`).send({
    fullName: 'Thí Sinh Mười Hai',
    round2Qualified: true,
    dob: '2013-12-01',
    grade: 6,
    sbd2: 'VA000001',
    khongCo: 'bị bỏ qua',
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.result.fullName, 'Thí Sinh Mười Hai');
  assert.equal(res.body.result.round2Qualified, true);
  assert.equal(res.body.result.grade, '6');
  assert.equal(res.body.result.khongCo, undefined);
  // Bật "vào vòng 2" từng em cũng cấp SBD ngay; không tự nhập SBD được.
  assert.match(res.body.result.sbd2, /^VA\d{6}$/);
  assert.notEqual(res.body.result.sbd2, 'VA000001');

  res = await patch(`/admin/candidates/${id12}`).send({ dob: '01/12/2013' });
  assertError(res, 400, 'VALIDATION_ERROR');
  res = await patch(`/admin/candidates/${id12}`).send({});
  assertError(res, 400, 'VALIDATION_ERROR');
  res = await patch(`/admin/candidates/${id12}`).send({ sbd: 't010' });
  assertError(res, 409, 'SBD_EXISTS');
  res = await patch(`/admin/candidates/${id12}`).send({ sbd: ' t 112 ' });
  assert.equal(res.body.result.sbd, 'T112');
  res = await patch('/admin/candidates/abc').send({ fullName: 'x' });
  assertError(res, 400, 'INVALID_ID');
  res = await patch('/admin/candidates/000000000000000000000000').send({
    fullName: 'x',
  });
  assertError(res, 404, 'NOT_FOUND');

  assertError(
    await del(`/admin/candidates/${id1}`),
    409,
    'CANDIDATE_QUALIFIED',
  );
  await patch(`/admin/candidates/${id12}`).send({ round2Qualified: false });
  res = await del(`/admin/candidates/${id12}`);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.result, { id: id12 });
  assert.equal(await Candidate.countDocuments(), 11);
  assert.equal(await EditRequest.countDocuments({ candidate: id12 }), 0);
  res = await del(`/admin/candidates/${id12}`);
  assertError(res, 404, 'NOT_FOUND');
});

test('admin: xuất Excel thí sinh', async () => {
  const res = await get('/admin/candidates/export?round2Qualified=true')
    .buffer()
    .parse(binary);
  assert.equal(res.status, 200);
  assert.match(res.headers['content-type'], /spreadsheetml/);
  assert.match(
    res.headers['content-disposition'],
    /^attachment; filename="?[\w.-]+\.xlsx"?$/,
  );
  const rows = await readXlsx(res.body);
  assert.deepEqual(rows[0].slice(0, 10), ROUND1_HEADER);
  assert.deepEqual(rows[0].slice(10), [
    'Vào vòng 2',
    'Chứng chỉ',
    'SBD vòng 2',
  ]);
  assert.equal(rows.length, 10);
  assert.deepEqual(rows[1].slice(0, 4), [
    'Miền Bắc',
    'T001',
    'Thí Sinh 1',
    '05/09/2014',
  ]);
  assert.equal(rows[1][8], PHONE);
  assert.deepEqual(rows[1].slice(10), ['Có', 'Chưa có', 'VA501178']);

  // Chỉ xuất cột được chọn, theo thứ tự của file; tên lạ bị bỏ qua
  const picked = await get(
    '/admin/candidates/export?round2Qualified=true&fields=sbd2,email,khong-co',
  )
    .buffer()
    .parse(binary);
  assert.equal(picked.status, 200);
  const pickedRows = await readXlsx(picked.body);
  assert.deepEqual(pickedRows[0], ['Email', 'SBD vòng 2']);
  assert.equal(pickedRows.length, 10);
  assert.deepEqual(pickedRows[1], [rows[1][9], 'VA501178']);

  // File xuất ra import lại được (cột thừa bị bỏ qua)
  const reimport = await post('/admin/candidates/import?dryRun=true').attach(
    'file',
    res.body,
    'export.xlsx',
  );
  assert.equal(reimport.status, 200, JSON.stringify(reimport.body));
  assert.deepEqual(
    [reimport.body.result.toUpdate, reimport.body.result.errors.length],
    [9, 0],
  );
});

// ---------------------------------------------------------------- chứng chỉ

test('chứng chỉ: upload khớp / không khớp, thay file cũ', async () => {
  let res = await post('/admin/certificates')
    .attach('files', pdf('một'), 't001.pdf')
    .attach('files', pdf('hai'), ' T002 .PDF')
    .attach('files', pdf('lạ'), 'KHONGCO.pdf')
    .attach('files', Buffer.from('không phải pdf'), 'T003.pdf')
    .attach('files', pdf('trùng'), 'T001.pdf')
    .attach('files', pdf('sai đuôi'), 'T004.txt')
    .attach('files', pdf('đường dẫn'), '../../T005.pdf');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(res.body.result.matched, [
    {
      fileName: 't001.pdf',
      sbd: 'T001',
      fullName: 'Thí Sinh 1',
      replaced: false,
    },
    {
      fileName: ' T002 .PDF',
      sbd: 'T002',
      fullName: 'Thí Sinh 2',
      replaced: false,
    },
    {
      fileName: 'T005.pdf',
      sbd: 'T005',
      fullName: 'Thí Sinh 5',
      replaced: false,
    },
  ]);
  assert.deepEqual(
    res.body.result.unmatched.map((item) => item.fileName).sort(),
    ['KHONGCO.pdf', 'T001.pdf', 'T003.pdf', 'T004.txt'],
  );
  res.body.result.unmatched.forEach((item) => assert.ok(item.reason));
  // File không khớp bị xóa khỏi đĩa; tên trên đĩa là tên ngẫu nhiên.
  const stored = filesIn('certificates');
  assert.equal(stored.length, 3);
  stored.forEach((name) => assert.match(name, /^[a-f0-9]{32}\.pdf$/));

  const before1 = (await Candidate.findOne({ sbd: 'T001' })).certificate;
  res = await post('/admin/certificates').attach(
    'files',
    pdf('bản mới của T001'),
    'T001.pdf',
  );
  assert.deepEqual(res.body.result, {
    matched: [
      {
        fileName: 'T001.pdf',
        sbd: 'T001',
        fullName: 'Thí Sinh 1',
        replaced: true,
      },
    ],
    unmatched: [],
  });
  const after1 = (await Candidate.findOne({ sbd: 'T001' })).certificate;
  assert.notEqual(after1.storedName, before1.storedName);
  assert.equal(filesIn('certificates').length, 3);
  assert.ok(!filesIn('certificates').includes(before1.storedName));

  res = await post('/admin/certificates');
  assertError(res, 400, 'FILE_REQUIRED');

  res = await get('/admin/candidates?hasCertificate=true');
  assert.deepEqual(
    res.body.result.items.map((c) => c.sbd),
    ['T001', 'T002', 'T005'],
  );
  const cert = res.body.result.items[0].certificate;
  assert.deepEqual(Object.keys(cert).sort(), [
    'fileName',
    'size',
    'uploadedAt',
  ]);
  assert.equal(cert.fileName, 'T001.pdf');
  assert.equal(cert.size, pdf('bản mới của T001').length);
  res = await get('/admin/candidates?hasCertificate=false');
  assert.equal(res.body.result.total, 8);
  res = await get('/admin/stats');
  assert.equal(res.body.result.certificates, 3);
});

test('chứng chỉ: sửa thông tin in trên giấy → đánh dấu cần tạo lại', async () => {
  const stale = async () => {
    const res = await get('/admin/candidates?certificateStale=true');
    const stats = await get('/admin/stats');
    assert.equal(stats.body.result.certificatesStale, res.body.result.total);
    return res.body.result.items.map((c) => c.sbd);
  };
  const edit = async (sbd, body) => {
    const { id } = await candidateOf(sbd);
    const res = await patch(`/admin/candidates/${id}`).send(body);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body.result;
  };
  const upload = (printed) => {
    const req = post('/admin/certificates');
    if (printed !== undefined) req.field('printed', printed);
    return req.attach('files', pdf('bản mới của T001'), 'T001.pdf');
  };
  const t1 = await candidateOf('T001');
  const t3 = await candidateOf('T003');
  const t5 = await candidateOf('T005');
  const printedOf = (c) => ({
    fullName: c.fullName,
    grade: c.grade,
    school: c.school,
  });

  assert.deepEqual(await stale(), []);
  // Trường không in trên giấy, hoặc thí sinh chưa có giấy: không đánh dấu.
  assert.equal(
    (await edit('T001', { phone: '0987654321' })).certificateStale,
    false,
  );
  await edit('T003', { school: 'Trường khác' });
  assert.deepEqual(await stale(), []);

  const edited = await edit('T001', { school: 'Trường mới' });
  assert.equal(edited.certificateStale, true);
  assert.deepEqual(await stale(), ['T001']);

  // Giấy in thông tin cũ (bị sửa trong lúc tạo) → vẫn cần tạo lại.
  await upload(JSON.stringify({ T001: printedOf(t1) }));
  assert.deepEqual(await stale(), ['T001']);
  await upload(JSON.stringify({ T001: printedOf(edited) }));
  assert.deepEqual(await stale(), []);
  assert.equal((await candidateOf('T001')).certificate.fileName, 'T001.pdf');

  const before1 = filesIn('certificates').length;
  assertError(await upload('{hỏng'), 400, 'VALIDATION_ERROR');
  assertError(await upload('{"T001":1}'), 400, 'VALIDATION_ERROR');
  assert.equal(filesIn('certificates').length, before1);

  // Giấy tải tay, không biết in gì → coi là đúng.
  await edit('T001', { fullName: 'Tên Mới' });
  assert.deepEqual(await stale(), ['T001']);
  await upload();
  assert.deepEqual(await stale(), []);

  // Import vòng 1: chỉ thí sinh có giấy và thực sự đổi mới bị đánh dấu.
  const same = candidateRow(2);
  const changed = candidateRow(5);
  changed[2] = 'Tên Từ Excel';
  const noFile = candidateRow(3);
  const res = await importFile('/admin/candidates/import', [
    ROUND1_HEADER,
    same,
    changed,
    noFile,
  ]);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.ok((await stale()).includes('T005'));
  assert.ok(!(await stale()).includes('T003'));

  // Duyệt yêu cầu chỉnh sửa cũng đánh dấu.
  await setSettings({ lookupOpen: true });
  await pub('/edit-requests', { sbd: 'T001', fullName: 'Tên Xin Sửa' });
  const { id } = await requestOf('T001');
  const approved = await post(`/admin/edit-requests/${id}/approve`);
  assert.equal(approved.body.result.candidate.certificateStale, true);

  // Dữ liệu cũ chưa có cờ: so thời điểm sửa với thời điểm lưu giấy.
  const at = new Date('2026-12-01T00:00:00Z');
  const later = (ms) => new Date(at.getTime() + ms);
  const old = async (sbd, updatedAt) =>
    Candidate.collection.updateOne(
      { sbd },
      {
        $set: { updatedAt, 'certificate.uploadedAt': at },
        $unset: { certificateStale: '' },
      },
    );
  await old('T001', later(20));
  await old('T005', later(3600 * 1000));
  assert.equal((await migrations.run()).stale, 1);
  assert.ok((await stale()).includes('T005'));
  assert.ok(!(await stale()).includes('T001'));
  const kept = await Candidate.findOne({ sbd: 'T005' });
  assert.deepEqual(kept.updatedAt, later(3600 * 1000));

  // Trả lại dữ liệu ban đầu cho các test sau.
  await edit('T001', { ...printedOf(t1), phone: t1.phone });
  await edit('T003', printedOf(t3));
  await edit('T005', printedOf(t5));
  await Candidate.updateMany({}, { $set: { certificateStale: false } });
});

test('chứng chỉ: tải công khai phụ thuộc công tắc', async () => {
  const url = (sbd) => `${API}/public/certificates/${sbd}`;
  assertError(await request(app).get(url('T001')), 403, 'CERTIFICATE_CLOSED');
  let res = await pub('/lookup', { sbd: 'T001' });
  assert.equal(res.body.result.certificateAvailable, false);

  await setSettings({ certificateDownloadOpen: true });
  res = await pub('/lookup', { sbd: 'T001' });
  assert.equal(res.body.result.certificateAvailable, true);
  res = await pub('/lookup', { sbd: 'T003' });
  assert.equal(res.body.result.certificateAvailable, false);

  res = await request(app).get(url('t001')).buffer().parse(binary);
  assert.equal(res.status, 200);
  assert.equal(res.headers['content-type'], 'application/pdf');
  assert.match(
    res.headers['content-disposition'],
    /^attachment; filename="?T001\.pdf"?$/,
  );
  assert.deepEqual(res.body, pdf('bản mới của T001'));

  assertError(
    await request(app).get(url('T003')),
    404,
    'CERTIFICATE_NOT_FOUND',
  );
  assertError(
    await request(app).get(url('KHONGCO')),
    404,
    'CERTIFICATE_NOT_FOUND',
  );
  assertError(
    await request(app).get(url('..%2F..%2Fpackage.json')),
    404,
    'CERTIFICATE_NOT_FOUND',
  );

  await setSettings({ certificateDownloadOpen: false });
  assertError(await request(app).get(url('T001')), 403, 'CERTIFICATE_CLOSED');
});

test('chứng chỉ: admin tải và xóa', async () => {
  const list = await get('/admin/candidates?limit=100');
  const byId = Object.fromEntries(
    list.body.result.items.map((c) => [c.sbd, c.id]),
  );

  // Admin tải được kể cả khi công tắc công khai đang tắt
  let res = await get(`/admin/certificates/${byId.T002}`)
    .buffer()
    .parse(binary);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, pdf('hai'));
  assertError(
    await get(`/admin/certificates/${byId.T003}`),
    404,
    'CERTIFICATE_NOT_FOUND',
  );
  assertError(await get('/admin/certificates/abc'), 400, 'INVALID_ID');

  res = await del(`/admin/certificates/${byId.T002}`);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.result.sbd, 'T002');
  assert.equal(res.body.result.certificate, null);
  assert.match(res.body.result.sbd2, /^VA\d{6}$/);
  assert.equal(filesIn('certificates').length, 2);
  assertError(
    await del(`/admin/certificates/${byId.T002}`),
    404,
    'CERTIFICATE_NOT_FOUND',
  );

  // Xóa thí sinh (không có đăng ký) thì xóa luôn file chứng chỉ
  res = await post('/admin/certificates').attach('files', pdf('x'), 'T010.pdf');
  assert.equal(res.body.result.matched.length, 1);
  assert.equal(filesIn('certificates').length, 3);
  res = await del(`/admin/candidates/${byId.T010}`);
  assert.equal(res.status, 200);
  assert.equal(filesIn('certificates').length, 2);
});

// ---------------------------------------------------------------- sổ tay

test('sổ tay: upload, tải (tên tiếng Việt), thay, xóa', async () => {
  const url = `${API}/public/handbook`;
  assertError(await request(app).get(url), 404, 'HANDBOOK_NOT_FOUND');

  let res = await post('/admin/handbook').attach(
    'file',
    Buffer.from('không phải pdf'),
    'so-tay.pdf',
  );
  assertError(res, 400, 'INVALID_FILE');
  assert.equal(filesIn('handbook').length, 0);
  assertError(await post('/admin/handbook'), 400, 'FILE_REQUIRED');

  const name = 'Sổ tay thí sinh VAIO 2026.pdf';
  res = await post('/admin/handbook').attach('file', pdf('sổ tay 1'), name);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.result.handbook.fileName, name);
  assert.equal(res.body.result.handbook.size, pdf('sổ tay 1').length);
  assert.ok(res.body.result.handbook.uploadedAt);
  assert.equal(res.body.result.handbook.storedName, undefined);
  assert.equal(res.body.result.sbdPrefix, 'VA'); // trả về Settings đầy đủ
  assert.equal(filesIn('handbook').length, 1);

  res = await request(app).get(`${API}/public/config`);
  assert.equal(res.body.result.handbook.fileName, name);

  res = await request(app).get(url).buffer().parse(binary);
  assert.equal(res.status, 200);
  assert.equal(res.headers['content-type'], 'application/pdf');
  assert.ok(
    res.headers['content-disposition'].includes(
      `filename*=UTF-8''${encodeURIComponent(name)}`,
    ),
    res.headers['content-disposition'],
  );
  assert.deepEqual(res.body, pdf('sổ tay 1'));

  // Thay file: file cũ bị xóa khỏi đĩa
  res = await post('/admin/handbook').attach(
    'file',
    pdf('sổ tay 2'),
    'moi.pdf',
  );
  assert.equal(res.body.result.handbook.fileName, 'moi.pdf');
  assert.equal(filesIn('handbook').length, 1);
  res = await request(app).get(url).buffer().parse(binary);
  assert.deepEqual(res.body, pdf('sổ tay 2'));

  res = await del('/admin/handbook');
  assert.equal(res.status, 200);
  assert.equal(res.body.result.handbook, null);
  assert.equal(filesIn('handbook').length, 0);
  assertError(await request(app).get(url), 404, 'HANDBOOK_NOT_FOUND');
  res = await del('/admin/handbook'); // xóa lần nữa không lỗi
  assert.equal(res.body.result.handbook, null);
});

test('upload: file quá 10 MB bị từ chối và không để lại file rác', async () => {
  const fileCount = filesIn('certificates').length;
  const big = Buffer.concat([pdf('to'), Buffer.alloc(10 * 1024 * 1024)]);
  const res = await post('/admin/certificates')
    .attach('files', pdf('nhỏ'), 'T003.pdf')
    .attach('files', big, 'T004.pdf');
  assertError(res, 400, 'UPLOAD_ERROR');
  assert.equal(filesIn('certificates').length, fileCount);
  assert.equal((await Candidate.findOne({ sbd: 'T003' })).certificate, null);
});

test('chuyển dữ liệu đăng ký cũ: giữ SBD đã cấp, chờ duyệt → yêu cầu, cấp bù', async () => {
  const sbds = ['M001', 'M002', 'M003', 'M004'];
  const [approved, pending, rejected] = await Candidate.create(
    sbds.map((sbd) => ({
      sbd,
      fullName: `Cũ ${sbd}`,
      school: 'Trường A',
      phone: PHONE,
      round2Qualified: true,
    })),
  );
  const info = { school: 'Trường A', phone: PHONE };
  await Registration.create([
    {
      ...info,
      candidate: approved._id,
      sbd: 'M001',
      fullName: 'Tên Đã Duyệt',
      status: 'approved',
      seq: 500,
      sbd2: buildSbd2(SECRET, 'VA', 500),
    },
    {
      ...info,
      candidate: pending._id,
      sbd: 'M002',
      fullName: 'Tên Xin Sửa',
    },
    {
      ...info,
      candidate: rejected._id,
      sbd: 'M003',
      fullName: 'Tên Bị Từ Chối',
      status: 'rejected',
    },
  ]);

  assert.deepEqual(await migrations.run(), {
    migrated: 3,
    issued: 3,
    stale: 0,
  });
  const m1 = await candidateOf('M001');
  assert.equal(m1.sbd2, buildSbd2(SECRET, 'VA', 500));
  assert.equal(m1.fullName, 'Tên Đã Duyệt');
  const m2 = await candidateOf('M002');
  assert.equal(m2.fullName, 'Cũ M002');
  assert.match(m2.sbd2, /^VA\d{6}$/);
  assert.deepEqual((await requestOf('M002')).changedFields, ['fullName']);
  assert.equal((await candidateOf('M003')).fullName, 'Cũ M003');
  assert.equal(await requestOf('M003'), undefined);
  assert.match((await candidateOf('M004')).sbd2, /^VA\d{6}$/);

  // Chạy lại (khởi động lại server) không làm gì thêm.
  assert.deepEqual(await migrations.run(), {
    migrated: 0,
    issued: 0,
    stale: 0,
  });
  assert.equal((await candidateOf('M002')).sbd2, m2.sbd2);
});

test('CORS: chỉ origin được cấu hình, lộ Content-Disposition', async () => {
  let res = await request(app)
    .get(`${API}/public/config`)
    .set('Origin', 'http://localhost:3000');
  assert.equal(
    res.headers['access-control-allow-origin'],
    'http://localhost:3000',
  );
  assert.match(
    res.headers['access-control-expose-headers'],
    /Content-Disposition/,
  );
  res = await request(app)
    .get(`${API}/public/config`)
    .set('Origin', 'http://evil.example');
  assert.equal(res.headers['access-control-allow-origin'], undefined);
});
