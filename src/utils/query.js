const escapeRegex = (text) =>
  String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Regex tìm kiếm "chứa", không phân biệt hoa thường; null nếu chuỗi rỗng.
const containsRegex = (text) => {
  const value = String(text ?? '').trim();
  return value ? new RegExp(escapeRegex(value), 'i') : null;
};

// page từ 1; limit mặc định 10, tối đa 100.
const parsePagination = (query = {}) => {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(
    100,
    Math.max(1, Number.parseInt(query.limit, 10) || 10),
  );
  return { page, limit, skip: (page - 1) * limit };
};

// 'true' / 'false' → boolean; còn lại → undefined (không lọc).
const parseBool = (value) => {
  if (value === true || value === 'true') return true;
  if (value === false || value === 'false') return false;
  return undefined;
};

module.exports = { escapeRegex, containsRegex, parsePagination, parseBool };
