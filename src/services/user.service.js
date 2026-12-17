'use strict';
const User = require('../models/User');
const ApiError = require('../utils/ApiError');
const { signToken } = require('../utils/token');
const { escapeRegex } = require('../utils/helpers');
const { getPagination, buildMeta } = require('../utils/pagination');

async function updateProfile(userId, changes) {
  const set = {};
  if (changes.name !== undefined) set.name = changes.name;
  if (changes.phone !== undefined) set.phone = changes.phone;
  if (changes.address !== undefined) {
    // merge field-by-field so a partial address does not wipe the rest
    for (const [k, v] of Object.entries(changes.address)) set[`address.${k}`] = v;
  }
  const user = await User.findByIdAndUpdate(userId, { $set: set }, { new: true, runValidators: true });
  if (!user) throw ApiError.notFound('User not found');
  return user;
}

async function changePassword(userId, { currentPassword, newPassword }) {
  const user = await User.findById(userId).select('+password');
  if (!user) throw ApiError.notFound('User not found');
  if (!(await user.comparePassword(currentPassword))) {
    throw ApiError.badRequest('Current password is incorrect', [
      { field: 'currentPassword', message: 'is incorrect' },
    ]);
  }
  user.password = await User.hashPassword(newPassword);
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  await user.save();
  // all previously issued tokens are now invalid; hand back a fresh one
  return signToken(user);
}

async function list(query) {
  const { page, limit, skip } = getPagination(query);
  const filter = {};
  if (query.role) filter.role = query.role;
  if (query.isActive !== undefined) filter.isActive = query.isActive;
  if (query.q) {
    const rx = new RegExp(escapeRegex(query.q), 'i');
    filter.$or = [{ name: rx }, { email: rx }];
  }
  const [items, total] = await Promise.all([
    User.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit),
    User.countDocuments(filter),
  ]);
  return { items, meta: buildMeta(total, page, limit) };
}

async function getById(id) {
  const user = await User.findById(id);
  if (!user) throw ApiError.notFound('User not found');
  return user;
}

async function setStatus(actorId, targetId, isActive) {
  if (String(actorId) === String(targetId)) {
    throw ApiError.badRequest('You cannot change the status of your own account');
  }
  const user = await User.findByIdAndUpdate(targetId, { $set: { isActive } }, { new: true });
  if (!user) throw ApiError.notFound('User not found');
  return user;
}

async function setRole(actorId, targetId, role) {
  if (String(actorId) === String(targetId)) {
    throw ApiError.badRequest('You cannot change your own role');
  }
  const user = await User.findByIdAndUpdate(targetId, { $set: { role } }, { new: true });
  if (!user) throw ApiError.notFound('User not found');
  return user;
}

module.exports = { updateProfile, changePassword, list, getById, setStatus, setRole };
