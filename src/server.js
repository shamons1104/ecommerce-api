'use strict';
const config = require('./config/env');
const logger = require('./utils/logger');
const app = require('./app');
const { connectDB, disconnectDB } = require('./config/db');
const Product = require('./models/Product');
const Category = require('./models/Category');
const Order = require('./models/Order');
const User = require('./models/User');

async function main() {
  await connectDB(config.mongoUri);
  // make sure all indexes (unique SKU, category tree, ...) exist before accepting traffic
  await Promise.all([User, Category, Product, Order].map((m) => m.init()));

  const server = app.listen(config.port, () => logger.info(`API listening on :${config.port} (${config.env})`));

  let closing = false;
  const shutdown = async (signal) => {
    if (closing) return;
    closing = true;
    logger.info({ signal }, 'Shutting down');
    const force = setTimeout(() => process.exit(1), 10000);
    force.unref();
    server.close(async () => {
      await disconnectDB();
      process.exit(0);
    });
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

process.on('unhandledRejection', (reason) => {
  logger.fatal({ err: reason }, 'Unhandled promise rejection');
  process.exit(1);
});
process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'Uncaught exception');
  process.exit(1);
});

main().catch((err) => {
  logger.fatal({ err }, 'Failed to start');
  process.exit(1);
});
