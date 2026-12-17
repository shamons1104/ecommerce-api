'use strict';
const path = require('path');
const Joi = require('joi');

require('dotenv').config({ path: path.resolve(process.cwd(), '.env'), quiet: true });

const schema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'production', 'test').default('development'),
  PORT: Joi.number().port().default(3000),
  MONGO_URI: Joi.string().pattern(/^mongodb(\+srv)?:\/\//).required(),
  JWT_SECRET: Joi.string().min(32).required(),
  JWT_EXPIRES_IN: Joi.string().default('1d'), // always include a unit: 15m, 12h, 7d
  BCRYPT_ROUNDS: Joi.number().integer().min(4).max(15).default(12),
  CORS_ORIGIN: Joi.string().default('*'), // comma-separated list or *
  TRUST_PROXY: Joi.alternatives(Joi.boolean(), Joi.number().integer().min(0)).default(false),
  RATE_LIMIT_ENABLED: Joi.boolean().default(true),
  RATE_LIMIT_WINDOW_MS: Joi.number().integer().min(1000).default(15 * 60 * 1000),
  RATE_LIMIT_MAX: Joi.number().integer().min(1).default(300),
  AUTH_RATE_LIMIT_MAX: Joi.number().integer().min(1).default(20),
  LOG_LEVEL: Joi.string()
    .valid('fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent')
    .default('info'),
  ADMIN_NAME: Joi.string().default('Store Admin'),
  ADMIN_EMAIL: Joi.string().email().default('admin@example.com'),
  ADMIN_PASSWORD: Joi.string().min(8).max(72),
}).unknown(true);

const { value, error } = schema.validate(process.env, { abortEarly: false });
if (error) {
  const lines = error.details.map((d) => `  - ${d.message}`).join('\n');
  throw new Error(`Invalid environment configuration:\n${lines}\nSee .env.example`);
}

if (value.NODE_ENV === 'production' && /^change-me/i.test(value.JWT_SECRET)) {
  throw new Error('JWT_SECRET still has the placeholder value from .env.example. Generate a real secret.');
}

module.exports = Object.freeze({
  env: value.NODE_ENV,
  isProd: value.NODE_ENV === 'production',
  isTest: value.NODE_ENV === 'test',
  port: value.PORT,
  mongoUri: value.MONGO_URI,
  jwt: { secret: value.JWT_SECRET, expiresIn: value.JWT_EXPIRES_IN },
  bcryptRounds: value.BCRYPT_ROUNDS,
  corsOrigin:
    value.CORS_ORIGIN === '*' ? '*' : value.CORS_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean),
  trustProxy: value.TRUST_PROXY,
  rateLimit: {
    enabled: value.RATE_LIMIT_ENABLED,
    windowMs: value.RATE_LIMIT_WINDOW_MS,
    max: value.RATE_LIMIT_MAX,
    authMax: value.AUTH_RATE_LIMIT_MAX,
  },
  logLevel: value.LOG_LEVEL,
  admin: { name: value.ADMIN_NAME, email: value.ADMIN_EMAIL, password: value.ADMIN_PASSWORD },
});
