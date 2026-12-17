'use strict';
const asyncHandler = require('../utils/asyncHandler');
const { ok, created } = require('../utils/response');
const categoryService = require('../services/category.service');
const { ROLES } = require('../models/constants');

const seesInactive = (req) => Boolean(req.user && req.user.role === ROLES.ADMIN);

exports.create = asyncHandler(async (req, res) => {
  created(res, await categoryService.create(req.body), 'Category created');
});

exports.update = asyncHandler(async (req, res) => {
  ok(res, await categoryService.update(req.params.id, req.body), { message: 'Category updated' });
});

exports.remove = asyncHandler(async (req, res) => {
  await categoryService.remove(req.params.id);
  ok(res, undefined, { message: 'Category deleted' });
});

exports.getById = asyncHandler(async (req, res) => {
  const { category, children } = await categoryService.getById(req.params.id, { includeInactive: seesInactive(req) });
  ok(res, { ...category.toJSON(), children: children.map((c) => c.toJSON()) });
});

exports.list = asyncHandler(async (req, res) => {
  const { items, meta } = await categoryService.list(req.query, { includeInactive: seesInactive(req) });
  ok(res, items, { meta });
});

exports.tree = asyncHandler(async (req, res) => {
  const includeInactive = seesInactive(req) && req.query.includeInactive;
  ok(res, await categoryService.getTree({ includeInactive }));
});
