'use strict';
const pino = require('pino');

// Read directly from process.env to avoid a config <-> logger import cycle.
const level = process.env.LOG_LEVEL || (process.env.NODE_ENV === 'test' ? 'silent' : 'info');

module.exports = pino({
  level,
  redact: ['req.headers.authorization', 'req.headers.cookie', 'password', '*.password'],
  base: undefined,
});
