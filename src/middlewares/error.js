'use strict';
const mongoose = require('mongoose');
const ApiError = require('../utils/ApiError');
const logger = require('../utils/logger');
const config = require('../config/env');

const notFound = (req, _res, next) => next(ApiError.notFound(`Route not found: ${req.method} ${req.originalUrl}`));

/** Map library errors to ApiError so every failure has the same JSON shape. */
function normalise(err) {
  if (err instanceof ApiError) return err;

  if (err instanceof mongoose.Error.ValidationError) {
    const details = Object.values(err.errors).map((e) => ({ field: e.path, message: e.message }));
    return new ApiError(400, 'Validation failed', details);
  }
  if (err instanceof mongoose.Error.CastError) {
    return new ApiError(400, `Invalid ${err.path}: ${err.value}`);
  }
  if (err && err.code === 11000) {
    const fields = Object.keys(err.keyPattern || err.keyValue || {});
    const label = fields.length ? fields.join(', ') : 'value';
    return new ApiError(409, `Duplicate value for: ${label}`, fields.map((f) => ({ field: f, message: 'already exists' })));
  }
  if (err && err.name === 'TokenExpiredError') return ApiError.unauthorized('Token expired');
  if (err && err.name === 'JsonWebTokenError') return ApiError.unauthorized('Invalid token');
  if (err && err.name === 'NotBeforeError') return ApiError.unauthorized('Token not active');
  if (err && err.type === 'entity.parse.failed') return new ApiError(400, 'Malformed JSON body');
  if (err && err.type === 'entity.too.large') return new ApiError(413, 'Request body too large');
  return null;
}

// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, _next) => {
  const known = normalise(err);
  const status = known ? known.statusCode : 500;

  if (status >= 500) logger.error({ err, reqId: req.id }, 'Unhandled error');

  const body = {
    success: false,
    message: known ? known.message : 'Internal server error',
  };
  if (known && known.details) body.errors = known.details;
  if (req.id) body.requestId = req.id;
  if (!config.isProd && status >= 500) body.stack = err.stack;

  res.status(status).json(body);
};

module.exports = { notFound, errorHandler };
