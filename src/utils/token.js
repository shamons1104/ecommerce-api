'use strict';
const jwt = require('jsonwebtoken');
const config = require('../config/env');

const signToken = (user) =>
  jwt.sign({ sub: String(user._id || user.id), tv: user.tokenVersion || 0 }, config.jwt.secret, {
    algorithm: 'HS256',
    expiresIn: config.jwt.expiresIn,
  });

const verifyToken = (token) => jwt.verify(token, config.jwt.secret, { algorithms: ['HS256'] });

module.exports = { signToken, verifyToken };
