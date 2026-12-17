'use strict';
const asyncHandler = require('../utils/asyncHandler');
const { ok, created } = require('../utils/response');
const orderService = require('../services/order.service');

exports.create = asyncHandler(async (req, res) => {
  created(res, await orderService.createOrder(req.user._id, req.body), 'Order placed');
});

exports.list = asyncHandler(async (req, res) => {
  const { items, meta } = await orderService.list(req.query, req.user);
  ok(res, items, { meta });
});

exports.getById = asyncHandler(async (req, res) => ok(res, await orderService.getById(req.params.id, req.user)));

exports.updateStatus = asyncHandler(async (req, res) => {
  const order = await orderService.updateStatus(req.params.id, req.body.status, req.user, req.body.note);
  ok(res, order, { message: `Order status updated to ${order.status}` });
});

exports.cancel = asyncHandler(async (req, res) => {
  ok(res, await orderService.cancelOwn(req.params.id, req.user, req.body.note), { message: 'Order cancelled' });
});
