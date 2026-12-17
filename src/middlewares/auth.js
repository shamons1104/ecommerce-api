'use strict';
const User = require('../models/User');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { verifyToken } = require('../utils/token');

const extractToken = (req) => {
  const header = req.headers.authorization;
  if (!header) return null;
  const [scheme, token] = header.split(' ');
  return scheme && scheme.toLowerCase() === 'bearer' && token ? token : null;
};

async function resolveUser(token) {
  const payload = verifyToken(token); // throws JsonWebTokenError / TokenExpiredError -> error handler -> 401
  const user = await User.findById(payload.sub);
  if (!user) throw ApiError.unauthorized('User no longer exists');
  if (!user.isActive) throw ApiError.forbidden('Your account has been deactivated');
  if ((payload.tv || 0) !== (user.tokenVersion || 0)) {
    throw ApiError.unauthorized('Session expired. Please log in again');
  }
  return user;
}

/** Requires a valid Bearer token. The user is re-read from the DB on every request, so
 *  deactivation and role changes take effect immediately. */
const authenticate = asyncHandler(async (req, _res, next) => {
  const token = extractToken(req);
  if (!token) throw ApiError.unauthorized();
  req.user = await resolveUser(token);
  next();
});

/** Attaches req.user when a valid token is supplied, otherwise continues as anonymous.
 *  A token that is present but invalid is still rejected (no silent downgrade). */
const optionalAuth = asyncHandler(async (req, _res, next) => {
  const token = extractToken(req);
  if (token) req.user = await resolveUser(token);
  next();
});

const authorize = (...roles) => (req, _res, next) => {
  if (!req.user) return next(ApiError.unauthorized());
  if (!roles.includes(req.user.role)) return next(ApiError.forbidden());
  return next();
};

module.exports = { authenticate, optionalAuth, authorize };
