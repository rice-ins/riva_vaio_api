// Tạo admin: npm run admin:create -- --email x --password y --name z
// Thêm --reset để đặt lại mật khẩu (và tên, nếu truyền) cho admin đã có.
const { parseArgs } = require('node:util');
const config = require('../src/configs');
const db = require('../src/db');
const { Admin } = require('../src/models');
const authService = require('../src/services/auth');

const USAGE =
  'Cách dùng: npm run admin:create -- --email <email> --password <mật khẩu> [--name <tên>] [--reset]';

const main = async () => {
  const { values } = parseArgs({
    options: {
      email: { type: 'string' },
      password: { type: 'string' },
      name: { type: 'string' },
      reset: { type: 'boolean', default: false },
    },
  });
  const email = (values.email || '').trim().toLowerCase();
  const { password, name, reset } = values;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password) {
    throw new Error(USAGE);
  }
  if (password.length < 8) throw new Error('Mật khẩu cần ít nhất 8 ký tự.');

  await db.connect(config.mongoUri);
  const passwordHash = await authService.hashPassword(password);
  const existing = await Admin.findOne({ email });
  if (existing && !reset) {
    throw new Error(
      `Admin ${email} đã tồn tại. Thêm --reset để đặt lại mật khẩu.`,
    );
  }
  if (existing) {
    existing.passwordHash = passwordHash;
    if (name !== undefined) existing.name = name;
    await existing.save();
    console.log(`Đã đặt lại mật khẩu cho admin ${email}.`);
  } else {
    await Admin.create({ email, passwordHash, name: name || '' });
    console.log(`Đã tạo admin ${email}.`);
  }
};

main()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => db.disconnect());
