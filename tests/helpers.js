'use strict';
const mongoose = require('mongoose');
const request = require('supertest');
const app = require('../src/app');
const config = require('../src/config/env');
const { connectDB, disconnectDB } = require('../src/config/db');
const User = require('../src/models/User');
const Category = require('../src/models/Category');
const Product = require('../src/models/Product');
const Order = require('../src/models/Order');
const { signToken } = require('../src/utils/token');

const api = () => request(app);

async function setupDb() {
  await connectDB(config.mongoUri);
  // safety net: tests wipe the database they connect to
  if (!/_test$/.test(mongoose.connection.name)) {
    throw new Error(`Refusing to run tests on database "${mongoose.connection.name}" (name must end with _test)`);
  }
  await mongoose.connection.dropDatabase();
  await Promise.all([User, Category, Product, Order].map((m) => m.init()));
}

async function clearDb() {
  await Promise.all([User, Category, Product, Order].map((m) => m.deleteMany({})));
}

async function teardownDb() {
  await mongoose.connection.dropDatabase();
  await disconnectDB();
}

let counter = 0;
async function createUser(role = 'customer', overrides = {}) {
  counter += 1;
  const user = await User.create({
    name: `${role} ${counter}`,
    email: `${role}${counter}.${Date.now()}@example.com`,
    password: await User.hashPassword('Passw0rd!23'),
    role,
    ...overrides,
  });
  return { user, token: signToken(user), auth: { Authorization: `Bearer ${signToken(user)}` } };
}

const bearer = (token) => ({ Authorization: `Bearer ${token}` });

const address = {
  fullName: 'Asha Menon', phone: '+91 98765 43210', line1: '12 MG Road',
  city: 'Thiruvananthapuram', state: 'Kerala', postalCode: '695001', country: 'India',
};

async function makeCategory(adminAuth, name, parent) {
  const res = await api().post('/api/v1/categories').set(adminAuth).send({ name, ...(parent ? { parent } : {}) });
  if (res.status !== 201) throw new Error(`makeCategory failed: ${JSON.stringify(res.body)}`);
  return res.body.data;
}

async function makeProduct(adminAuth, data) {
  const res = await api().post('/api/v1/products').set(adminAuth).send(data);
  if (res.status !== 201) throw new Error(`makeProduct failed: ${JSON.stringify(res.body)}`);
  return res.body.data;
}

module.exports = { api, setupDb, clearDb, teardownDb, createUser, bearer, address, makeCategory, makeProduct };
