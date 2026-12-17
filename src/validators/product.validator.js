'use strict';
const Joi = require('joi');
const { PRODUCT_STATUS } = require('../models/constants');
const { objectId, idParam, pagination } = require('./common');

const money = Joi.number().min(0).max(1000000000).precision(2);

const create = {
  body: Joi.object({
    name: Joi.string().trim().min(2).max(200).required(),
    sku: Joi.string().trim().min(2).max(64).required(),
    description: Joi.string().trim().max(5000).allow(''),
    price: money.required(),
    salePrice: money.max(Joi.ref('price')).allow(null).messages({
      'number.max': 'salePrice must be less than or equal to price',
    }),
    stock: Joi.number().integer().min(0).max(1000000000).default(0),
    category: objectId.required(),
    status: Joi.string().valid(...Object.values(PRODUCT_STATUS)),
  }),
};

const update = {
  params: idParam,
  body: Joi.object({
    name: Joi.string().trim().min(2).max(200),
    sku: Joi.string().trim().min(2).max(64),
    description: Joi.string().trim().max(5000).allow(''),
    price: money,
    salePrice: money.allow(null),
    stock: Joi.number().integer().min(0).max(1000000000),
    category: objectId,
    status: Joi.string().valid(...Object.values(PRODUCT_STATUS)),
  }).min(1),
};

const SORTS = ['newest', 'oldest', 'price_asc', 'price_desc', 'name_asc', 'name_desc'];

const list = {
  query: Joi.object({
    ...pagination,
    q: Joi.string().trim().max(100),
    category: objectId,
    minPrice: Joi.number().min(0),
    maxPrice: Joi.number().min(0).when('minPrice', {
      is: Joi.exist(),
      then: Joi.number().min(Joi.ref('minPrice')).messages({
        'number.min': 'maxPrice must be greater than or equal to minPrice',
      }),
    }),
    inStock: Joi.boolean(),
    status: Joi.string().valid(...Object.values(PRODUCT_STATUS)), // honoured for admins only
    sort: Joi.string().valid(...SORTS).default('newest'),
  }),
};

const getById = { params: idParam };

module.exports = { create, update, list, getById };
