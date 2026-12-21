// Dùng chung cho test tích hợp: MongoDB trong bộ nhớ + thư mục upload tạm.
// PHẢI require file này trước khi require bất cứ thứ gì trong src/.
const fs = require('fs');
const os = require('os');
const path = require('path');

const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vaio-api-test-'));

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret';
process.env.SBD_SECRET = 'test-vector-secret';
process.env.UPLOAD_DIR = uploadDir;
process.env.CLIENT_ORIGIN = 'http://localhost:3000';
// Không để .env của máy dev kéo test ra dịch vụ thật (Cloudinary, Cloudflare).
process.env.STORAGE_DRIVER = 'local';
process.env.CAPTCHA_ENABLED = process.env.CAPTCHA_ENABLED || 'false';
process.env.RATE_LIMIT_PUBLIC_POST_MAX =
  process.env.RATE_LIMIT_PUBLIC_POST_MAX || '100000';
process.env.RATE_LIMIT_PUBLIC_GET_MAX = '100000';
process.env.RATE_LIMIT_LOGIN_MAX = '100000';

const ExcelJS = require('exceljs');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

let mongod;

const startDb = async () => {
  mongod = await MongoMemoryServer.create();
  // eslint-disable-next-line global-require
  await require('../src/db').connect(mongod.getUri('vaio_test'));
};

const stopDb = async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
  fs.rmSync(uploadDir, { recursive: true, force: true });
};

// Mảng các dòng (mảng ô) → buffer .xlsx
const xlsx = async (rows) => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Sheet1');
  rows.forEach((row) => sheet.addRow(row));
  return Buffer.from(await workbook.xlsx.writeBuffer());
};

// Buffer .xlsx → mảng các dòng (giá trị ô)
const readXlsx = async (buffer) => {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const rows = [];
  workbook.worksheets[0].eachRow((row) => rows.push(row.values.slice(1)));
  return rows;
};

const pdf = (text = 'test') => Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`);

// supertest: nhận body nhị phân thành Buffer
const binary = (res, callback) => {
  const chunks = [];
  res.on('data', (chunk) => chunks.push(chunk));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
};

const filesIn = (subdir) => {
  const dir = path.join(uploadDir, subdir);
  return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
};

const ROUND1_HEADER = [
  'Khu vực',
  'SBD',
  'Họ tên',
  'Ngày sinh',
  'Khối',
  'Trường',
  'Tỉnh/TP (ĐK)',
  'Phụ huynh',
  'Số điện thoại',
  'Email',
];

module.exports = {
  uploadDir,
  startDb,
  stopDb,
  xlsx,
  readXlsx,
  pdf,
  binary,
  filesIn,
  ROUND1_HEADER,
};
