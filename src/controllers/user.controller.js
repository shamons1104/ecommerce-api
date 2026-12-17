'use strict';
const asyncHandler = require('../utils/asyncHandler');
const { ok } = require('../utils/response');
const userService = require('../services/user.service');

exports.getMe = asyncHandler(async (req, res) => ok(res, req.user));

exports.updateMe = asyncHandler(async (req, res) => {
  ok(res, await userService.updateProfile(req.user._id, req.body), { message: 'Profile updated' });
});

exports.changePassword = asyncHandler(async (req, res) => {
  const token = await userService.changePassword(req.user._id, req.body);
  ok(res, { token }, { message: 'Password changed. Use the new token from now on' });
});

exports.list = asyncHandler(async (req, res) => {
  const { items, meta } = await userService.list(req.query);
  ok(res, items, { meta });
});

exports.getById = asyncHandler(async (req, res) => ok(res, await userService.getById(req.params.id)));

exports.setStatus = asyncHandler(async (req, res) => {
  const user = await userService.setStatus(req.user._id, req.params.id, req.body.isActive);
  ok(res, user, { message: user.isActive ? 'User activated' : 'User deactivated' });
});

exports.setRole = asyncHandler(async (req, res) => {
  ok(res, await userService.setRole(req.user._id, req.params.id, req.body.role), { message: 'User role updated' });
});
