const { Candidate, Registration } = require('../models');
const { ROUND1_COLUMNS, REGISTRATION_STATUS } = require('../constants');
const { createError } = require('../errors');
const {
  readFirstSheet,
  resolveColumns,
  cellText,
  cellValue,
} = require('../utils/excel');
const { parseDobCell } = require('../utils/date');
const { normalizeSbd } = require('../utils/sbd');

const BATCH = 1000;

const bulkWriteInBatches = async (operations) => {
  for (let i = 0; i < operations.length; i += BATCH) {
    await Candidate.bulkWrite(operations.slice(i, i + BATCH), {
      ordered: false,
    });
  }
};

const existingSbds = async (sbds) => {
  const found = new Set();
  for (let i = 0; i < sbds.length; i += 5000) {
    const docs = await Candidate.find(
      { sbd: { $in: sbds.slice(i, i + 5000) } },
      { sbd: 1 },
    ).lean();
    docs.forEach((doc) => found.add(doc.sbd));
  }
  return found;
};

// Số điện thoại: ô kiểu số bị Excel bỏ số 0 đầu (912345678) → thêm lại.
const phoneText = (cell) => {
  const text = cellText(cell).replace(/[\s.-]/g, '');
  return typeof cellValue(cell) === 'number' && /^[1-9]\d{8}$/.test(text)
    ? `0${text}`
    : text;
};

const parseRound1Row = (row, columns) => {
  const text = (field) => cellText(row.cell(columns[field]));
  const data = {
    region: text('region'),
    sbd: normalizeSbd(text('sbd')),
    fullName: text('fullName'),
    dob: parseDobCell(cellValue(row.cell(columns.dob))),
    grade: text('grade'),
    school: text('school'),
    province: text('province'),
    parentName: text('parentName'),
    phone: phoneText(row.cell(columns.phone)),
    email: text('email').toLowerCase(),
  };
  const problems = [];
  if (!data.sbd) problems.push('Thiếu SBD');
  if (!data.fullName) problems.push('Thiếu họ tên');
  if (data.dob === null) {
    problems.push('Ngày sinh không hợp lệ (cần dạng dd/mm/yyyy)');
  }
  return { data, problems };
};

// Import danh sách thí sinh vòng 1 (upsert theo SBD).
const importRound1 = async (buffer, { dryRun }) => {
  const { headers, rows } = await readFirstSheet(buffer);
  const { map: columns, missing } = resolveColumns(headers, ROUND1_COLUMNS);
  if (missing.length) {
    throw createError(
      'INVALID_FILE',
      `File thiếu cột: ${missing.join(', ')}. Dòng 1 phải là tiêu đề.`,
    );
  }

  const errors = [];
  const valid = [];
  const firstRowOf = new Map();
  rows.forEach((row) => {
    const { data, problems } = parseRound1Row(row, columns);
    if (data.sbd) {
      if (firstRowOf.has(data.sbd)) {
        problems.push(`SBD trùng với dòng ${firstRowOf.get(data.sbd)}`);
      } else {
        firstRowOf.set(data.sbd, row.number);
      }
    }
    if (problems.length) {
      errors.push({
        row: row.number,
        sbd: data.sbd,
        message: problems.join('; '),
      });
    } else {
      valid.push(data);
    }
  });

  const existing = await existingSbds(valid.map((item) => item.sbd));
  const toUpdate = valid.filter((item) => existing.has(item.sbd)).length;
  const result = {
    dryRun,
    total: rows.length,
    toInsert: valid.length - toUpdate,
    toUpdate,
    errors,
  };
  if (dryRun) return result;
  if (errors.length) {
    throw createError('IMPORT_HAS_ERRORS', undefined, { result });
  }

  // Chỉ $set các trường thông tin: không đụng round2Qualified, chứng chỉ.
  await bulkWriteInBatches(
    valid.map(({ sbd, ...info }) => ({
      updateOne: {
        filter: { sbd },
        update: { $set: info, $setOnInsert: { round2Qualified: false } },
        upsert: true,
      },
    })),
  );
  return result;
};

// Import danh sách SBD vòng 1 được vào vòng 2.
const importRound2 = async (buffer, { dryRun, replace }) => {
  const { headers, rows } = await readFirstSheet(buffer);
  const { map: columns, missing } = resolveColumns(headers, [
    { field: 'sbd', header: 'SBD' },
  ]);
  if (missing.length) {
    throw createError(
      'INVALID_FILE',
      'File thiếu cột SBD. Dòng 1 phải là tiêu đề.',
    );
  }

  const errors = [];
  const rowOf = new Map(); // SBD → dòng đầu tiên xuất hiện
  rows.forEach((row) => {
    const sbd = normalizeSbd(cellText(row.cell(columns.sbd)));
    if (!sbd) {
      errors.push({ row: row.number, sbd, message: 'Thiếu SBD' });
    } else if (!rowOf.has(sbd)) {
      rowOf.set(sbd, row.number); // SBD lặp lại trong file: bỏ qua bản sau
    }
  });

  const sbds = [...rowOf.keys()];
  const candidates = await Candidate.find(
    { sbd: { $in: sbds } },
    { sbd: 1, round2Qualified: 1 },
  ).lean();
  const found = new Map(candidates.map((c) => [c.sbd, c]));
  rowOf.forEach((row, sbd) => {
    if (!found.has(sbd)) {
      errors.push({ row, sbd, message: 'SBD không có trong danh sách vòng 1' });
    }
  });
  errors.sort((a, b) => a.row - b.row);

  let unqualifyIds = [];
  let keptBecauseRegistered = [];
  if (replace) {
    const others = await Candidate.find(
      { round2Qualified: true, sbd: { $nin: sbds } },
      { sbd: 1 },
    ).lean();
    const registered = new Set(
      (
        await Registration.find(
          {
            candidate: { $in: others.map((c) => c._id) },
            status: {
              $in: [REGISTRATION_STATUS.PENDING, REGISTRATION_STATUS.APPROVED],
            },
          },
          { candidate: 1 },
        ).lean()
      ).map((r) => String(r.candidate)),
    );
    keptBecauseRegistered = others
      .filter((c) => registered.has(String(c._id)))
      .map((c) => c.sbd)
      .sort();
    unqualifyIds = others
      .filter((c) => !registered.has(String(c._id)))
      .map((c) => c._id);
  }

  const result = {
    dryRun,
    total: rows.length,
    matched: candidates.length,
    alreadyQualified: candidates.filter((c) => c.round2Qualified).length,
    toUnqualify: unqualifyIds.length,
    keptBecauseRegistered,
    errors,
  };
  if (dryRun) return result;
  if (errors.length) {
    throw createError('IMPORT_HAS_ERRORS', undefined, { result });
  }

  for (let i = 0; i < sbds.length; i += 5000) {
    await Candidate.updateMany(
      { sbd: { $in: sbds.slice(i, i + 5000) } },
      { $set: { round2Qualified: true } },
    );
  }
  for (let i = 0; i < unqualifyIds.length; i += 5000) {
    await Candidate.updateMany(
      { _id: { $in: unqualifyIds.slice(i, i + 5000) } },
      { $set: { round2Qualified: false } },
    );
  }
  return result;
};

module.exports = { importRound1, importRound2 };
