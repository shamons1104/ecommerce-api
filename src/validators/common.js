'use strict';
const Joi = require('joi');

const objectId = Joi.string().hex().length(24).messages({
  'string.length': '{{#label}} must be a valid id',
  'string.hex': '{{#label}} must be a valid id',
});

const idParam = Joi.object({ id: objectId.required() });

const pagination = {
  page: Joi.number().integer().min(1).max(1000000).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
};

const password = Joi.string()
  .min(8)
  .max(72) // bcrypt ignores bytes past 72
  .pattern(/[A-Za-z]/, 'letter')
  .pattern(/\d/, 'number')
  .messages({
    'string.pattern.name': 'password must contain at least one letter and one number',
  });

const phone = Joi.string().pattern(/^[0-9+\-\s()]{7,20}$/).messages({
  'string.pattern.base': 'phone must be 7-20 characters: digits, spaces, + - ( )',
});

module.exports = { objectId, idParam, pagination, password, phone };
