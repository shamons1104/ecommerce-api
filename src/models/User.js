'use strict';
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const config = require('../config/env');
const { ROLES } = require('./constants');

const addressSchema = new mongoose.Schema(
  {
    line1: { type: String, trim: true, maxlength: 200 },
    line2: { type: String, trim: true, maxlength: 200 },
    city: { type: String, trim: true, maxlength: 100 },
    state: { type: String, trim: true, maxlength: 100 },
    postalCode: { type: String, trim: true, maxlength: 20 },
    country: { type: String, trim: true, maxlength: 100 },
  },
  { _id: false }
);

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
    password: { type: String, required: true, select: false },
    role: { type: String, enum: Object.values(ROLES), default: ROLES.CUSTOMER },
    isActive: { type: Boolean, default: true },
    phone: { type: String, trim: true, maxlength: 20 },
    address: { type: addressSchema, default: undefined },
    tokenVersion: { type: Number, default: 0 }, // bump to invalidate every issued JWT
    lastLoginAt: { type: Date },
  },
  { timestamps: true }
);

userSchema.index({ role: 1, isActive: 1, createdAt: -1 });

userSchema.statics.hashPassword = (plain) => bcrypt.hash(plain, config.bcryptRounds);

// Hash computed once, used to keep login timing flat when the email does not exist.
const DUMMY_HASH = bcrypt.hashSync('timing-attack-padding', config.bcryptRounds);
userSchema.statics.fakeCompare = (plain) => bcrypt.compare(plain, DUMMY_HASH);

userSchema.methods.comparePassword = function comparePassword(plain) {
  return bcrypt.compare(plain, this.password);
};

module.exports = mongoose.model('User', userSchema);
