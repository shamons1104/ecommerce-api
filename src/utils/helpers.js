'use strict';
const crypto = require('crypto');

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const slugify = (s) =>
  String(s)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');

// Money is handled in integer cents to avoid floating point drift (0.1 + 0.2).
const toCents = (amount) => Math.round(amount * 100);
const fromCents = (cents) => cents / 100;

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const randomCode = (len) => {
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i += 1) out += ALPHABET[bytes[i] % ALPHABET.length];
  return out;
};

const generateOrderNumber = (date = new Date()) => {
  const ymd = date.toISOString().slice(0, 10).replace(/-/g, '');
  return `ORD-${ymd}-${randomCode(8)}`;
};

module.exports = { escapeRegex, slugify, toCents, fromCents, generateOrderNumber };
