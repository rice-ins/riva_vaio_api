// Sinh dữ liệu mẫu (giả) vào samples/: npm run samples
//   - danh-sach-vong-1.xlsx : ~200 thí sinh, đúng tiêu đề trong docs/API.md
//   - danh-sach-vong-2.xlsx : ~40 SBD trong số đó
//   - chung-chi/<SBD>.pdf   : vài file PDF nhỏ hợp lệ
const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');
const { ROUND1_COLUMNS } = require('../src/constants');

const OUT_DIR = path.resolve(__dirname, '../samples');
const TOTAL = 200;
const ROUND2 = 40;
const PDFS = 8;

// Bộ sinh số giả ngẫu nhiên cố định → mỗi lần chạy ra cùng dữ liệu.
let seed = 20261221;
const random = () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};
const pick = (list) => list[Math.floor(random() * list.length)];
const pad = (n, len = 2) => String(n).padStart(len, '0');

const LAST = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng', 'Vũ', 'Đặng', 'Bùi'];
const MIDDLE = ['Văn', 'Thị', 'Minh', 'Ngọc', 'Gia', 'Đức', 'Thanh', 'Bảo'];
const FIRST = [
  'An',
  'Bình',
  'Châu',
  'Dũng',
  'Giang',
  'Hà',
  'Khoa',
  'Linh',
  'Minh',
  'Ngân',
  'Phúc',
  'Quân',
  'Trang',
  'Vy',
];
const PLACES = [
  { region: 'Miền Bắc', province: 'Hà Nội', code: 'HN' },
  { region: 'Miền Bắc', province: 'Hải Phòng', code: 'HP' },
  { region: 'Miền Trung', province: 'Đà Nẵng', code: 'DN' },
  { region: 'Miền Trung', province: 'Nghệ An', code: 'NA' },
  { region: 'Miền Nam', province: 'TP. Hồ Chí Minh', code: 'SG' },
  { region: 'Miền Nam', province: 'Cần Thơ', code: 'CT' },
];
const SCHOOLS = ['Lê Quý Đôn', 'Nguyễn Du', 'Chu Văn An', 'Trần Phú'];

const slug = (text) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();

const makeCandidate = (index) => {
  const place = pick(PLACES);
  const grade = 3 + Math.floor(random() * 7); // khối 3–9
  const first = pick(FIRST);
  const fullName = `${pick(LAST)} ${pick(MIDDLE)} ${first}`;
  const parentName = `${pick(LAST)} ${pick(MIDDLE)} ${pick(FIRST)}`;
  const level = grade <= 5 ? 'Tiểu học' : 'THCS';
  return {
    region: place.region,
    sbd: `${place.code}${pad(index, 5)}`,
    fullName,
    dob: `${pad(1 + Math.floor(random() * 28))}/${pad(1 + Math.floor(random() * 12))}/${2026 - 6 - grade}`,
    grade,
    school: `Trường ${level} ${pick(SCHOOLS)}`,
    province: place.province,
    parentName,
    phone: `09${pad(Math.floor(random() * 1e8), 8)}`,
    email: `${slug(first)}${index}@example.com`,
  };
};

// PDF một trang tối giản, hợp lệ (có bảng xref đúng offset).
const tinyPdf = (text) => {
  const stream = `BT /F1 20 Tf 60 400 Td (${text}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 420] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let body = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => {
    const offset = body.length;
    body += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  offsets.forEach((offset) => {
    body += `${pad(offset, 10)} 00000 n \n`;
  });
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
};

const writeXlsx = async (fileName, headers, rows) => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Sheet1');
  sheet.addRow(headers);
  rows.forEach((row) => sheet.addRow(row));
  sheet.columns.forEach((column) => {
    // eslint-disable-next-line no-param-reassign
    column.width = 20;
  });
  await workbook.xlsx.writeFile(path.join(OUT_DIR, fileName));
};

const main = async () => {
  fs.mkdirSync(path.join(OUT_DIR, 'chung-chi'), { recursive: true });
  const candidates = Array.from({ length: TOTAL }, (_, i) =>
    makeCandidate(i + 1),
  );

  await writeXlsx(
    'danh-sach-vong-1.xlsx',
    ROUND1_COLUMNS.map(({ header }) => header),
    candidates.map((c) => ROUND1_COLUMNS.map(({ field }) => c[field])),
  );

  // Cứ 5 thí sinh lấy 1 → 40 thí sinh vào vòng 2.
  const qualified = candidates
    .filter((_, i) => i % (TOTAL / ROUND2) === 0)
    .slice(0, ROUND2);
  await writeXlsx(
    'danh-sach-vong-2.xlsx',
    ['SBD', 'Họ tên'],
    qualified.map((c) => [c.sbd, c.fullName]),
  );

  candidates.slice(0, PDFS).forEach((c) => {
    fs.writeFileSync(
      path.join(OUT_DIR, 'chung-chi', `${c.sbd}.pdf`),
      tinyPdf(`Chung chi mau - SBD ${c.sbd}`),
    );
  });

  console.log(
    `Đã tạo ${TOTAL} thí sinh, ${qualified.length} SBD vào vòng 2, ${PDFS} chứng chỉ mẫu trong ${OUT_DIR}`,
  );
};

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
