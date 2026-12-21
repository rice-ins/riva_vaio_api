const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const config = require('../configs');
const { Admin } = require('../models');
const { createError } = require('../errors');

// Hash giả để thời gian phản hồi không lộ email có tồn tại hay không.
const DUMMY_HASH = bcrypt.hashSync('dummy-password', 10);

const hashPassword = (password) => bcrypt.hash(password, 10);

const login = async ({ email, password }) => {
  const admin = await Admin.findOne({ email: email.toLowerCase().trim() });
  const ok = await bcrypt.compare(
    password,
    admin ? admin.passwordHash : DUMMY_HASH,
  );
  if (!admin || !ok) throw createError('INVALID_CREDENTIALS');
  const accessToken = jwt.sign({ sub: String(admin._id) }, config.jwtSecret, {
    expiresIn: config.jwtExpiresIn,
  });
  return { accessToken };
};

// Token → admin; ném UNAUTHORIZED nếu token sai / hết hạn / admin đã bị xóa.
const authenticate = async (token) => {
  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret);
  } catch (err) {
    throw createError('UNAUTHORIZED');
  }
  const admin = await Admin.findById(payload.sub).catch(() => null);
  if (!admin) throw createError('UNAUTHORIZED');
  return admin;
};

const profile = (admin) => ({
  id: String(admin._id),
  email: admin.email,
  name: admin.name,
});

module.exports = { hashPassword, login, authenticate, profile };
