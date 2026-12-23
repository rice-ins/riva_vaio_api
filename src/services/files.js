// Chứng chỉ (PDF theo thí sinh) và sổ tay (một PDF chung).
const path = require('path');
const { Candidate, Setting } = require('../models');
const {
  UPLOAD_SUBDIR,
  SETTINGS_ID,
  CERTIFICATE_FIELDS,
} = require('../constants');
const { createError } = require('../errors');
const { normalizeSbd } = require('../utils/sbd');
const { removeFile, isPdfFile, decodeOriginalName } = require('../utils/files');
const storage = require('../utils/storage');
const settingsService = require('./settings');
const candidatesService = require('./candidates');
const publicService = require('./public');
const serialize = require('./serializers');

const { CERTIFICATES, HANDBOOK } = UPLOAD_SUBDIR;

// Số file đẩy lên kho lưu trữ cùng lúc trong một lần tải chứng chỉ.
const STORE_CONCURRENCY = 5;

// Thứ controller cần để gửi file: respond.sendStoredFile(res, { subdir, file }).
const downloadable = (subdir, file, notFoundCode) => {
  if (!storage.exists(subdir, file)) throw createError(notFoundCode);
  return { subdir, file };
};

// Chạy worker cho từng phần tử, tối đa `limit` phần tử cùng lúc.
const eachLimit = async (items, limit, worker) => {
  const queue = [...items];
  const run = async () => {
    while (queue.length) await worker(queue.shift()); // eslint-disable-line no-await-in-loop
  };
  await Promise.all(Array.from({ length: limit }, run));
};

// Chuỗi JSON { "<SBD>": { fullName, grade, school } } → Map SBD → thông tin.
const parsePrinted = (raw) => {
  if (!raw) return new Map();
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    data = null;
  }
  const valid = (info) => info && typeof info === 'object';
  if (!valid(data) || !Object.values(data).every(valid)) {
    throw createError('VALIDATION_ERROR', 'Trường printed không hợp lệ');
  }
  return new Map(
    Object.entries(data).map(([sbd, info]) => [normalizeSbd(sbd), info]),
  );
};

// Giấy vừa lưu có in khác thông tin hiện tại không. Tính ngay trong lệnh ghi:
// tạo hàng loạt mất vài phút, thí sinh có thể bị sửa sau khi trình duyệt đã
// đọc thông tin. Không biết giấy in gì (tải tay) thì coi là đúng.
const staleExpression = (printed) =>
  printed
    ? {
        $or: CERTIFICATE_FIELDS.map((field) => ({
          $ne: [
            { $ifNull: [`$${field}`, ''] },
            { $literal: String(printed[field] ?? '') },
          ],
        })),
      }
    : { $literal: false };

// files: mảng file của multer (đã nằm trên đĩa với tên ngẫu nhiên).
// Tên gốc của file = "<SBD vòng 1>.pdf". rawPrinted: thông tin đã in trên giấy.
const uploadCertificates = async (files, rawPrinted) => {
  let printed;
  try {
    printed = parsePrinted(rawPrinted);
  } catch (err) {
    await Promise.all(files.map((file) => removeFile(file.path)));
    throw err;
  }
  const matched = [];
  const unmatched = [];
  const accepted = new Map(); // SBD → { file, fileName }

  for (const file of files) {
    const fileName = decodeOriginalName(file.originalname);
    const sbd = normalizeSbd(path.parse(fileName).name);
    let reason = null;
    if (path.extname(fileName).toLowerCase() !== '.pdf') {
      reason = 'Tên file phải có dạng <SBD>.pdf';
    } else if (!(await isPdfFile(file.path))) {
      reason = 'Không phải file PDF hợp lệ';
    } else if (!sbd) {
      reason = 'Tên file không chứa SBD';
    } else if (accepted.has(sbd)) {
      reason = 'Trùng SBD với file khác trong cùng lần tải lên';
    }
    if (reason) {
      unmatched.push({ fileName, reason });
      await removeFile(file.path);
    } else {
      accepted.set(sbd, { file, fileName });
    }
  }

  const candidates = await Candidate.find({
    sbd: { $in: [...accepted.keys()] },
  });
  const bySbd = new Map(candidates.map((c) => [c.sbd, c]));

  const saveOne = async ([sbd, { file, fileName }]) => {
    const candidate = bySbd.get(sbd);
    if (!candidate) {
      unmatched.push({
        fileName,
        reason: `Không tìm thấy thí sinh có SBD ${sbd}`,
      });
      await removeFile(file.path);
      return;
    }
    let stored;
    try {
      stored = await storage.store(CERTIFICATES, file);
    } catch (err) {
      // Một file lỗi không làm hỏng cả lần tải lên: báo lại để admin tải lại.
      unmatched.push({ fileName, reason: err.message });
      return;
    }
    const old = candidate.certificate;
    await Candidate.updateOne(
      { _id: candidate._id },
      [
        {
          $set: {
            certificate: {
              $literal: {
                fileName,
                ...stored,
                size: file.size,
                uploadedAt: new Date(),
              },
            },
            certificateStale: staleExpression(printed.get(sbd)),
            updatedAt: '$$NOW',
          },
        },
      ],
      { updatePipeline: true },
    );
    if (old) await storage.remove(CERTIFICATES, old);
    matched.push({
      fileName,
      sbd,
      fullName: candidate.fullName,
      replaced: !!old,
    });
  };
  await eachLimit([...accepted], STORE_CONCURRENCY, saveOne);

  // Giữ thứ tự kết quả theo thứ tự file gửi lên, dù lưu song song.
  const order = new Map(
    files.map((f, i) => [decodeOriginalName(f.originalname), i]),
  );
  const byOrder = (a, b) => order.get(a.fileName) - order.get(b.fileName);
  return { matched: matched.sort(byOrder), unmatched: unmatched.sort(byOrder) };
};

const adminCertificate = async (candidateId) => {
  const candidate = await candidatesService.findById(candidateId);
  return downloadable(
    CERTIFICATES,
    candidate.certificate,
    'CERTIFICATE_NOT_FOUND',
  );
};

const publicCertificate = async (rawSbd) => {
  const settings = await settingsService.getDoc();
  if (!settings.certificateDownloadOpen) {
    throw createError('CERTIFICATE_CLOSED');
  }
  const candidate = await publicService.findCandidate(rawSbd).catch(() => null);
  return downloadable(
    CERTIFICATES,
    candidate?.certificate,
    'CERTIFICATE_NOT_FOUND',
  );
};

const deleteCertificate = async (candidateId) => {
  const candidate = await candidatesService.findById(candidateId);
  if (!candidate.certificate) throw createError('CERTIFICATE_NOT_FOUND');
  const old = candidate.certificate.toObject();
  candidate.certificate = null;
  await candidate.save();
  await storage.remove(CERTIFICATES, old);
  return serialize.candidate(candidate);
};

// file: file của multer (đã nằm trên đĩa).
const uploadHandbook = async (file) => {
  if (!(await isPdfFile(file.path))) {
    await removeFile(file.path);
    throw createError('INVALID_FILE', 'Sổ tay phải là file PDF');
  }
  const stored = await storage.store(HANDBOOK, file);
  const settings = await settingsService.getDoc();
  const old = settings.handbook;
  await Setting.updateOne(
    { _id: SETTINGS_ID },
    {
      $set: {
        handbook: {
          fileName: decodeOriginalName(file.originalname),
          ...stored,
          size: file.size,
          uploadedAt: new Date(),
        },
      },
    },
  );
  if (old) await storage.remove(HANDBOOK, old);
  return settingsService.get();
};

const deleteHandbook = async () => {
  const settings = await settingsService.getDoc();
  if (settings.handbook) {
    await Setting.updateOne({ _id: SETTINGS_ID }, { $set: { handbook: null } });
    await storage.remove(HANDBOOK, settings.handbook);
  }
  return settingsService.get();
};

const handbook = async () => {
  const settings = await settingsService.getDoc();
  return downloadable(HANDBOOK, settings.handbook, 'HANDBOOK_NOT_FOUND');
};

module.exports = {
  uploadCertificates,
  adminCertificate,
  publicCertificate,
  deleteCertificate,
  uploadHandbook,
  deleteHandbook,
  handbook,
};
