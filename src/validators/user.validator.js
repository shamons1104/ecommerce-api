'use strict';
const Joi = require('joi');
const { ROLES } = require('../models/constants');
const { idParam, pagination, password, phone } = require('./common');

const address = Joi.object({
  line1: Joi.string().trim().max(200),
  line2: Joi.string().trim().max(200).allow(''),
  city: Joi.string().trim().max(100),
  state: Joi.string().trim().max(100),
  postalCode: Joi.string().trim().max(20),
  country: Joi.string().trim().max(100),
}).min(1);

const updateProfile = {
  body: Joi.object({
    name: Joi.string().trim().min(2).max(80),
    phone: phone.allow(null),
    address,
  }).min(1),
};

const changePassword = {
  body: Joi.object({
    currentPassword: Joi.string().max(72).required(),
    newPassword: password.invalid(Joi.ref('currentPassword')).required().messages({
      'any.invalid': 'newPassword must be different from currentPassword',
    }),
  }),
};

const list = {
  query: Joi.object({
    ...pagination,
    q: Joi.string().trim().max(100),
    role: Joi.string().valid(...Object.values(ROLES)),
    isActive: Joi.boolean(),
  }),
};

const getById = { params: idParam };

const setStatus = {
  params: idParam,
  body: Joi.object({ isActive: Joi.boolean().required() }),
};

const setRole = {
  params: idParam,
  body: Joi.object({ role: Joi.string().valid(...Object.values(ROLES)).required() }),
};

module.exports = { updateProfile, changePassword, list, getById, setStatus, setRole };
