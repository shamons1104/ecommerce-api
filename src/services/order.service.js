'use strict';
const Product = require('../models/Product');
const Order = require('../models/Order');
const ApiError = require('../utils/ApiError');
const logger = require('../utils/logger');
const { withTransaction, sess } = require('../config/db');
const { toCents, fromCents, generateOrderNumber } = require('../utils/helpers');
const { getPagination, buildMeta } = require('../utils/pagination');
const { ROLES, ORDER_STATUS, ORDER_TRANSITIONS, PRODUCT_STATUS } = require('../models/constants');

const populateOrder = (q) => q.populate('user', 'name email');

async function restoreStock(lines, session) {
  if (!lines.length) return;
  await Product.bulkWrite(
    lines.map((l) => ({ updateOne: { filter: { _id: l.product }, update: { $inc: { stock: l.quantity } } } })),
    sess(session)
  );
}

async function explainFailure(productId, quantity, session) {
  const product = await Product.findById(productId, 'name status stock', sess(session)).lean();
  if (!product) return ApiError.notFound(`Product ${productId} not found`);
  if (product.status !== PRODUCT_STATUS.ACTIVE) {
    return ApiError.conflict(`Product "${product.name}" is not available`, [{ product: String(productId), reason: 'unavailable' }]);
  }
  return ApiError.conflict(
    `Insufficient stock for "${product.name}". Requested ${quantity}, available ${product.stock}`,
    [{ product: String(productId), reason: 'insufficient_stock', requested: quantity, available: product.stock }]
  );
}

/**
 * Place an order.
 *  - Price, name, sku come from the DB row that is atomically decremented (client prices are ignored).
 *  - Stock is reserved with a conditional atomic update ({stock: {$gte: qty}}) => can never go negative
 *    or oversell, even with many concurrent requests.
 *  - With a replica set everything runs in one transaction (all-or-nothing). On a standalone mongod the
 *    same code runs without a session and already-reserved stock is compensated on failure.
 */
async function createOrder(userId, { items, shippingAddress, notes }) {
  // merge duplicate lines; sort by id so concurrent orders lock products in the same order
  const wanted = new Map();
  for (const it of items) wanted.set(it.product, (wanted.get(it.product) || 0) + it.quantity);
  const entries = [...wanted.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

  return withTransaction(async (session) => {
    const reserved = [];
    try {
      const lines = [];
      let totalCents = 0;
      let totalItems = 0;

      for (const [productId, quantity] of entries) {
        const before = await Product.findOneAndUpdate(
          { _id: productId, status: PRODUCT_STATUS.ACTIVE, stock: { $gte: quantity } },
          { $inc: { stock: -quantity } },
          { new: false, ...sess(session) }
        ).lean();
        if (!before) throw await explainFailure(productId, quantity, session);

        reserved.push({ product: before._id, quantity });
        const lineCents = toCents(before.effectivePrice) * quantity;
        totalCents += lineCents;
        totalItems += quantity;
        lines.push({
          product: before._id,
          name: before.name,
          sku: before.sku,
          unitPrice: before.effectivePrice,
          quantity,
          lineTotal: fromCents(lineCents),
        });
      }

      const [order] = await Order.create(
        [
          {
            orderNumber: generateOrderNumber(),
            user: userId,
            items: lines,
            totalItems,
            totalAmount: fromCents(totalCents),
            shippingAddress,
            notes: notes || undefined,
            status: ORDER_STATUS.PENDING,
            statusHistory: [{ status: ORDER_STATUS.PENDING, changedBy: userId }],
          },
        ],
        sess(session)
      );
      return order;
    } catch (err) {
      if (!session && reserved.length) {
        try {
          await restoreStock(reserved);
        } catch (restoreErr) {
          logger.error({ err: restoreErr, reserved }, 'Failed to compensate reserved stock');
        }
      }
      throw err;
    }
  });
}

async function list(query, user) {
  const { page, limit, skip } = getPagination(query);
  const admin = user.role === ROLES.ADMIN;
  const filter = admin ? {} : { user: user._id }; // customers are hard-scoped to their own orders
  if (admin && query.user) filter.user = query.user;
  if (query.status) filter.status = query.status;
  if (query.orderNumber) filter.orderNumber = query.orderNumber;
  if (query.from || query.to) {
    filter.createdAt = {};
    if (query.from) filter.createdAt.$gte = query.from;
    if (query.to) filter.createdAt.$lte = query.to;
  }
  const find = Order.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit);
  if (admin) populateOrder(find);
  const [items, total] = await Promise.all([find, Order.countDocuments(filter)]);
  return { items, meta: buildMeta(total, page, limit) };
}

async function getById(id, user) {
  const admin = user.role === ROLES.ADMIN;
  const filter = admin ? { _id: id } : { _id: id, user: user._id };
  const query = Order.findOne(filter);
  if (admin) populateOrder(query);
  const order = await query;
  if (!order) throw ApiError.notFound('Order not found'); // 404 (not 403): do not reveal other users' order ids
  return order;
}

/**
 * Atomic state transition. The conditional update (status must currently be one of `allowedFrom`)
 * guarantees a cancelled order can only restore stock once, even with concurrent requests.
 */
async function transition(orderId, newStatus, { actorId, note, ownerId, allowedFrom }) {
  return withTransaction(async (session) => {
    const filter = { _id: orderId, status: { $in: allowedFrom } };
    if (ownerId) filter.user = ownerId;

    const $set = { status: newStatus };
    if (newStatus === ORDER_STATUS.CANCELLED) $set.cancelledAt = new Date();
    if (newStatus === ORDER_STATUS.DELIVERED) $set.deliveredAt = new Date();

    const updated = await Order.findOneAndUpdate(
      filter,
      { $set, $push: { statusHistory: { status: newStatus, changedBy: actorId, changedAt: new Date(), note: note || undefined } } },
      { new: true, ...sess(session) }
    );

    if (!updated) {
      const current = await Order.findOne(ownerId ? { _id: orderId, user: ownerId } : { _id: orderId }, 'status', sess(session)).lean();
      if (!current) throw ApiError.notFound('Order not found');
      const next = ORDER_TRANSITIONS[current.status];
      throw ApiError.conflict(
        `Cannot change order status from "${current.status}" to "${newStatus}"`,
        { currentStatus: current.status, allowedNext: next }
      );
    }

    if (newStatus === ORDER_STATUS.CANCELLED) {
      await restoreStock(updated.items, session);
    }
    return updated;
  });
}

const allowedSources = (target) =>
  Object.entries(ORDER_TRANSITIONS)
    .filter(([, targets]) => targets.includes(target))
    .map(([from]) => from);

async function updateStatus(orderId, status, actor, note) {
  const allowedFrom = allowedSources(status);
  if (!allowedFrom.length) {
    // "pending" is a start state only
    throw ApiError.conflict(`Orders cannot be moved to "${status}"`);
  }
  const order = await transition(orderId, status, { actorId: actor._id, note, allowedFrom });
  return populateOrder(Order.findById(order._id));
}

/** Customer self-service cancel: own order, only while still pending. */
async function cancelOwn(orderId, user, note) {
  return transition(orderId, ORDER_STATUS.CANCELLED, {
    actorId: user._id,
    note,
    ownerId: user._id,
    allowedFrom: [ORDER_STATUS.PENDING],
  });
}

module.exports = { createOrder, list, getById, updateStatus, cancelOwn };
