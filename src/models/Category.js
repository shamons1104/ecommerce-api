'use strict';
const mongoose = require('mongoose');

/**
 * Hybrid adjacency-list + materialised-path tree:
 *   parent    -> direct parent (null for roots)
 *   ancestors -> ordered ids root..parent   (multikey index => "all descendants of X" is ONE indexed query)
 *   level     -> depth (0 = root)
 * Unlimited depth, O(1) circular-reference checks, no recursive queries.
 */
const categorySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
    slug: { type: String, required: true, lowercase: true, trim: true },
    description: { type: String, trim: true, maxlength: 1000, default: '' },
    parent: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', default: null },
    ancestors: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Category' }], default: [] },
    level: { type: Number, default: 0, min: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

// Sibling names (case/accent-insensitive via slug) are unique. Prefix `parent` also serves child lookups.
categorySchema.index({ parent: 1, slug: 1 }, { unique: true });
categorySchema.index({ ancestors: 1 });

module.exports = mongoose.model('Category', categorySchema);
