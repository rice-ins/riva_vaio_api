/* eslint-disable no-console */
// Kiểm tra kho lưu file đang cấu hình (STORAGE_DRIVER): tải một PDF nhỏ lên,
// tải về qua đúng đường mà API dùng, so sánh nội dung rồi xóa.
// Dùng: npm run storage:check
const fs = require('fs');
const path = require('path');
const express = require('express');
const config = require('../src/configs');
const storage = require('../src/utils/storage');
const { ensureDir, randomFileName } = require('../src/utils/files');

const SUBDIR = 'storage-check';
const PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n',
);

const main = async () => {
  console.log(`Kho lưu trữ: ${config.storage.driver}`);
  const filename = randomFileName('.pdf');
  const filePath = path.join(ensureDir(SUBDIR), filename);
  fs.writeFileSync(filePath, PDF);

  const stored = await storage.store(SUBDIR, { path: filePath, filename });
  const info = { ...stored, fileName: 'Kiểm tra.pdf' };
  console.log('1. Tải lên: OK');

  const app = express();
  app.get('/file', (req, res) => storage.send(res, SUBDIR, info));
  app.use((err, req, res, next) => res.status(500).send(err.message)); // eslint-disable-line no-unused-vars
  const server = app.listen(0);
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/file`);
    const body = Buffer.from(await res.arrayBuffer());
    if (!res.ok) throw new Error(`Tải về thất bại: ${body.toString()}`);
    if (!body.equals(PDF)) throw new Error('Nội dung tải về khác file gốc');
    console.log('2. Tải về: OK');
  } finally {
    server.close();
    await storage.remove(SUBDIR, info);
    fs.rmSync(path.dirname(filePath), { recursive: true, force: true });
  }
  console.log('3. Xóa: OK');
};

main().catch((err) => {
  console.error(`LỖI: ${err.message}`, err.details ?? '');
  process.exitCode = 1;
});
