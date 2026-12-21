const { createError } = require('../errors');

// Kiểm tra req.body theo schema Joi; thay req.body bằng giá trị đã chuẩn hóa.
const validateBody = (schema) => (req, res, next) => {
  const { value, error } = schema.validate(req.body ?? {}, {
    abortEarly: false,
    stripUnknown: true,
    errors: { wrap: { label: false } },
  });
  if (error) {
    const errors = error.details.map((detail) => ({
      field: detail.path.join('.'),
      message: detail.message,
    }));
    throw createError('VALIDATION_ERROR', errors[0].message, { errors });
  }
  req.body = value;
  next();
};

module.exports = { validateBody };
