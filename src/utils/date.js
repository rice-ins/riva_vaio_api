const pad = (n, len = 2) => String(n).padStart(len, '0');

const MIN_YEAR = 1900;

// Ngày có thật (không nhận 31/02, 30/02 …) và năm hợp lý.
const isRealDate = (y, m, d) => {
  if (![y, m, d].every(Number.isInteger)) return false;
  if (y < MIN_YEAR || y > new Date().getFullYear()) return false;
  const date = new Date(Date.UTC(y, m - 1, d));
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  );
};

const toYmd = (y, m, d) => `${pad(y, 4)}-${pad(m)}-${pad(d)}`;

// 'YYYY-MM-DD' hợp lệ?
const isValidYmd = (value) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? ''));
  return !!match && isRealDate(+match[1], +match[2], +match[3]);
};

// Ô ngày sinh trong Excel → 'YYYY-MM-DD'.
// Nhận ô kiểu ngày (Date), chữ dd/mm/yyyy (cũng nhận dấu - hoặc .) hoặc
// yyyy-mm-dd. Trả '' nếu ô trống, null nếu không hợp lệ.
const parseDobCell = (value) => {
  if (value === null || value === undefined || value === '') return '';
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    const [y, m, d] = [
      value.getUTCFullYear(),
      value.getUTCMonth() + 1,
      value.getUTCDate(),
    ];
    return isRealDate(y, m, d) ? toYmd(y, m, d) : null;
  }
  const text = String(value).trim();
  if (!text) return '';
  let match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text);
  if (match) {
    const [d, m, y] = [+match[1], +match[2], +match[3]];
    return isRealDate(y, m, d) ? toYmd(y, m, d) : null;
  }
  match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  if (match) {
    const [y, m, d] = [+match[1], +match[2], +match[3]];
    return isRealDate(y, m, d) ? toYmd(y, m, d) : null;
  }
  return null;
};

// 'YYYY-MM-DD' → 'dd/mm/yyyy' (để xuất Excel).
const ymdToDmy = (value) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? ''));
  return match ? `${match[3]}/${match[2]}/${match[1]}` : '';
};

// Thời điểm → 'dd/mm/yyyy HH:MM' theo giờ Việt Nam (để xuất Excel).
const formatDateTime = (date) => {
  if (!date) return '';
  const vn = new Date(new Date(date).getTime() + 7 * 60 * 60 * 1000);
  return `${pad(vn.getUTCDate())}/${pad(vn.getUTCMonth() + 1)}/${vn.getUTCFullYear()} ${pad(vn.getUTCHours())}:${pad(vn.getUTCMinutes())}`;
};

module.exports = { isValidYmd, parseDobCell, ymdToDmy, formatDateTime };
