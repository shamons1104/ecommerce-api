'use strict';
const { rateLimit } = require('express-rate-limit');
const config = require('../config/env');

const build = (max, message) =>
  rateLimit({
    windowMs: config.rateLimit.windowMs,
    limit: max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: () => !config.rateLimit.enabled,
    message: { success: false, message },
  });

const apiLimiter = build(config.rateLimit.max, 'Too many requests, please try again later');
const authLimiter = build(config.rateLimit.authMax, 'Too many authentication attempts, please try again later');

module.exports = { apiLimiter, authLimiter };
