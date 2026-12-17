'use strict';
const asyncHandler = require('../utils/asyncHandler');
const { ok, created } = require('../utils/response');
const authService = require('../services/auth.service');

exports.register = asyncHandler(async (req, res) => {
  const data = await authService.register(req.body);
  created(res, data, 'Registration successful');
});

exports.login = asyncHandler(async (req, res) => {
  const data = await authService.login(req.body);
  ok(res, data, { message: 'Login successful' });
});
