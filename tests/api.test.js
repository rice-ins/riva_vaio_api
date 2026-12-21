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
const { Admin, Candidate, Registration, Counter } = require('../src/models');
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

const submission = (sbd, extra = {}) => ({
  sbd,
  fullName: `Thí Sinh ${Number(sbd.slice(1))}`,
  dob: '2014-09-05',
  grade: '5',
  school: 'Trường Tiểu học Lê Quý Đôn',
  province: 'Hà Nội',
  parentName: `Phụ Huynh ${Number(sbd.slice(1))}`,
  ...extra,
});

const registrationOf = async (sbd) => {
  const res = await get(`/admin/registrations?search=${sbd}&limit=100`);
  return res.body.result.items.find((item) => item.sbd === sbd);
};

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
    ['get', '/admin/registrations'],
    ['get', '/admin/registrations/export'],
    ['post', '/admin/registrations/approve'],
    ['post', '/admin/registrations/000000000000000000000000/reject'],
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

test('import vòng 2: dry run, lỗi SBD lạ, ghi thật', async () => {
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
    keptBecauseRegistered: [],
    errors: [],
  });
  assert.equal(await Candidate.countDocuments({ round2Qualified: true }), 0);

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
  assert.equal(await Candidate.countDocuments({ round2Qualified: true }), 8);

  res = await importFile('/admin/round2/import?dryRun=true', good);
  assert.equal(res.body.result.alreadyQualified, 8);
});

// ---------------------------------------------------------------- tra cứu

test('tra cứu: đóng → 403; chưa công bố → round2Qualified null', async () => {
  assertError(await pub('/lookup', { sbd: 'T001' }), 403, 'LOOKUP_CLOSED');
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
    region: 'Miền Bắc',
    round2Qualified: null,
    certificateAvailable: false,
    registration: null,
  });
});

test('tra cứu: đã công bố → đạt / không đạt', async () => {
  await setSettings({ round1ResultPublished: true });
  let res = await pub('/lookup', { sbd: 'T001' });
  assert.equal(res.body.result.round2Qualified, true);
  res = await pub('/lookup', { sbd: 'T012' });
  assert.equal(res.body.result.round2Qualified, false);

  res = await request(app).get(`${API}/public/config`);
  assert.deepEqual(res.body.result, {
    lookupOpen: true,
    round1ResultPublished: true,
    registrationOpen: false,
    certificateDownloadOpen: false,
    handbook: null,
    captcha: { enabled: false, siteKey: null },
  });
});

// ---------------------------------------------------------------- đăng ký

test('đăng ký: REGISTRATION_CLOSED khi chưa mở / chưa công bố', async () => {
  let res = await pub('/registrations/check', { sbd: 'T001' });
  assert.equal(res.status, 200);
  assert.equal(res.body.result.eligible, false);
  assert.equal(res.body.result.reason, 'REGISTRATION_CLOSED');
  assert.equal(res.body.result.registration, null);
  assertError(
    await pub('/registrations', submission('T001')),
    403,
    'REGISTRATION_CLOSED',
  );

  // Mở đăng ký nhưng chưa công bố kết quả → vẫn đóng, kể cả với thí sinh
  // không đạt (không để lộ kết quả).
  await setSettings({ registrationOpen: true, round1ResultPublished: false });
  for (const sbd of ['T001', 'T012']) {
    res = await pub('/registrations/check', { sbd });
    assert.equal(res.body.result.reason, 'REGISTRATION_CLOSED');
    assertError(
      await pub('/registrations', submission(sbd)),
      403,
      'REGISTRATION_CLOSED',
    );
  }
  await setSettings({ round1ResultPublished: true });
  assert.equal(await Registration.countDocuments(), 0);
});

test('đăng ký: không tìm thấy, không đạt, dữ liệu sai', async () => {
  assertError(
    await pub('/registrations/check', { sbd: 'XXX' }),
    404,
    'CANDIDATE_NOT_FOUND',
  );
  assertError(
    await pub('/registrations', submission('XXX9')),
    404,
    'CANDIDATE_NOT_FOUND',
  );

  let res = await pub('/registrations/check', { sbd: 'T012' });
  assert.equal(res.body.result.eligible, false);
  assert.equal(res.body.result.reason, 'NOT_QUALIFIED');
  assertError(
    await pub('/registrations', submission('T012')),
    403,
    'NOT_QUALIFIED',
  );

  res = await pub('/registrations', {
    sbd: 'T001',
    fullName: '',
    dob: '05/09/2014',
    grade: '5',
    school: 'x',
    province: 'x',
    phone: '123',
    email: 'khong-phai-email',
  });
  assertError(res, 400, 'VALIDATION_ERROR');
  assert.deepEqual(res.body.errors.map((e) => e.field).sort(), [
    'dob',
    'email',
    'fullName',
    'parentName',
    'phone',
  ]);
  res.body.errors.forEach((e) => assert.ok(e.message));

  res = await pub('/registrations', submission('T001', { dob: '2014-02-30' }));
  assertError(res, 400, 'VALIDATION_ERROR');
  assert.equal(await Registration.countDocuments(), 0);
});

test('đăng ký: check trả thông tin đã che, gửi thành công, ALREADY_PENDING', async () => {
  let res = await pub('/registrations/check', { sbd: 't001' });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.result, {
    eligible: true,
    reason: null,
    candidate: {
      sbd: 'T001',
      fullName: 'Thí Sinh 1',
      dob: '2014-09-05',
      grade: '5',
      school: 'Trường Tiểu học Lê Quý Đôn',
      province: 'Hà Nội',
      parentName: 'Phụ Huynh 1',
      phoneMasked: '09•••••567',
      emailMasked: 'ng•••@gmail.com',
    },
    registration: null,
  });

  // T001: sửa tên + trường, để trống phone, email là bản che gửi ngược lên
  res = await pub(
    '/registrations',
    submission('t001', {
      fullName: '  Thí Sinh Một  ',
      school: 'Trường Khác',
      grade: 5,
      phone: '',
      email: 'ng•••@gmail.com',
    }),
  );
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(res.body, { status: 1, result: { status: 'pending' } });

  const stored = await Registration.findOne({ sbd: 'T001' }).lean();
  assert.equal(stored.phone, PHONE); // trống → giữ giá trị gốc
  assert.equal(stored.email, EMAIL);
  assert.equal(stored.fullName, 'Thí Sinh Một');
  assert.equal(stored.grade, '5');
  // Bản gốc của thí sinh không đổi
  const original = await Candidate.findOne({ sbd: 'T001' }).lean();
  assert.equal(original.fullName, 'Thí Sinh 1');
  assert.equal(original.school, 'Trường Tiểu học Lê Quý Đôn');

  res = await pub('/registrations/check', { sbd: 'T001' });
  assert.equal(res.body.result.eligible, false);
  assert.equal(res.body.result.reason, 'ALREADY_PENDING');
  assert.equal(res.body.result.registration.status, 'pending');
  assert.equal(res.body.result.registration.sbd2, null);
  assert.equal(res.body.result.registration.fullName, 'Thí Sinh Một');
  assert.equal(res.body.result.registration.phoneMasked, '09•••••567');
  assert.ok(res.body.result.registration.updatedAt);
  assertError(
    await pub('/registrations', submission('T001')),
    409,
    'ALREADY_PENDING',
  );
  assert.equal(await Registration.countDocuments({ sbd: 'T001' }), 1);

  res = await pub('/lookup', { sbd: 'T001' });
  assert.deepEqual(res.body.result.registration, {
    status: 'pending',
    sbd2: null,
    rejectReason: null,
  });
});

test('đăng ký: đổi phone / email thì lưu giá trị mới; hai lần gửi đồng thời chỉ tạo một', async () => {
  let res = await pub(
    '/registrations',
    submission('T002', {
      phone: '098 765 4321',
      email: ' Moi@Example.com ',
    }),
  );
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const stored = await Registration.findOne({ sbd: 'T002' }).lean();
  assert.equal(stored.phone, '0987654321');
  assert.equal(stored.email, 'moi@example.com');

  const results = await Promise.all(
    Array.from({ length: 5 }, () => pub('/registrations', submission('T003'))),
  );
  assert.equal(results.filter((r) => r.status === 200).length, 1);
  assert.equal(results.filter((r) => r.status === 409).length, 4);
  assert.equal(await Registration.countDocuments({ sbd: 'T003' }), 1);

  for (const sbd of ['T004', 'T005', 'T006', 'T007', 'T008']) {
    res = await pub('/registrations', submission(sbd));
    assert.equal(res.status, 200, JSON.stringify(res.body));
  }
  assert.equal(await Registration.countDocuments(), 8);
});

test('API công khai không bao giờ lộ phone / email đầy đủ', async () => {
  const bodies = [
    await pub('/lookup', { sbd: 'T001' }),
    await pub('/lookup', { sbd: 'T002' }),
    await pub('/registrations/check', { sbd: 'T001' }),
    await pub('/registrations/check', { sbd: 'T002' }),
    await pub('/registrations/check', { sbd: 'T012' }),
    await pub('/registrations', submission('T002')),
    await request(app).get(`${API}/public/config`),
  ].map((res) => JSON.stringify(res.body));
  bodies.forEach((body) => {
    [PHONE, EMAIL, '0987654321', 'moi@example.com', 'nguyenvana'].forEach(
      (secret) => assert.ok(!body.includes(secret), `lộ ${secret}: ${body}`),
    );
    assert.ok(!/"(phone|email)"/.test(body), body);
  });
});

// ---------------------------------------------------------------- admin: đăng ký

test('admin: danh sách đăng ký có original / changedFields, lọc, tìm kiếm', async () => {
  let res = await get('/admin/registrations?limit=3&page=2');
  assert.equal(res.status, 200);
  assert.equal(res.body.result.total, 8);
  assert.equal(res.body.result.page, 2);
  assert.equal(res.body.result.limit, 3);
  assert.equal(res.body.result.items.length, 3);

  const t1 = await registrationOf('T001');
  assert.deepEqual(t1.changedFields.sort(), ['fullName', 'school']);
  assert.equal(t1.fullName, 'Thí Sinh Một');
  assert.equal(t1.original.fullName, 'Thí Sinh 1');
  assert.equal(t1.original.phone, PHONE);
  assert.equal(t1.phone, PHONE);
  assert.equal(t1.status, 'pending');
  assert.equal(t1.seq, null);
  assert.equal(t1.sbd2, null);
  assert.equal(t1.rejectReason, null);
  assert.equal(t1.approvedAt, null);
  assert.equal(t1.approvedBy, null);
  assert.ok(t1.id && t1.candidateId && t1.createdAt && t1.updatedAt);

  const t2 = await registrationOf('T002');
  assert.deepEqual(t2.changedFields.sort(), ['email', 'phone']);
  assert.deepEqual((await registrationOf('T004')).changedFields, []);

  res = await get('/admin/registrations?status=approved');
  assert.equal(res.body.result.total, 0);
  res = await get(
    `/admin/registrations?search=${encodeURIComponent('sinh một')}`,
  );
  assert.equal(res.body.result.total, 1);
});

test('admin: mã SBD — kiểm tra định dạng, chưa đặt thì không duyệt được', async () => {
  const t1 = await registrationOf('T001');
  let res = await post('/admin/registrations/approve').send({ ids: [t1.id] });
  assertError(res, 400, 'SBD_PREFIX_REQUIRED');
  assert.equal((await registrationOf('T001')).status, 'pending');

  for (const bad of ['', 'TOOLONG', 'A-B', 'Đ1']) {
    res = await put('/admin/settings').send({ sbdPrefix: bad });
    assertError(res, 400, 'VALIDATION_ERROR');
  }
  assertError(
    await put('/admin/settings').send({ lookupOpen: 'yes' }),
    400,
    'VALIDATION_ERROR',
  );

  let settings = await setSettings({ sbdPrefix: 'XX' });
  assert.equal(settings.sbdPrefix, 'XX');
  assert.equal(settings.sbdPrefixLocked, false);
  settings = await setSettings({ sbdPrefix: ' va ' }); // chưa khóa → đổi được
  assert.equal(settings.sbdPrefix, 'VA');
  assert.equal(settings.sbdPrefixLocked, false);
  assert.equal(settings.lookupOpen, true);

  res = await post('/admin/registrations/approve').send({ ids: [] });
  assertError(res, 400, 'VALIDATION_ERROR');
  res = await post('/admin/registrations/approve').send({});
  assertError(res, 400, 'VALIDATION_ERROR');
});

test('admin: duyệt cùng một đăng ký song song → đúng một lần duyệt', async () => {
  const t1 = await registrationOf('T001');
  const results = await Promise.all(
    Array.from({ length: 8 }, () =>
      post('/admin/registrations/approve').send({ ids: [t1.id] }),
    ),
  );
  results.forEach((res) => assert.equal(res.status, 200));
  const approved = results.flatMap((res) => res.body.result.approved);
  const skipped = results.flatMap((res) => res.body.result.skipped);
  assert.equal(approved.length, 1);
  assert.equal(skipped.length, 7);
  skipped.forEach((item) =>
    assert.deepEqual(item, { id: t1.id, reason: 'INVALID_STATUS' }),
  );
  assert.deepEqual(approved[0], {
    id: t1.id,
    sbd: 'T001',
    sbd2: buildSbd2(SECRET, 'VA', 1),
  });
  assert.equal(approved[0].sbd2, 'VA501178'); // vector của bản Python

  // Request thua không được làm hao seq.
  assert.equal((await Counter.findById('registrationSeq')).value, 1);

  const after1 = await registrationOf('T001');
  assert.equal(after1.status, 'approved');
  assert.equal(after1.seq, 1);
  assert.equal(after1.sbd2, 'VA501178');
  assert.equal(after1.approvedBy, ADMIN.email);
  assert.ok(after1.approvedAt);
});

test('admin: mã SBD bị khóa sau khi cấp SBD đầu tiên', async () => {
  const res = await put('/admin/settings').send({ sbdPrefix: 'ZZ' });
  assertError(res, 409, 'SBD_PREFIX_LOCKED');
  // Gửi lại đúng mã cũ kèm trường khác thì không lỗi.
  const settings = await setSettings({ sbdPrefix: 'VA', lookupOpen: true });
  assert.equal(settings.sbdPrefix, 'VA');
  assert.equal(settings.sbdPrefixLocked, true);
});

test('admin: duyệt hàng loạt → seq nối tiếp theo thứ tự gửi, sbd2 là hoán vị', async () => {
  const ids = [];
  for (const sbd of ['T003', 'T002', 'T004']) {
    ids.push((await registrationOf(sbd)).id);
  }
  const t1 = await registrationOf('T001');
  const res = await post('/admin/registrations/approve').send({
    ids: [...ids, t1.id, '000000000000000000000000', 'khong-phai-id', ids[0]],
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(res.body.result.approved, [
    { id: ids[0], sbd: 'T003', sbd2: buildSbd2(SECRET, 'VA', 2) },
    { id: ids[1], sbd: 'T002', sbd2: buildSbd2(SECRET, 'VA', 3) },
    { id: ids[2], sbd: 'T004', sbd2: buildSbd2(SECRET, 'VA', 4) },
  ]);
  assert.deepEqual(res.body.result.skipped, [
    { id: t1.id, reason: 'INVALID_STATUS' },
    { id: '000000000000000000000000', reason: 'NOT_FOUND' },
    { id: 'khong-phai-id', reason: 'NOT_FOUND' },
  ]);
  assert.equal((await registrationOf('T002')).seq, 3);
  res.body.result.approved.forEach((item, index) => {
    assert.match(item.sbd2, /^VA\d{6}$/);
    assert.equal(decodeSbd2(SECRET, 'VA', item.sbd2), index + 2);
  });
});

test('admin: duyệt song song nhiều đăng ký khác nhau → seq không trùng, không lỗ', async () => {
  const ids = [];
  for (const sbd of ['T005', 'T006', 'T007']) {
    ids.push((await registrationOf(sbd)).id);
  }
  const results = await Promise.all(
    // mỗi id được gửi trong 3 request đồng thời
    [...ids, ...ids, ...ids].map((id) =>
      post('/admin/registrations/approve').send({ ids: [id] }),
    ),
  );
  const approved = results.flatMap((res) => res.body.result.approved);
  assert.equal(approved.length, 3);

  const docs = await Registration.find({ status: 'approved' }).lean();
  assert.deepEqual(
    docs.map((doc) => doc.seq).sort((a, b) => a - b),
    [1, 2, 3, 4, 5, 6, 7],
  );
  assert.equal(new Set(docs.map((doc) => doc.sbd2)).size, 7);
  docs.forEach((doc) => {
    assert.equal(doc.sbd2, buildSbd2(SECRET, 'VA', doc.seq));
  });
  assert.equal((await Counter.findById('registrationSeq')).value, 7);

  // Unique index là chốt chặn cuối: không thể ghi trùng seq / sbd2.
  const pending = await Registration.findOne({ sbd: 'T008' });
  await assert.rejects(
    Registration.updateOne({ _id: pending._id }, { seq: 1 }),
    (err) => err.code === 11000,
  );
  await assert.rejects(
    Registration.updateOne({ _id: pending._id }, { sbd2: 'VA501178' }),
    (err) => err.code === 11000,
  );
});

test('đã duyệt: ALREADY_APPROVED, tra cứu thấy SBD vòng 2', async () => {
  let res = await pub('/registrations/check', { sbd: 'T001' });
  assert.equal(res.body.result.eligible, false);
  assert.equal(res.body.result.reason, 'ALREADY_APPROVED');
  assert.equal(res.body.result.registration.status, 'approved');
  assert.equal(res.body.result.registration.sbd2, 'VA501178');
  assertError(
    await pub('/registrations', submission('T001')),
    409,
    'ALREADY_APPROVED',
  );

  res = await pub('/lookup', { sbd: 'T001' });
  assert.deepEqual(res.body.result.registration, {
    status: 'approved',
    sbd2: 'VA501178',
    rejectReason: null,
  });

  // Đóng đăng ký: thí sinh đã duyệt vẫn thấy trạng thái của mình.
  await setSettings({ registrationOpen: false });
  res = await pub('/registrations/check', { sbd: 'T001' });
  assert.equal(res.body.result.reason, 'ALREADY_APPROVED');
  assert.equal(res.body.result.registration.sbd2, 'VA501178');
  await setSettings({ registrationOpen: true });
});

test('từ chối rồi gửi lại', async () => {
  const t8 = await registrationOf('T008');
  let res = await post(`/admin/registrations/${t8.id}/reject`).send({});
  assertError(res, 400, 'VALIDATION_ERROR');

  res = await post(`/admin/registrations/${t8.id}/reject`).send({
    reason: 'Sai ngày sinh',
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.result.status, 'rejected');
  assert.equal(res.body.result.rejectReason, 'Sai ngày sinh');
  assert.equal(res.body.result.sbd2, null);
  assert.equal(res.body.result.original.fullName, 'Thí Sinh 8');

  // Chỉ từ chối được đăng ký pending
  res = await post(`/admin/registrations/${t8.id}/reject`).send({
    reason: 'x',
  });
  assertError(res, 409, 'INVALID_STATUS');
  const t1 = await registrationOf('T001');
  res = await post(`/admin/registrations/${t1.id}/reject`).send({
    reason: 'x',
  });
  assertError(res, 409, 'INVALID_STATUS');
  res = await post('/admin/registrations/000000000000000000000000/reject').send(
    { reason: 'x' },
  );
  assertError(res, 404, 'REGISTRATION_NOT_FOUND');
  res = await post('/admin/registrations/abc/reject').send({ reason: 'x' });
  assertError(res, 400, 'INVALID_ID');

  // Đăng ký bị từ chối không duyệt được
  res = await post('/admin/registrations/approve').send({ ids: [t8.id] });
  assert.deepEqual(res.body.result, {
    approved: [],
    skipped: [{ id: t8.id, reason: 'INVALID_STATUS' }],
  });

  res = await pub('/registrations/check', { sbd: 'T008' });
  assert.equal(res.body.result.eligible, true);
  assert.equal(res.body.result.reason, null);
  assert.equal(res.body.result.registration.status, 'rejected');
  assert.equal(res.body.result.registration.rejectReason, 'Sai ngày sinh');
  res = await pub('/lookup', { sbd: 'T008' });
  assert.equal(res.body.result.registration.rejectReason, 'Sai ngày sinh');

  // Gửi lại: cùng bản ghi, về pending, xóa lý do
  res = await pub('/registrations', submission('T008', { dob: '2014-09-06' }));
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(await Registration.countDocuments({ sbd: 'T008' }), 1);
  const again = await registrationOf('T008');
  assert.equal(again.id, t8.id);
  assert.equal(again.status, 'pending');
  assert.equal(again.rejectReason, null);
  assert.equal(again.dob, '2014-09-06');
  assert.deepEqual(again.changedFields, ['dob']);

  // Duyệt sau khi gửi lại → seq kế tiếp
  res = await post('/admin/registrations/approve').send({ ids: [t8.id] });
  assert.deepEqual(res.body.result.approved, [
    { id: t8.id, sbd: 'T008', sbd2: buildSbd2(SECRET, 'VA', 8) },
  ]);
});

test('import vòng 2 với replace: bỏ thí sinh ngoài file, giữ người đã đăng ký', async () => {
  // Đang đạt: T001–T008 (đều đã duyệt). Thêm T009, T010 đạt nhưng chưa đăng ký.
  await Candidate.updateMany(
    { sbd: { $in: ['T009', 'T010'] } },
    { round2Qualified: true },
  );
  const file = [['SBD'], ['T001'], ['T009'], ['T011']];

  let res = await importFile(
    '/admin/round2/import?dryRun=true&replace=true',
    file,
  );
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const expected = {
    total: 3,
    matched: 3,
    alreadyQualified: 2,
    toUnqualify: 1, // T010
    keptBecauseRegistered: [
      'T002',
      'T003',
      'T004',
      'T005',
      'T006',
      'T007',
      'T008',
    ],
    errors: [],
  };
  assert.deepEqual(res.body.result, { dryRun: true, ...expected });
  assert.equal(await Candidate.countDocuments({ round2Qualified: true }), 10);

  // Không có replace thì không ai bị bỏ
  res = await importFile('/admin/round2/import?dryRun=true', file);
  assert.equal(res.body.result.toUnqualify, 0);
  assert.deepEqual(res.body.result.keptBecauseRegistered, []);

  res = await importFile('/admin/round2/import?replace=true', file);
  assert.deepEqual(res.body.result, { dryRun: false, ...expected });
  const qualified = await Candidate.find({ round2Qualified: true }).distinct(
    'sbd',
  );
  assert.deepEqual(qualified.sort(), [
    'T001',
    'T002',
    'T003',
    'T004',
    'T005',
    'T006',
    'T007',
    'T008',
    'T009',
    'T011',
  ]);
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
  assert.equal(first.certificate, null);
  assert.equal(first.registration.status, 'approved');
  assert.equal(first.registration.sbd2, 'VA501178');
  assert.ok(first.registration.id && first.id && first.createdAt);

  res = await get('/admin/candidates?limit=500');
  assert.equal(res.body.result.limit, 100);
  res = await get('/admin/candidates?round2Qualified=false');
  assert.deepEqual(
    res.body.result.items.map((c) => c.sbd),
    ['T010', 'T012'],
  );
  assert.equal(res.body.result.items[0].registration, null);
  res = await get(`/admin/candidates?region=${encodeURIComponent('Miền Nam')}`);
  assert.equal(res.body.result.total, 6);
  res = await get('/admin/candidates?search=t01');
  assert.equal(res.body.result.total, 3);
  res = await get(`/admin/candidates?search=${encodeURIComponent('sinh 12')}`);
  assert.equal(res.body.result.total, 1);
  res = await get('/admin/candidates?search=.*');
  assert.equal(res.body.result.total, 0); // ký tự regex được coi là chữ thường
  res = await get('/admin/candidates?hasCertificate=true');
  assert.equal(res.body.result.total, 0);

  res = await get('/admin/stats');
  assert.deepEqual(res.body.result, {
    candidates: 12,
    round2Qualified: 10,
    certificates: 0,
    registrations: { pending: 0, approved: 8, rejected: 0 },
  });
});

test('admin: sửa / xóa thí sinh', async () => {
  const list = await get('/admin/candidates?limit=100');
  const byId = Object.fromEntries(
    list.body.result.items.map((c) => [c.sbd, c.id]),
  );

  let res = await patch(`/admin/candidates/${byId.T012}`).send({
    fullName: 'Thí Sinh Mười Hai',
    round2Qualified: true,
    dob: '2013-12-01',
    grade: 6,
    khongCo: 'bị bỏ qua',
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.result.fullName, 'Thí Sinh Mười Hai');
  assert.equal(res.body.result.round2Qualified, true);
  assert.equal(res.body.result.grade, '6');
  assert.equal(res.body.result.khongCo, undefined);

  res = await patch(`/admin/candidates/${byId.T012}`).send({
    dob: '01/12/2013',
  });
  assertError(res, 400, 'VALIDATION_ERROR');
  res = await patch(`/admin/candidates/${byId.T012}`).send({});
  assertError(res, 400, 'VALIDATION_ERROR');
  res = await patch(`/admin/candidates/${byId.T012}`).send({ sbd: 't010' });
  assertError(res, 409, 'SBD_EXISTS');
  res = await patch(`/admin/candidates/${byId.T001}`).send({ sbd: 'T999' });
  assertError(res, 409, 'CANDIDATE_HAS_REGISTRATION');
  res = await patch(`/admin/candidates/${byId.T012}`).send({ sbd: ' t 112 ' });
  assert.equal(res.body.result.sbd, 'T112');
  res = await patch('/admin/candidates/abc').send({ fullName: 'x' });
  assertError(res, 400, 'INVALID_ID');
  res = await patch('/admin/candidates/000000000000000000000000').send({
    fullName: 'x',
  });
  assertError(res, 404, 'NOT_FOUND');

  res = await del(`/admin/candidates/${byId.T001}`);
  assertError(res, 409, 'CANDIDATE_HAS_REGISTRATION');
  res = await del(`/admin/candidates/${byId.T012}`);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.result, { id: byId.T012 });
  assert.equal(await Candidate.countDocuments(), 11);
  res = await del(`/admin/candidates/${byId.T012}`);
  assertError(res, 404, 'NOT_FOUND');
});

test('admin: xuất Excel thí sinh và đăng ký', async () => {
  let res = await get('/admin/candidates/export?round2Qualified=true')
    .buffer()
    .parse(binary);
  assert.equal(res.status, 200);
  assert.match(res.headers['content-type'], /spreadsheetml/);
  assert.match(
    res.headers['content-disposition'],
    /^attachment; filename="?[\w.-]+\.xlsx"?$/,
  );
  let rows = await readXlsx(res.body);
  assert.deepEqual(rows[0].slice(0, 10), ROUND1_HEADER);
  assert.deepEqual(rows[0].slice(10), [
    'Vào vòng 2',
    'Chứng chỉ',
    'Trạng thái đăng ký',
    'SBD vòng 2',
  ]);
  assert.equal(rows.length, 11);
  assert.deepEqual(rows[1].slice(0, 4), [
    'Miền Bắc',
    'T001',
    'Thí Sinh 1',
    '05/09/2014',
  ]);
  assert.equal(rows[1][8], PHONE);
  assert.deepEqual(rows[1].slice(10), [
    'Có',
    'Chưa có',
    'Đã duyệt',
    'VA501178',
  ]);

  // File xuất ra import lại được (cột thừa bị bỏ qua)
  const reimport = await post('/admin/candidates/import?dryRun=true').attach(
    'file',
    res.body,
    'export.xlsx',
  );
  assert.equal(reimport.status, 200, JSON.stringify(reimport.body));
  assert.deepEqual(
    [reimport.body.result.toUpdate, reimport.body.result.errors.length],
    [10, 0],
  );

  res = await get('/admin/registrations/export?status=approved')
    .buffer()
    .parse(binary);
  assert.equal(res.status, 200);
  rows = await readXlsx(res.body);
  assert.deepEqual(rows[0].slice(0, 3), [
    'SBD vòng 1',
    'SBD vòng 2',
    'Trạng thái',
  ]);
  assert.equal(rows.length, 9);
  // Sắp theo seq
  assert.deepEqual(rows[1].slice(0, 5), [
    'T001',
    'VA501178',
    'Đã duyệt',
    'Miền Bắc',
    'Thí Sinh Một',
  ]);
  assert.equal(rows[1][10], PHONE);
  assert.equal(rows[1][12], 'Họ tên, Trường');
  assert.equal(rows[2][0], 'T003');

  res = await get('/admin/registrations/export?status=rejected')
    .buffer()
    .parse(binary);
  assert.equal((await readXlsx(res.body)).length, 1);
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
  assert.equal(res.body.result.registration.status, 'approved');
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

test('duyệt: đăng ký bị kẹt giữa chừng được cấp bù SBD ở lần duyệt sau', async () => {
  const admin = await Admin.findOne({ email: ADMIN.email });
  const [stuckCandidate, freshCandidate, nextCandidate] =
    await Candidate.create(
      ['K001', 'K002', 'K003'].map((sbd) => ({
        sbd,
        fullName: `Kẹt ${sbd}`,
        round2Qualified: true,
      })),
    );
  const base = { fullName: 'x', status: 'approved', approvedBy: admin._id };
  // Giữ chỗ từ 2 phút trước nhưng chưa có seq (tiến trình chết giữa chừng).
  const stuck = await Registration.create({
    ...base,
    candidate: stuckCandidate._id,
    sbd: 'K001',
    approvedAt: new Date(Date.now() - 2 * 60 * 1000),
  });
  // Vừa giữ chỗ xong (request khác đang xử lý) → không được đụng vào.
  const fresh = await Registration.create({
    ...base,
    candidate: freshCandidate._id,
    sbd: 'K002',
    approvedAt: new Date(),
  });
  const next = await Registration.create({
    candidate: nextCandidate._id,
    sbd: 'K003',
    fullName: 'x',
  });

  const res = await post('/admin/registrations/approve').send({
    ids: [String(next._id)],
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.result.approved[0].sbd2, buildSbd2(SECRET, 'VA', 10));

  const repaired = await Registration.findById(stuck._id).lean();
  assert.equal(repaired.seq, 9);
  assert.equal(repaired.sbd2, buildSbd2(SECRET, 'VA', 9));
  assert.equal((await Registration.findById(fresh._id).lean()).seq, null);

  await Registration.deleteMany({ sbd: { $in: ['K001', 'K002', 'K003'] } });
  await Candidate.deleteMany({ sbd: { $in: ['K001', 'K002', 'K003'] } });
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
