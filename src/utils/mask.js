const DOT = '•';

// '0912345567' → '09•••••567'
const maskPhone = (phone) => {
  const value = String(phone ?? '').trim();
  if (!value) return '';
  if (value.length <= 5) return DOT.repeat(value.length);
  return `${value.slice(0, 2)}${DOT.repeat(value.length - 5)}${value.slice(-3)}`;
};

// 'nguyenvana@gmail.com' → 'ng•••@gmail.com'
const maskEmail = (email) => {
  const value = String(email ?? '').trim();
  if (!value) return '';
  const at = value.lastIndexOf('@');
  if (at <= 0) return DOT.repeat(3);
  const local = value.slice(0, at);
  const shown = local.length > 2 ? local.slice(0, 2) : local.slice(0, 1);
  return `${shown}${DOT.repeat(3)}${value.slice(at)}`;
};

// Giá trị đã che gửi ngược lên (frontend điền sẵn) được coi như để trống.
const isMasked = (value) => String(value ?? '').includes(DOT);

module.exports = { maskPhone, maskEmail, isMasked };
