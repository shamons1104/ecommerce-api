'use strict';
const asyncHandler = require('../utils/asyncHandler');
const { ok, created } = require('../utils/response');
const productService = require('../services/product.service');

exports.create = asyncHandler(async (req, res) => created(res, await productService.create(req.body), 'Product created'));

exports.update = asyncHandler(async (req, res) => {
  ok(res, await productService.update(req.params.id, req.body), { message: 'Product updated' });
});

exports.remove = asyncHandler(async (req, res) => {
  await productService.remove(req.params.id);
  ok(res, undefined, { message: 'Product deleted' });
});

exports.getById = asyncHandler(async (req, res) => ok(res, await productService.getById(req.params.id, req.user)));

exports.list = asyncHandler(async (req, res) => {
  const { items, meta } = await productService.list(req.query, req.user);
  ok(res, items, { meta });
});
