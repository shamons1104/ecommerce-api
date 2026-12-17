'use strict';
const Category = require('../models/Category');
const Product = require('../models/Product');
const ApiError = require('../utils/ApiError');
const { withTransaction, sess } = require('../config/db');
const { escapeRegex, slugify } = require('../utils/helpers');
const { getPagination, buildMeta } = require('../utils/pagination');

const DUP_MSG = 'A category with this name already exists under the same parent';

const makeSlug = (name) => {
  const slug = slugify(name);
  if (!slug) throw ApiError.badRequest('Validation failed', [{ field: 'name', message: 'must contain letters or numbers' }]);
  return slug;
};

async function loadParent(parentId) {
  const parent = await Category.findById(parentId);
  if (!parent) throw ApiError.badRequest('Parent category not found', [{ field: 'parent', message: 'does not exist' }]);
  return parent;
}

async function create({ name, description, parent, isActive }) {
  const doc = { name, slug: makeSlug(name), parent: null, ancestors: [], level: 0 };
  if (description !== undefined) doc.description = description;
  if (isActive !== undefined) doc.isActive = isActive;
  if (parent) {
    const p = await loadParent(parent);
    doc.parent = p._id;
    doc.ancestors = [...p.ancestors, p._id];
    doc.level = p.level + 1;
  }
  try {
    return await Category.create(doc);
  } catch (err) {
    if (err.code === 11000) throw ApiError.conflict(DUP_MSG);
    throw err;
  }
}

async function update(id, changes) {
  const category = await Category.findById(id);
  if (!category) throw ApiError.notFound('Category not found');

  if (changes.name !== undefined) {
    category.name = changes.name;
    category.slug = makeSlug(changes.name);
  }
  if (changes.description !== undefined) category.description = changes.description;
  if (changes.isActive !== undefined) category.isActive = changes.isActive;

  const oldAncestors = category.ancestors;
  const newParentId = changes.parent === undefined ? undefined : changes.parent; // undefined = untouched
  const parentChanges =
    newParentId !== undefined && String(newParentId || '') !== String(category.parent || '');

  let newAncestors = oldAncestors;
  if (parentChanges) {
    if (newParentId && String(newParentId) === String(category._id)) {
      throw ApiError.badRequest('A category cannot be its own parent', [{ field: 'parent', message: 'circular reference' }]);
    }
    if (newParentId) {
      const p = await loadParent(newParentId);
      // p is a descendant of this category <=> this category is in p.ancestors
      if (p.ancestors.some((a) => a.equals(category._id))) {
        throw ApiError.badRequest('A category cannot be moved under its own descendant', [
          { field: 'parent', message: 'circular reference' },
        ]);
      }
      newAncestors = [...p.ancestors, p._id];
      category.parent = p._id;
    } else {
      newAncestors = [];
      category.parent = null;
    }
    category.ancestors = newAncestors;
    category.level = newAncestors.length;
  }

  try {
    await withTransaction(async (session) => {
      await category.save(sess(session));
      if (parentChanges) {
        // Re-root the whole subtree in ONE server-side update: new prefix + (this id and everything below it).
        await Category.updateMany(
          { ancestors: category._id },
          [
            {
              $set: {
                ancestors: {
                  $concatArrays: [
                    newAncestors,
                    { $slice: ['$ancestors', { $indexOfArray: ['$ancestors', category._id] }, { $size: '$ancestors' }] },
                  ],
                },
              },
            },
            { $set: { level: { $size: '$ancestors' } } },
          ],
          { updatePipeline: true, ...sess(session) }
        );
      }
    });
  } catch (err) {
    if (err.code === 11000) throw ApiError.conflict(DUP_MSG);
    throw err;
  }
  return category;
}

async function remove(id) {
  const category = await Category.findById(id);
  if (!category) throw ApiError.notFound('Category not found');

  const [hasChildren, hasProducts] = await Promise.all([
    Category.exists({ parent: id }),
    Product.exists({ category: id }),
  ]);
  if (hasChildren) throw ApiError.conflict('Category has sub-categories. Move or delete them first');
  if (hasProducts) throw ApiError.conflict('Category has products. Move or delete them first');

  await category.deleteOne();
}

async function getById(id, { includeInactive }) {
  const category = await Category.findById(id).populate('ancestors', 'name slug');
  if (!category || (!includeInactive && !category.isActive)) throw ApiError.notFound('Category not found');
  const childFilter = { parent: id };
  if (!includeInactive) childFilter.isActive = true;
  const children = await Category.find(childFilter).sort({ name: 1 });
  return { category, children };
}

async function list(query, { includeInactive }) {
  const { page, limit, skip } = getPagination(query);
  const filter = {};
  if (!includeInactive) filter.isActive = true;
  else if (query.isActive !== undefined) filter.isActive = query.isActive;
  if (query.parent === 'null') filter.parent = null;
  else if (query.parent) filter.parent = query.parent;
  if (query.q) filter.name = new RegExp(escapeRegex(query.q), 'i');

  const [items, total] = await Promise.all([
    Category.find(filter).sort({ level: 1, name: 1, _id: 1 }).skip(skip).limit(limit),
    Category.countDocuments(filter),
  ]);
  return { items, meta: buildMeta(total, page, limit) };
}

/** Whole hierarchy in ONE query + O(n) in-memory assembly (no recursion, no N+1). */
async function getTree({ includeInactive }) {
  const filter = includeInactive ? {} : { isActive: true };
  const docs = await Category.find(filter).sort({ name: 1, _id: 1 }).lean();

  const nodes = new Map();
  for (const d of docs) {
    nodes.set(String(d._id), {
      id: String(d._id),
      name: d.name,
      slug: d.slug,
      description: d.description,
      level: d.level,
      isActive: d.isActive,
      parent: d.parent ? String(d.parent) : null,
      children: [],
    });
  }
  const roots = [];
  for (const node of nodes.values()) {
    if (!node.parent) roots.push(node);
    else {
      const p = nodes.get(node.parent);
      if (p) p.children.push(node); // children of an inactive parent are pruned when inactive are hidden
    }
  }
  return roots;
}

/** Category id + ids of ALL descendants at any depth (single indexed query). */
async function getSelfAndDescendantIds(id) {
  const exists = await Category.exists({ _id: id });
  if (!exists) return null;
  const ids = await Category.distinct('_id', { ancestors: id });
  return [exists._id, ...ids];
}

module.exports = { create, update, remove, getById, list, getTree, getSelfAndDescendantIds };
