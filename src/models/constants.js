'use strict';

const ROLES = Object.freeze({ ADMIN: 'admin', CUSTOMER: 'customer' });

const ORDER_STATUS = Object.freeze({
  PENDING: 'pending',
  CONFIRMED: 'confirmed',
  PROCESSING: 'processing',
  SHIPPED: 'shipped',
  DELIVERED: 'delivered',
  CANCELLED: 'cancelled',
});

// pending -> confirmed -> processing -> shipped -> delivered ; cancel allowed until shipped.
const ORDER_TRANSITIONS = Object.freeze({
  pending: ['confirmed', 'cancelled'],
  confirmed: ['processing', 'cancelled'],
  processing: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: [],
});

const PRODUCT_STATUS = Object.freeze({ ACTIVE: 'active', INACTIVE: 'inactive' });

module.exports = { ROLES, ORDER_STATUS, ORDER_TRANSITIONS, PRODUCT_STATUS };
