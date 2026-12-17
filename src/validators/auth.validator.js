'use strict';
const Joi = require('joi');
const { password, phone } = require('./common');

const register = {
  body: Joi.object({
    name: Joi.string().trim().min(2).max(80).required(),
    email: Joi.string().trim().lowercase().email().max(254).required(),
    password: password.required(),
    phone,
  }),
};

const login = {
  body: Joi.object({
    email: Joi.string().trim().lowercase().email().required(),
    password: Joi.string().max(72).required(),
  }),
};

module.exports = { register, login };
