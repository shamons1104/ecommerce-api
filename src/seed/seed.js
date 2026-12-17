'use strict';
/* Usage: npm run seed        -> creates the admin account (ADMIN_* env vars)
          npm run seed:demo   -> admin + demo customer + sample category tree + products
   Idempotent: safe to run repeatedly. */
const config = require('../config/env');
const logger = require('../utils/logger');
const { connectDB, disconnectDB } = require('../config/db');
const User = require('../models/User');
const Category = require('../models/Category');
const Product = require('../models/Product');
const categoryService = require('../services/category.service');
const { slugify } = require('../utils/helpers');
const { ROLES } = require('../models/constants');

const demo = process.argv.includes('--demo');

async function ensureUser({ name, email, password, role }) {
  const existing = await User.findOne({ email });
  if (existing) return { user: existing, created: false };
  const user = await User.create({ name, email, password: await User.hashPassword(password), role });
  return { user, created: true };
}

async function ensureCategory(name, parent) {
  const found = await Category.findOne({ parent: parent ? parent._id : null, slug: slugify(name) });
  return found || categoryService.create({ name, parent: parent ? String(parent._id) : undefined });
}

const TREE = {
  Electronics: {
    Mobiles: { 'Android Phones': { Samsung: {}, OnePlus: {} }, iPhones: {} },
    Computers: { Laptops: {}, Desktops: {} },
  },
};

async function buildTree(node, parent, out) {
  for (const [name, children] of Object.entries(node)) {
    const cat = await ensureCategory(name, parent);
    out[name] = cat;
    await buildTree(children, cat, out);
  }
}

async function main() {
  if (!config.admin.password) throw new Error('ADMIN_PASSWORD must be set to seed the admin account');
  await connectDB(config.mongoUri);
  await Promise.all([User, Category, Product].map((m) => m.init()));

  const a = await ensureUser({ ...config.admin, role: ROLES.ADMIN });
  logger.info(`Admin ${a.created ? 'created' : 'already exists'}: ${config.admin.email}`);

  if (demo) {
    const c = await ensureUser({ name: 'Demo Customer', email: 'customer@example.com', password: 'Customer@123', role: ROLES.CUSTOMER });
    logger.info(`Customer ${c.created ? 'created' : 'already exists'}: customer@example.com / Customer@123`);

    const cats = {};
    await buildTree(TREE, null, cats);

    const products = [
      ['SAM-S24', 'Samsung Galaxy S24', 79999, 74999, 25, 'Samsung'],
      ['SAM-A55', 'Samsung Galaxy A55', 39999, null, 60, 'Samsung'],
      ['OP-12', 'OnePlus 12', 64999, 59999, 30, 'OnePlus'],
      ['IP-15', 'iPhone 15', 79900, null, 20, 'iPhones'],
      ['LAP-ZB14', 'Zenbook 14 Laptop', 89990, 84990, 15, 'Laptops'],
      ['LAP-MBA', 'MacBook Air M3', 114900, null, 10, 'Laptops'],
      ['DSK-TWR1', 'Gaming Desktop Tower', 129999, 119999, 5, 'Desktops'],
    ];
    for (const [sku, name, price, salePrice, stock, cat] of products) {
      const exists = await Product.exists({ sku });
      if (!exists) await Product.create({ sku, name, price, salePrice, stock, category: cats[cat]._id, description: `${name} - demo product` });
    }
    logger.info('Demo categories and products ready');
  }
  await disconnectDB();
}

main().catch(async (err) => {
  logger.error({ err }, 'Seed failed');
  await disconnectDB().catch(() => {});
  process.exit(1);
});
