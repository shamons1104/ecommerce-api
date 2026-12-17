'use strict';
const os = require('os');
const mongoose = require('mongoose');
const logger = require('../utils/logger');

mongoose.set('strictQuery', true);

// Single place that controls how every model serialises to JSON:
// _id -> id (virtual), no __v, never leak password hashes.
mongoose.set('toJSON', {
  virtuals: true,
  versionKey: false,
  transform(_doc, ret) {
    delete ret._id;
    delete ret.password;
    return ret;
  },
});

async function connectDB(uri) {
  mongoose.connection.on('disconnected', () => logger.warn('MongoDB disconnected'));
  mongoose.connection.on('reconnected', () => logger.info('MongoDB reconnected'));
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10000,
    maxPoolSize: 20,
    // driver 7 loads `os` via dynamic import(), which fails inside Jest's sandbox (empty handshake);
    // passing the module explicitly is supported and harmless elsewhere.
    runtimeAdapters: { os },
  });
  logger.info({ db: mongoose.connection.name }, 'MongoDB connected');
}

async function disconnectDB() {
  await mongoose.disconnect();
}

let transactionsSupported;

/** Transactions need a replica set / sharded cluster. Detect once, then cache. */
async function supportsTransactions() {
  if (transactionsSupported !== undefined) return transactionsSupported;
  const admin = mongoose.connection.db.admin();
  let info;
  try {
    info = await admin.command({ hello: 1 });
  } catch {
    info = await admin.command({ isMaster: 1 });
  }
  transactionsSupported = Boolean(info.setName) || info.msg === 'isdbgrid';
  logger.info({ transactionsSupported }, 'MongoDB transaction support detected');
  return transactionsSupported;
}

/**
 * Runs fn(session) inside a transaction when the deployment supports it,
 * otherwise runs fn(null). Callers MUST keep their logic correct in both modes:
 * with a session a thrown error rolls everything back, without one the caller
 * compensates manually (see order.service).
 */
async function withTransaction(fn) {
  if (!(await supportsTransactions())) return fn(null);
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

/** Spread into Mongoose options: `Model.find(q, null, sess(session))`-style helper. */
const sess = (session) => (session ? { session } : {});

module.exports = { connectDB, disconnectDB, withTransaction, supportsTransactions, sess };
