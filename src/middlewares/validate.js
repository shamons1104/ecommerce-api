'use strict';
const ApiError = require('../utils/ApiError');

const OPTIONS = {
  abortEarly: false,
  stripUnknown: true, // unknown fields are dropped => no mass-assignment (e.g. role on register)
  convert: true,
  errors: { wrap: { label: false } },
};

/** validate({ params, query, body }) with Joi schemas. Replaces req.* with the sanitised values. */
const validate = (schemas) => (req, _res, next) => {
  const errors = [];
  for (const key of ['params', 'query', 'body']) {
    if (!schemas[key]) continue;
    const { value, error } = schemas[key].validate(req[key] || {}, OPTIONS);
    if (error) {
      errors.push(
        ...error.details.map((d) => ({
          field: [key === 'body' ? null : key, ...d.path].filter(Boolean).join('.') || key,
          message: d.message,
        }))
      );
    } else {
      req[key] = value;
    }
  }
  if (errors.length) {
    const seen = new Set();
    const unique = errors.filter((e) => !seen.has(`${e.field}|${e.message}`) && seen.add(`${e.field}|${e.message}`));
    return next(new ApiError(400, 'Validation failed', unique));
  }
  return next();
};

module.exports = validate;
