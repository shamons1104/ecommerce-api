'use strict';
const mongoose = require('mongoose');
const { PRODUCT_STATUS } = require('./constants');

const round2 = (v) => (v == null ? v : Math.round(v * 100) / 100);

const productSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 200 },
    sku: { type: String, required: true, unique: true, uppercase: true, trim: true, maxlength: 64 },
    description: { type: String, trim: true, maxlength: 5000, default: '' },
    price: { type: Number, required: true, min: 0, set: round2 },
    salePrice: {
      type: Number,
      min: 0,
      default: null,
      set: round2,
      validate: {
        validator(v) {
          return v == null || v <= this.price;
        },
        message: 'salePrice must be less than or equal to price',
      },
    },
    // Denormalised price actually charged (salePrice if set, else price). Indexed for filter + sort.
    effectivePrice: { type: Number, min: 0 },
    stock: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
      validate: { validator: Number.isInteger, message: 'stock must be an integer' },
    },
    category: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', required: true },
    status: { type: String, enum: Object.values(PRODUCT_STATUS), default: PRODUCT_STATUS.ACTIVE },
  },
  { timestamps: true }
);

productSchema.pre('validate', function setEffectivePrice() {
  this.effectivePrice = this.salePrice != null && this.salePrice < this.price ? this.salePrice : this.price;
});

productSchema.index({ category: 1, status: 1, effectivePrice: 1 });
productSchema.index({ status: 1, createdAt: -1 });
productSchema.index({ status: 1, effectivePrice: 1 });
productSchema.index({ name: 1 });

module.exports = mongoose.model('Product', productSchema);
