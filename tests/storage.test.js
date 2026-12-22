// Kho lưu trữ Cloudinary: SDK và mạng được thay bằng bản giả, không gọi ra ngoài.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { test, mock, after } = require('node:test');
const assert = require('node:assert/strict');

const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vaio-storage-test-'));
process.env.NODE_ENV = 'test';
process.env.UPLOAD_DIR = uploadDir;
process.env.STORAGE_DRIVER = 'cloudinary';
process.env.CLOUDINARY_CLOUD_NAME = 'demo-cloud';
process.env.CLOUDINARY_API_KEY = '123456';
process.env.CLOUDINARY_API_SECRET = 'test-secret';
process.env.CLOUDINARY_FOLDER = '/vaio-test/';

const express = require('express');
const request = require('supertest');
const { v2: cloudinary } = require('cloudinary');
const storage = require('../src/utils/storage');
const { errorHandler } = require('../src/middlewares/errorHandler');

const NAME = `${'ab'.repeat(16)}.pdf`;
const PUBLIC_ID = `vaio-test/certificates/${NAME}`;
const PDF = Buffer.from('%PDF-1.4 noi dung');

const tempFile = () => {
  const filePath = path.join(uploadDir, NAME);
  fs.writeFileSync(filePath, PDF);
  return { path: filePath, filename: NAME };
};

const appSending = (info) => {
  const app = express();
  app.get('/f', (req, res) => storage.send(res, 'certificates', info));
  app.use(errorHandler);
  return app;
};

after(() => fs.rmSync(uploadDir, { recursive: true, force: true }));

test('store: tải lên dạng raw + authenticated rồi xóa file tạm', async () => {
  const upload = mock.method(cloudinary.uploader, 'upload', async () => ({}));
  const file = tempFile();
  const stored = await storage.store('certificates', file);

  assert.deepEqual(stored, { storedName: NAME, storage: 'cloudinary' });
  assert.equal(upload.mock.callCount(), 1);
  const [sentPath, options] = upload.mock.calls[0].arguments;
  assert.equal(sentPath, file.path);
  assert.deepEqual(options, {
    resource_type: 'raw',
    type: 'authenticated',
    public_id: PUBLIC_ID,
    overwrite: false,
  });
  assert.equal(fs.existsSync(file.path), false);
  upload.mock.restore();
});

test('store: Cloudinary lỗi → STORAGE_ERROR, file tạm vẫn bị xóa', async () => {
  const upload = mock.method(cloudinary.uploader, 'upload', async () => {
    throw new Error('boom');
  });
  const file = tempFile();
  await assert.rejects(storage.store('certificates', file), {
    errorCode: 'STORAGE_ERROR',
  });
  assert.equal(fs.existsSync(file.path), false);
  upload.mock.restore();
});

test('exists: file Cloudinary tin theo DB, file local kiểm tra trên đĩa', () => {
  assert.equal(
    storage.exists('certificates', { storedName: NAME, storage: 'cloudinary' }),
    true,
  );
  assert.equal(
    storage.exists('certificates', {
      storedName: '../../etc/passwd',
      storage: 'cloudinary',
    }),
    false,
  );
  assert.equal(storage.exists('certificates', { storedName: NAME }), false);
  assert.equal(storage.exists('certificates', null), false);
});

test('remove: gọi destroy đúng public_id; lỗi Cloudinary không ném ra', async () => {
  const destroy = mock.method(cloudinary.uploader, 'destroy', async () => ({}));
  await storage.remove('certificates', {
    storedName: NAME,
    storage: 'cloudinary',
  });
  assert.deepEqual(destroy.mock.calls[0].arguments, [
    PUBLIC_ID,
    { resource_type: 'raw', type: 'authenticated', invalidate: true },
  ]);
  destroy.mock.restore();

  const failing = mock.method(cloudinary.uploader, 'destroy', async () => {
    throw new Error('boom');
  });
  const logged = mock.method(console, 'error', () => {});
  await storage.remove('certificates', {
    storedName: NAME,
    storage: 'cloudinary',
  });
  assert.equal(logged.mock.callCount(), 1);
  failing.mock.restore();
  logged.mock.restore();
});

test('send: lấy file bằng URL có chữ ký và trả về với tên gốc', async () => {
  const realFetch = global.fetch;
  const urls = [];
  global.fetch = async (url) => {
    urls.push(String(url));
    return new Response(PDF, { headers: { 'content-length': PDF.length } });
  };
  const res = await request(
    appSending({
      storedName: NAME,
      storage: 'cloudinary',
      fileName: 'Chứng chỉ.pdf',
    }),
  )
    .get('/f')
    .buffer(true)
    .parse((r, cb) => {
      const chunks = [];
      r.on('data', (c) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
  global.fetch = realFetch;

  assert.equal(res.status, 200);
  assert.ok(res.body.equals(PDF));
  assert.match(res.headers['content-type'], /application\/pdf/);
  assert.match(
    res.headers['content-disposition'],
    /^attachment;.*filename\*=UTF-8''Ch%E1%BB%A9ng%20ch%E1%BB%89\.pdf/,
  );
  assert.match(
    urls[0],
    new RegExp(
      `^https://res\\.cloudinary\\.com/demo-cloud/raw/authenticated/s--[\\w-]+--/.*${PUBLIC_ID}(\\?.*)?$`,
    ),
  );
});

test('send: CDN chặn PDF (401) → tải qua API private_download_url', async () => {
  const realFetch = global.fetch;
  const urls = [];
  global.fetch = async (url) => {
    urls.push(String(url));
    return String(url).includes('res.cloudinary.com')
      ? new Response('denied', { status: 401 })
      : new Response(PDF);
  };
  const warn = mock.method(console, 'warn', () => {});
  const info = { storedName: NAME, storage: 'cloudinary', fileName: 'a.pdf' };
  const first = await request(appSending(info)).get('/f');
  // Lần sau không thử lại CDN nữa (đã nhớ là bị chặn).
  const second = await request(appSending(info)).get('/f');
  global.fetch = realFetch;
  warn.mock.restore();

  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(urls.length, 3);
  assert.match(urls[0], /^https:\/\/res\.cloudinary\.com\//);
  for (const url of urls.slice(1)) {
    const parsed = new URL(url);
    assert.equal(
      `${parsed.origin}${parsed.pathname}`,
      'https://api.cloudinary.com/v1_1/demo-cloud/raw/download',
    );
    assert.equal(parsed.searchParams.get('public_id'), PUBLIC_ID);
    assert.equal(parsed.searchParams.get('type'), 'authenticated');
    assert.ok(parsed.searchParams.get('signature'));
    assert.ok(
      Number(parsed.searchParams.get('expires_at')) > Date.now() / 1000,
    );
  }
  assert.equal(warn.mock.callCount(), 1);
});

test('send: Cloudinary trả lỗi → 502 STORAGE_ERROR, không lộ URL', async () => {
  const realFetch = global.fetch;
  global.fetch = async () => new Response('denied', { status: 401 });
  const res = await request(
    appSending({ storedName: NAME, storage: 'cloudinary', fileName: 'a.pdf' }),
  ).get('/f');
  global.fetch = realFetch;

  assert.equal(res.status, 502);
  assert.equal(res.body.errorCode, 'STORAGE_ERROR');
  assert.doesNotMatch(JSON.stringify(res.body), /cloudinary\.com/);
});
