// Chuyển dữ liệu cũ sang luồng mới, chạy lúc khởi động server. Mỗi đăng ký vòng
// 2 cũ chỉ chuyển một lần (migratedAt).
const { Candidate, EditRequest, Registration, Setting } = require('../models');
const { INFO_FIELDS, SETTINGS_ID } = require('../constants');
const serialize = require('./serializers');
const round2Service = require('./round2');

const migrateOne = async (registration) => {
  const candidate = await Candidate.findById(registration.candidate);
  if (!candidate) return;
  const submitted = serialize.pickInfo(registration);

  if (registration.status === 'approved') {
    // Admin đã duyệt: thông tin thí sinh gửi là thông tin đúng. SBD vòng 2 đã
    // cấp được giữ nguyên.
    candidate.set({ ...submitted, round2Qualified: true });
    if (registration.sbd2) {
      candidate.set({ seq: registration.seq, sbd2: registration.sbd2 });
    }
    await candidate.save();
  } else if (registration.status === 'pending') {
    // Đang chờ duyệt mà có sửa thông tin → thành yêu cầu chỉnh sửa.
    const changed = INFO_FIELDS.filter(
      (field) => submitted[field] && submitted[field] !== candidate[field],
    );
    if (changed.length) {
      await EditRequest.create({
        candidate: candidate._id,
        changes: Object.fromEntries(changed.map((f) => [f, submitted[f]])),
      }).catch((err) => {
        if (err.code !== 11000) throw err; // đã chuyển ở lần chạy dở trước đó
      });
    }
  }
};

// Lưu giấy ghi updatedAt gần như cùng lúc với uploadedAt.
const SAVE_MARGIN_MS = 60 * 1000;

// Giấy lưu từ trước khi có cờ certificateStale: không biết đã sửa gì, nên thí
// sinh được cập nhật sau khi lưu giấy thì coi là cần tạo lại (thà dư còn hơn
// sót). Phải chạy trước các bước khác, vì chúng làm đổi updatedAt.
const markOldCertificates = async () => {
  const unknown = { certificateStale: { $exists: false } };
  const { modifiedCount } = await Candidate.updateMany(
    {
      ...unknown,
      certificate: { $ne: null },
      $expr: {
        $gt: [
          '$updatedAt',
          { $add: ['$certificate.uploadedAt', SAVE_MARGIN_MS] },
        ],
      },
    },
    { $set: { certificateStale: true } },
    { timestamps: false },
  );
  await Candidate.updateMany(
    unknown,
    { $set: { certificateStale: false } },
    { timestamps: false },
  );
  return modifiedCount;
};

const run = async () => {
  const stale = await markOldCertificates();
  const registrations = await Registration.find({ migratedAt: null }).sort({
    createdAt: 1,
  });
  for (const registration of registrations) {
    await migrateOne(registration);
    await Registration.updateOne(
      { _id: registration._id },
      { $set: { migratedAt: new Date() } },
    );
  }

  // Thí sinh vào vòng 2 từ trước mà chưa có SBD. Chưa công bố kết quả thì cấp lại
  // cả SBD có 6 chữ số bắt đầu bằng 0 (cấp từ bản cũ). Chưa đặt mã thì để lúc
  // đặt mã.
  let issued = 0;
  try {
    const published = await Setting.exists({
      _id: SETTINGS_ID,
      round1ResultPublished: true,
    });
    issued = published
      ? await round2Service.issueMissingSbd2()
      : await round2Service.reissueSbd2();
  } catch (err) {
    if (err.errorCode !== 'SBD_PREFIX_REQUIRED') throw err;
  }
  return { migrated: registrations.length, issued, stale };
};

module.exports = { run };
