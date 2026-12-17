'use strict';
const User = require('../models/User');
const ApiError = require('../utils/ApiError');
const { signToken } = require('../utils/token');
const { ROLES } = require('../models/constants');

async function register({ name, email, password, phone }) {
  // Role is NEVER taken from the request: public sign-up always creates a customer.
  const hash = await User.hashPassword(password);
  let user;
  try {
    user = await User.create({ name, email, password: hash, phone, role: ROLES.CUSTOMER });
  } catch (err) {
    if (err.code === 11000) throw ApiError.conflict('An account with this email already exists');
    throw err;
  }
  return { user, token: signToken(user) };
}

async function login({ email, password }) {
  const user = await User.findOne({ email }).select('+password');
  if (!user) {
    await User.fakeCompare(password); // keep timing similar whether or not the email exists
    throw ApiError.unauthorized('Invalid email or password');
  }
  const ok = await user.comparePassword(password);
  if (!ok) throw ApiError.unauthorized('Invalid email or password');
  if (!user.isActive) throw ApiError.forbidden('Your account has been deactivated');

  await User.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } });
  return { user, token: signToken(user) };
}

module.exports = { register, login };
