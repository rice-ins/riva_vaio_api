const ExcelJS = require('exceljs');
const { createError } = require('../errors');

// Chuẩn hóa tiêu đề cột để so khớp: NFC, bỏ mọi khoảng trắng, chữ thường.
const normalizeHeader = (text) =>
  String(text ?? '')
    .normalize('NFC')
    .replace(/\s+/g, '')
    .toLowerCase();

// Giá trị "thật" của ô: gỡ công thức, rich text, hyperlink.
const cellValue = (cell) => {
  let v = cell.value;
  for (let i = 0; i < 3 && v && typeof v === 'object'; i += 1) {
    if (v instanceof Date) break;
    if (Array.isArray(v.richText)) {
      v = v.richText.map((part) => part.text).join('');
    } else if ('result' in v) {
      v = v.result;
    } else if ('text' in v) {
      v = v.text;
    } else {
      v = null; // ô lỗi (#N/A …) hoặc công thức chưa có kết quả
    }
  }
  return v ?? null;
};

// Ô → chuỗi đã trim. Số giữ nguyên dạng chuỗi (ô chữ không mất số 0 đầu).
const cellText = (cell) => {
  const v = cellValue(cell);
  if (v === null) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).normalize('NFC').trim();
};

// Đọc sheet đầu tiên của file .xlsx.
// → { headers: Map<tiêu đề chuẩn hóa, số cột>, rows: [{ number, cell(col) }] }
// Dòng 1 là tiêu đề; dòng trống hoàn toàn bị bỏ qua.
const readFirstSheet = async (buffer) => {
  const workbook = new ExcelJS.Workbook();
  try {
    // Chữ ký zip "PK" — tránh đưa file rác vào bộ đọc.
    if (
      !buffer ||
      buffer.length < 4 ||
      buffer.toString('latin1', 0, 2) !== 'PK'
    )
      throw new Error('not a zip');
    await workbook.xlsx.load(buffer);
  } catch (err) {
    throw createError(
      'INVALID_FILE',
      'Không đọc được file. Vui lòng dùng file Excel định dạng .xlsx',
    );
  }
  const sheet = workbook.worksheets[0];
  if (!sheet)
    throw createError('INVALID_FILE', 'File Excel không có sheet nào');

  const headers = new Map();
  sheet.getRow(1).eachCell((cell, col) => {
    const key = normalizeHeader(cellText(cell));
    if (key && !headers.has(key)) headers.set(key, col);
  });

  const rows = [];
  sheet.eachRow({ includeEmpty: false }, (row, number) => {
    if (number === 1) return;
    let empty = true;
    row.eachCell((cell) => {
      if (cellText(cell)) empty = false;
    });
    if (!empty) rows.push({ number, cell: (col) => row.getCell(col) });
  });
  return { headers, rows };
};

// Tìm số cột theo tiêu đề; trả danh sách tiêu đề bị thiếu.
const resolveColumns = (headers, columns) => {
  const map = {};
  const missing = [];
  columns.forEach(({ field, header }) => {
    const col = headers.get(normalizeHeader(header));
    if (col) map[field] = col;
    else missing.push(header);
  });
  return { map, missing };
};

// Tạo file .xlsx một sheet từ danh sách cột { header, width } và các dòng.
const buildWorkbookBuffer = async (sheetName, columns, rows) => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(sheetName);
  sheet.columns = columns.map(({ header, width }) => ({
    header,
    width: width || 18,
  }));
  sheet.getRow(1).font = { bold: true };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  rows.forEach((row) => sheet.addRow(row));
  return Buffer.from(await workbook.xlsx.writeBuffer());
};

const XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

module.exports = {
  normalizeHeader,
  cellValue,
  cellText,
  readFirstSheet,
  resolveColumns,
  buildWorkbookBuffer,
  XLSX_MIME,
};
