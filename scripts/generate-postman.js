'use strict';
/* Generates postman_collection.json (Postman v2.1). Run: npm run docs:postman
   The collection is a self-checking end-to-end flow: every request asserts its status code,
   ids/tokens are captured into collection variables, so "Run collection" (or newman) works with zero setup
   once the admin has been seeded (npm run seed). */
const fs = require('fs');
const path = require('path');

const BASE = '{{baseUrl}}/api/v1';
const bearer = (v) => ({ type: 'bearer', bearer: [{ key: 'token', value: `{{${v}}}`, type: 'string' }] });
const AUTH = { admin: bearer('adminToken'), customer: bearer('customerToken'), none: { type: 'noauth' } };

function toUrl(raw) {
  const [p, q] = raw.replace('{{baseUrl}}', '').split('?');
  return {
    raw,
    host: ['{{baseUrl}}'],
    path: p.split('/').filter(Boolean),
    ...(q ? { query: q.split('&').map((kv) => { const [key, ...v] = kv.split('='); return { key, value: v.join('=') }; }) } : {}),
  };
}

function r(name, method, url, { as = 'none', body, expect = 200, capture = {}, tests = [], pre = [] } = {}) {
  const script = [`pm.test('${method} ${name.replace(/'/g, '')} -> ${expect}', () => pm.response.to.have.status(${expect}));`];
  const caps = Object.entries(capture);
  if (caps.length || tests.length) script.push('const j = pm.response.json();');
  caps.forEach(([v, expr]) => script.push(`pm.collectionVariables.set('${v}', String(${expr}));`));
  tests.forEach((t) => script.push(t));
  const item = {
    name,
    request: {
      method,
      auth: AUTH[as],
      header: body ? [{ key: 'Content-Type', value: 'application/json' }] : [],
      url: toUrl(url),
      ...(body ? { body: { mode: 'raw', raw: JSON.stringify(body, null, 2), options: { raw: { language: 'json' } } } } : {}),
    },
    event: [{ listen: 'test', script: { type: 'text/javascript', exec: script } }],
  };
  if (pre.length) item.event.unshift({ listen: 'prerequest', script: { type: 'text/javascript', exec: pre } });
  return item;
}
const folder = (name, item, description) => ({ name, description, item });
const ok = (cond, msg) => `pm.test('${msg}', () => pm.expect(${cond}).to.be.true);`;

const address = { fullName: 'Asha Menon', phone: '+91 98765 43210', line1: '12 MG Road', city: 'Thiruvananthapuram', state: 'Kerala', postalCode: '695001', country: 'India' };

const items = [
  folder('0. Health', [r('Health check', 'GET', '{{baseUrl}}/health')]),

  folder('1. Auth', [
    r('Register customer', 'POST', `${BASE}/auth/register`, {
      expect: 201,
      pre: ["if (!pm.collectionVariables.get('runId')) pm.collectionVariables.set('runId', Date.now().toString(36));", "pm.collectionVariables.set('customerEmail', 'cust_' + pm.collectionVariables.get('runId') + '@example.com');"],
      body: { name: 'Asha Menon', email: '{{customerEmail}}', password: 'Passw0rd!23' },
      capture: { customerToken: 'j.data.token', customerId: 'j.data.user.id' },
      tests: [ok("j.data.user.role === 'customer' && !('password' in j.data.user)", 'role is customer and password is not exposed')],
    }),
    r('Register - duplicate email (409)', 'POST', `${BASE}/auth/register`, { expect: 409, body: { name: 'Asha Menon', email: '{{customerEmail}}', password: 'Passw0rd!23' } }),
    r('Register - weak password (400)', 'POST', `${BASE}/auth/register`, { expect: 400, body: { name: 'Weak', email: 'weak@example.com', password: 'abc' } }),
    r('Login admin (seeded)', 'POST', `${BASE}/auth/login`, { body: { email: '{{adminEmail}}', password: '{{adminPassword}}' }, capture: { adminToken: 'j.data.token', adminId: 'j.data.user.id' }, tests: [ok("j.data.user.role === 'admin'", 'is admin')] }),
    r('Login customer', 'POST', `${BASE}/auth/login`, { body: { email: '{{customerEmail}}', password: 'Passw0rd!23' }, capture: { customerToken: 'j.data.token' } }),
    r('Login - wrong password (401)', 'POST', `${BASE}/auth/login`, { expect: 401, body: { email: '{{customerEmail}}', password: 'Wrong12345' } }),
  ]),

  folder('2. Users', [
    r('My profile', 'GET', `${BASE}/users/me`, { as: 'customer' }),
    r('Update my profile', 'PATCH', `${BASE}/users/me`, { as: 'customer', body: { phone: '+91 98765 43210', address: { city: 'Kochi', country: 'India' } }, tests: [ok("j.data.address.city === 'Kochi'", 'address saved')] }),
    r('Admin: list users', 'GET', `${BASE}/users?page=1&limit=10&role=customer`, { as: 'admin', tests: [ok('Array.isArray(j.data) && j.meta.page === 1', 'paginated list')] }),
    r('Admin: get user', 'GET', `${BASE}/users/{{customerId}}`, { as: 'admin' }),
    r('Customer cannot list users (403)', 'GET', `${BASE}/users`, { as: 'customer', expect: 403 }),
    r('Admin: deactivate customer', 'PATCH', `${BASE}/users/{{customerId}}/status`, { as: 'admin', body: { isActive: false }, tests: [ok('j.data.isActive === false', 'deactivated')] }),
    r('Deactivated customer is blocked (403)', 'GET', `${BASE}/users/me`, { as: 'customer', expect: 403 }),
    r('Admin: activate customer', 'PATCH', `${BASE}/users/{{customerId}}/status`, { as: 'admin', body: { isActive: true } }),
  ]),

  folder('3. Categories (multi-level)', [
    r('Create root: Electronics', 'POST', `${BASE}/categories`, { as: 'admin', expect: 201, body: { name: 'Electronics {{runId}}' }, capture: { catElectronics: 'j.data.id' } }),
    r('Create: Mobiles (child)', 'POST', `${BASE}/categories`, { as: 'admin', expect: 201, body: { name: 'Mobiles', parent: '{{catElectronics}}' }, capture: { catMobiles: 'j.data.id' }, tests: [ok('j.data.level === 1', 'level 1')] }),
    r('Create: Android Phones (grandchild)', 'POST', `${BASE}/categories`, { as: 'admin', expect: 201, body: { name: 'Android Phones', parent: '{{catMobiles}}' }, capture: { catAndroid: 'j.data.id' } }),
    r('Create: Samsung (level 3)', 'POST', `${BASE}/categories`, { as: 'admin', expect: 201, body: { name: 'Samsung', parent: '{{catAndroid}}' }, capture: { catSamsung: 'j.data.id' }, tests: [ok('j.data.level === 3 && j.data.ancestors.length === 3', 'level 3 with 3 ancestors')] }),
    r('Create: Computers', 'POST', `${BASE}/categories`, { as: 'admin', expect: 201, body: { name: 'Computers', parent: '{{catElectronics}}' }, capture: { catComputers: 'j.data.id' } }),
    r('Create: Laptops', 'POST', `${BASE}/categories`, { as: 'admin', expect: 201, body: { name: 'Laptops', parent: '{{catComputers}}' }, capture: { catLaptops: 'j.data.id' } }),
    r('Duplicate sibling name (409)', 'POST', `${BASE}/categories`, { as: 'admin', expect: 409, body: { name: 'mobiles', parent: '{{catElectronics}}' } }),
    r('Customer cannot create (403)', 'POST', `${BASE}/categories`, { as: 'customer', expect: 403, body: { name: 'Nope' } }),
    r('Full category tree (public)', 'GET', `${BASE}/categories/tree`, { tests: [ok("j.data.some(n => n.id === pm.collectionVariables.get('catElectronics') && n.children.length >= 2)", 'electronics has nested children')] }),
    r('List categories (flat, paginated)', 'GET', `${BASE}/categories?parent={{catElectronics}}&limit=10`, { tests: [ok('j.meta.total === 2', 'two direct children')] }),
    r('Get category (breadcrumb + children)', 'GET', `${BASE}/categories/{{catAndroid}}`, { tests: [ok('j.data.ancestors.length === 2 && j.data.children.length === 1', 'breadcrumb + children')] }),
    r('Rename category', 'PATCH', `${BASE}/categories/{{catLaptops}}`, { as: 'admin', body: { name: 'Laptops & Notebooks' }, tests: [ok("j.data.slug === 'laptops-notebooks'", 'slug regenerated')] }),
    r('Circular move blocked (400)', 'PATCH', `${BASE}/categories/{{catElectronics}}`, { as: 'admin', expect: 400, body: { parent: '{{catSamsung}}' } }),
    r('Self-parent blocked (400)', 'PATCH', `${BASE}/categories/{{catMobiles}}`, { as: 'admin', expect: 400, body: { parent: '{{catMobiles}}' } }),
    r('Delete category with children blocked (409)', 'DELETE', `${BASE}/categories/{{catMobiles}}`, { as: 'admin', expect: 409 }),
  ]),

  folder('4. Products', [
    r('Create product (Samsung)', 'POST', `${BASE}/products`, { as: 'admin', expect: 201, body: { name: 'Galaxy S24', sku: 'S24-{{runId}}', description: 'Flagship android phone', price: 79999, salePrice: 74999, stock: 5, category: '{{catSamsung}}' }, capture: { productPhone: 'j.data.id' }, tests: [ok('j.data.effectivePrice === 74999', 'effective price = sale price')] }),
    r('Create product (Laptop)', 'POST', `${BASE}/products`, { as: 'admin', expect: 201, body: { name: 'Zenbook 14', sku: 'ZEN-{{runId}}', price: 89990, stock: 10, category: '{{catLaptops}}' }, capture: { productLaptop: 'j.data.id' } }),
    r('Duplicate SKU (409)', 'POST', `${BASE}/products`, { as: 'admin', expect: 409, body: { name: 'Clone', sku: 's24-{{runId}}', price: 1, category: '{{catSamsung}}' } }),
    r('Sale price above price (400)', 'POST', `${BASE}/products`, { as: 'admin', expect: 400, body: { name: 'Bad', sku: 'BAD-{{runId}}', price: 10, salePrice: 20, category: '{{catSamsung}}' } }),
    r('Customer cannot create product (403)', 'POST', `${BASE}/products`, { as: 'customer', expect: 403, body: { name: 'Nope', sku: 'NOPE', price: 1, category: '{{catSamsung}}' } }),
    r('List - parent category includes sub-categories', 'GET', `${BASE}/products?category={{catElectronics}}&sort=price_asc`, { tests: [ok('j.meta.total === 2 && j.data[0].effectivePrice <= j.data[1].effectivePrice', 'both products found, sorted by price')] }),
    r('List - leaf category', 'GET', `${BASE}/products?category={{catSamsung}}`, { tests: [ok('j.meta.total === 1', 'only the phone')] }),
    r('List - search + price filter + pagination', 'GET', `${BASE}/products?q=galaxy&minPrice=70000&maxPrice=80000&inStock=true&page=1&limit=5&sort=newest`, { tests: [ok('j.meta.total === 1 && j.data[0].name === "Galaxy S24"', 'search + price + stock filters')] }),
    r('Get product', 'GET', `${BASE}/products/{{productPhone}}`, { tests: [ok("j.data.category.name === 'Samsung'", 'category populated')] }),
    r('Update product', 'PATCH', `${BASE}/products/{{productPhone}}`, { as: 'admin', body: { stock: 6, salePrice: null }, tests: [ok('j.data.stock === 6 && j.data.effectivePrice === 79999', 'stock updated, sale removed')] }),
    r('Restore sale price', 'PATCH', `${BASE}/products/{{productPhone}}`, { as: 'admin', body: { salePrice: 74999, stock: 5 } }),
  ]),

  folder('5. Orders', [
    r('Place order (customer)', 'POST', `${BASE}/orders`, {
      as: 'customer', expect: 201,
      body: { items: [{ product: '{{productPhone}}', quantity: 2 }, { product: '{{productLaptop}}', quantity: 1 }], shippingAddress: address, notes: 'Leave at the door' },
      capture: { orderId: 'j.data.id' },
      tests: [ok('j.data.totalAmount === 2 * 74999 + 89990 && j.data.status === "pending"', 'total calculated by backend'), ok('j.data.items.length === 2', 'two lines')],
    }),
    r('Stock was reduced', 'GET', `${BASE}/products/{{productPhone}}`, { tests: [ok('j.data.stock === 3', 'stock 5 -> 3')] }),
    r('Insufficient stock (409)', 'POST', `${BASE}/orders`, { as: 'customer', expect: 409, body: { items: [{ product: '{{productPhone}}', quantity: 999 }], shippingAddress: address } }),
    r('Admin cannot place orders (403)', 'POST', `${BASE}/orders`, { as: 'admin', expect: 403, body: { items: [{ product: '{{productPhone}}', quantity: 1 }], shippingAddress: address } }),
    r('My orders', 'GET', `${BASE}/orders?status=pending`, { as: 'customer', tests: [ok('j.meta.total >= 1', 'own orders listed')] }),
    r('Get my order', 'GET', `${BASE}/orders/{{orderId}}`, { as: 'customer' }),
    r('Admin: list all orders', 'GET', `${BASE}/orders?page=1&limit=20`, { as: 'admin' }),
    r('Admin: confirm', 'PATCH', `${BASE}/orders/{{orderId}}/status`, { as: 'admin', body: { status: 'confirmed' } }),
    r('Admin: invalid transition (409)', 'PATCH', `${BASE}/orders/{{orderId}}/status`, { as: 'admin', expect: 409, body: { status: 'delivered' } }),
    r('Admin: processing', 'PATCH', `${BASE}/orders/{{orderId}}/status`, { as: 'admin', body: { status: 'processing' } }),
    r('Admin: shipped', 'PATCH', `${BASE}/orders/{{orderId}}/status`, { as: 'admin', body: { status: 'shipped' } }),
    r('Admin: delivered', 'PATCH', `${BASE}/orders/{{orderId}}/status`, { as: 'admin', body: { status: 'delivered' }, tests: [ok('j.data.statusHistory.length === 5', 'full history recorded')] }),
    r('Customer cannot update status (403)', 'PATCH', `${BASE}/orders/{{orderId}}/status`, { as: 'customer', expect: 403, body: { status: 'cancelled' } }),
    r('Place 2nd order', 'POST', `${BASE}/orders`, { as: 'customer', expect: 201, body: { items: [{ product: '{{productPhone}}', quantity: 1 }], shippingAddress: address }, capture: { orderId2: 'j.data.id' } }),
    r('Customer cancels pending order', 'POST', `${BASE}/orders/{{orderId2}}/cancel`, { as: 'customer', body: { note: 'changed my mind' }, tests: [ok('j.data.status === "cancelled"', 'cancelled')] }),
    r('Stock restored after cancel', 'GET', `${BASE}/products/{{productPhone}}`, { tests: [ok('j.data.stock === 3', 'stock back to 3')] }),
  ]),

  folder('6. Cleanup (keeps the collection re-runnable)', [
    r('Delete phone product', 'DELETE', `${BASE}/products/{{productPhone}}`, { as: 'admin' }),
    r('Delete laptop product', 'DELETE', `${BASE}/products/{{productLaptop}}`, { as: 'admin' }),
    r('Delete Samsung', 'DELETE', `${BASE}/categories/{{catSamsung}}`, { as: 'admin' }),
    r('Delete Android Phones', 'DELETE', `${BASE}/categories/{{catAndroid}}`, { as: 'admin' }),
    r('Delete Mobiles', 'DELETE', `${BASE}/categories/{{catMobiles}}`, { as: 'admin' }),
    r('Delete Laptops', 'DELETE', `${BASE}/categories/{{catLaptops}}`, { as: 'admin' }),
    r('Delete Computers', 'DELETE', `${BASE}/categories/{{catComputers}}`, { as: 'admin' }),
    r('Delete Electronics', 'DELETE', `${BASE}/categories/{{catElectronics}}`, { as: 'admin' }),
  ]),
];

const collection = {
  info: {
    name: 'E-commerce REST API',
    description: 'End-to-end collection. 1) npm run seed  2) npm run dev  3) Run the collection (folders in order). Variables adminEmail/adminPassword must match your seeded admin (.env).',
    schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
  },
  auth: AUTH.none,
  variable: [
    { key: 'baseUrl', value: 'http://localhost:3000' },
    { key: 'adminEmail', value: 'admin@example.com' },
    { key: 'adminPassword', value: 'Admin@12345' },
    ...['runId', 'customerEmail', 'adminToken', 'customerToken', 'adminId', 'customerId', 'orderId', 'orderId2', 'productPhone', 'productLaptop',
      'catElectronics', 'catMobiles', 'catAndroid', 'catSamsung', 'catComputers', 'catLaptops'].map((key) => ({ key, value: '' })),
  ],
  event: [{ listen: 'prerequest', script: { type: 'text/javascript', exec: ["if (!pm.collectionVariables.get('runId')) pm.collectionVariables.set('runId', Date.now().toString(36));"] } }],
  item: items,
};

const out = path.resolve(__dirname, '..', 'postman_collection.json');
fs.writeFileSync(out, `${JSON.stringify(collection, null, 2)}\n`);
console.log(`Wrote ${out} (${items.reduce((n, f) => n + f.item.length, 0)} requests)`);
