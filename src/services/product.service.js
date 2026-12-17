'use strict';
const Product = require('../models/Product');
const Category = require('../models/Category');
const ApiError = require('../utils/ApiError');
const categoryService = require('./category.service');
const { escapeRegex } = require('../utils/helpers');
const { getPagination, buildMeta } = require('../utils/pagination');
const { ROLES, PRODUCT_STATUS } = require('../models/constants');

const SORTS = {
  newest: { createdAt: -1, _id: -1 },
  oldest: { createdAt: 1, _id: 1 },
  price_asc: { effectivePrice: 1, _id: 1 },
  price_desc: { effectivePrice: -1, _id: 1 },
  name_asc: { name: 1, _id: 1 },
  name_desc: { name: -1, _id: 1 },
};
const COLLATION = { locale: 'en', strength: 2 }; // case-insensitive name sorting

const isAdmin = (user) => Boolean(user && user.role === ROLES.ADMIN);
const populateCategory = (q) => q.populate('category', 'name slug');

async function assertCategoryExists(categoryId) {
  const exists = await Category.exists({ _id: categoryId });
  if (!exists) throw ApiError.badRequest('Category not found', [{ field: 'category', message: 'does not exist' }]);
}

const dupSku = (err) => {
  if (err.code === 11000) throw ApiError.conflict('A product with this SKU already exists', [{ field: 'sku', message: 'already exists' }]);
  throw err;
};

async function create(data) {
  await assertCategoryExists(data.category);
  try {
    const product = await Product.create(data);
    return await populateCategory(Product.findById(product._id));
  } catch (err) {
    return dupSku(err);
  }
}

async function update(id, changes) {
  const product = await Product.findById(id);
  if (!product) throw ApiError.notFound('Product not found');
  if (changes.category !== undefined && String(changes.category) !== String(product.category)) {
    await assertCategoryExists(changes.category);
  }
  product.set(changes); // save() => validators + effectivePrice hook; only modified paths are written
  if (product.salePrice != null && product.salePrice > product.price) {
    throw ApiError.badRequest('Validation failed', [{ field: 'salePrice', message: 'salePrice must be less than or equal to price' }]);
  }
  try {
    await product.save();
  } catch (err) {
    return dupSku(err);
  }
  return populateCategory(Product.findById(id));
}

async function remove(id) {
  const product = await Product.findByIdAndDelete(id);
  if (!product) throw ApiError.notFound('Product not found'); // orders keep their own snapshot, so deletion is safe
}

async function getById(id, user) {
  const product = await populateCategory(Product.findById(id));
  if (!product || (!isAdmin(user) && product.status !== PRODUCT_STATUS.ACTIVE)) {
    throw ApiError.notFound('Product not found');
  }
  return product;
}

async function list(query, user) {
  const { page, limit, skip } = getPagination(query);
  const admin = isAdmin(user);
  const filter = {};

  if (!admin) filter.status = PRODUCT_STATUS.ACTIVE;
  else if (query.status) filter.status = query.status;

  if (query.q) {
    const rx = new RegExp(escapeRegex(query.q), 'i');
    filter.$or = [{ name: rx }, { sku: rx }, { description: rx }];
  }

  if (query.category) {
    // parent category => its products + every product in any sub-category at any depth
    const ids = await categoryService.getSelfAndDescendantIds(query.category);
    if (!ids) throw ApiError.notFound('Category not found');
    filter.category = { $in: ids };
  }

  if (query.minPrice !== undefined || query.maxPrice !== undefined) {
    filter.effectivePrice = {};
    if (query.minPrice !== undefined) filter.effectivePrice.$gte = query.minPrice;
    if (query.maxPrice !== undefined) filter.effectivePrice.$lte = query.maxPrice;
  }
  if (query.inStock === true) filter.stock = { $gt: 0 };
  if (query.inStock === false) filter.stock = 0;

  const find = Product.find(filter).sort(SORTS[query.sort]).skip(skip).limit(limit);
  if (query.sort.startsWith('name_')) find.collation(COLLATION);

  const [items, total] = await Promise.all([populateCategory(find), Product.countDocuments(filter)]);
  return { items, meta: buildMeta(total, page, limit) };
}

module.exports = { create, update, remove, getById, list };
