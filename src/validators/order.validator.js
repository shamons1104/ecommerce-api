'use strict';
const Joi = require('joi');
const { ORDER_STATUS } = require('../models/constants');
const { objectId, idParam, pagination } = require('./common');

const shippingAddress = Joi.object({
  fullName: Joi.string().trim().min(2).max(100).required(),
  phone: Joi.string().trim().pattern(/^[0-9+\-\s()]{7,20}$/).required(),
  line1: Joi.string().trim().max(200).required(),
  line2: Joi.string().trim().max(200).allow(''),
  city: Joi.string().trim().max(100).required(),
  state: Joi.string().trim().max(100).required(),
  postalCode: Joi.string().trim().max(20).required(),
  country: Joi.string().trim().max(100).required(),
});

const create = {
  body: Joi.object({
    items: Joi.array()
      .items(
        Joi.object({
          product: objectId.required(),
          quantity: Joi.number().integer().min(1).max(1000).required(),
        })
      )
      .min(1)
      .max(50)
      .required(),
    shippingAddress: shippingAddress.required(),
    notes: Joi.string().trim().max(500).allow(''),
  }),
};

const list = {
  query: Joi.object({
    ...pagination,
    status: Joi.string().valid(...Object.values(ORDER_STATUS)),
    orderNumber: Joi.string().trim().uppercase().max(40),
    user: objectId, // admin only
    from: Joi.date().iso(),
    to: Joi.date().iso().when('from', {
      is: Joi.exist(),
      then: Joi.date().iso().min(Joi.ref('from')).messages({ 'date.min': 'to must be on or after from' }),
    }),
  }),
};

const getById = { params: idParam };

const updateStatus = {
  params: idParam,
  body: Joi.object({
    status: Joi.string().valid(...Object.values(ORDER_STATUS)).required(),
    note: Joi.string().trim().max(500).allow(''),
  }),
};

const cancel = {
  params: idParam,
  body: Joi.object({ note: Joi.string().trim().max(500).allow('') }),
};

module.exports = { create, list, getById, updateStatus, cancel };
