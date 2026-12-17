'use strict';
const Product = require('../src/models/Product');
const Order = require('../src/models/Order');
const { api, setupDb, clearDb, teardownDb, createUser, address, makeCategory, makeProduct } = require('./helpers');

let admin;
let alice;
let bob;
let cat;
beforeAll(setupDb);
afterAll(teardownDb);

beforeEach(async () => {
  await clearDb();
  admin = await createUser('admin');
  alice = await createUser('customer');
  bob = await createUser('customer');
  cat = await makeCategory(admin.auth, 'Gadgets');
});

const mk = (o = {}) => makeProduct(admin.auth, { name: 'Widget', sku: `W-${Math.random().toString(36).slice(2, 8)}`, price: 100, stock: 10, category: cat.id, ...o });
const place = (user, items, extra = {}) => api().post('/api/v1/orders').set(user.auth).send({ items, shippingAddress: address, ...extra });
const stockOf = async (id) => (await Product.findById(id)).stock;

describe('placing orders', () => {
  test('computes totals on the backend from DB prices (sale price honoured, client prices ignored), reduces stock', async () => {
    const a = await mk({ name: 'Item A', price: 100, salePrice: 80, stock: 10 });
    const b = await mk({ name: 'Item B', price: 19.99, stock: 5 });
    const res = await place(alice, [
      { product: a.id, quantity: 2, price: 0.01, unitPrice: 1 }, // forged prices must be ignored
      { product: b.id, quantity: 3 },
    ], { totalAmount: 1, status: 'delivered', user: bob.user.id });

    expect(res.status).toBe(201);
    const o = res.body.data;
    expect(o.status).toBe('pending');
    expect(o.user).toBe(alice.user.id);
    expect(o.items).toHaveLength(2);
    expect(o.items[0]).toMatchObject({ name: 'Item A', unitPrice: 80, quantity: 2, lineTotal: 160 });
    expect(o.items[1]).toMatchObject({ name: 'Item B', unitPrice: 19.99, quantity: 3, lineTotal: 59.97 });
    expect(o.totalAmount).toBe(219.97);
    expect(o.totalItems).toBe(5);
    expect(o.orderNumber).toMatch(/^ORD-\d{8}-[A-Z0-9]{8}$/);
    expect(o.statusHistory).toHaveLength(1);
    expect(await stockOf(a.id)).toBe(8);
    expect(await stockOf(b.id)).toBe(2);
  });

  test('no floating point drift in totals (0.1 x 3, 19.99 x 3 ...)', async () => {
    const p = await mk({ price: 0.1, stock: 10 });
    const q = await mk({ price: 0.2, stock: 10 });
    const res = await place(alice, [{ product: p.id, quantity: 3 }, { product: q.id, quantity: 1 }]);
    expect(res.body.data.totalAmount).toBe(0.5);
    expect(res.body.data.items[0].lineTotal).toBe(0.3);
  });

  test('duplicate product lines are merged', async () => {
    const p = await mk({ stock: 10 });
    const res = await place(alice, [{ product: p.id, quantity: 2 }, { product: p.id, quantity: 3 }]);
    expect(res.status).toBe(201);
    expect(res.body.data.items).toHaveLength(1);
    expect(res.body.data.items[0].quantity).toBe(5);
    expect(await stockOf(p.id)).toBe(5);
  });

  test('ordering exactly the remaining stock works and leaves 0; one more fails', async () => {
    const p = await mk({ stock: 3 });
    await place(alice, [{ product: p.id, quantity: 3 }]).then((r) => expect(r.status).toBe(201));
    expect(await stockOf(p.id)).toBe(0);
    const again = await place(bob, [{ product: p.id, quantity: 1 }]);
    expect(again.status).toBe(409);
    expect(again.body.message).toMatch(/insufficient stock/i);
    expect(await stockOf(p.id)).toBe(0);
  });

  test('insufficient stock is all-or-nothing: earlier lines are NOT reserved and no order is created', async () => {
    const ok = await mk({ name: 'Plenty', stock: 10 });
    const low = await mk({ name: 'Scarce', stock: 1 });
    const res = await place(alice, [{ product: ok.id, quantity: 4 }, { product: low.id, quantity: 2 }]);
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/Scarce/);
    expect(res.body.errors[0]).toMatchObject({ reason: 'insufficient_stock', requested: 2, available: 1 });
    expect(await stockOf(ok.id)).toBe(10);
    expect(await stockOf(low.id)).toBe(1);
    expect(await Order.countDocuments()).toBe(0);
  });

  test('inactive product 409, unknown product 404 (nothing reserved either way)', async () => {
    const ok = await mk({ stock: 5 });
    const off = await mk({ stock: 5, status: 'inactive' });
    expect((await place(alice, [{ product: ok.id, quantity: 1 }, { product: off.id, quantity: 1 }])).status).toBe(409);
    expect((await place(alice, [{ product: ok.id, quantity: 1 }, { product: '665f1c2e8a1b2c3d4e5f6a7b', quantity: 1 }])).status).toBe(404);
    expect(await stockOf(ok.id)).toBe(5);
  });

  test('authorization and validation', async () => {
    const p = await mk();
    await api().post('/api/v1/orders').send({ items: [{ product: p.id, quantity: 1 }], shippingAddress: address }).expect(401);
    await place(admin, [{ product: p.id, quantity: 1 }]).then((r) => expect(r.status).toBe(403));
    await place(alice, []).then((r) => expect(r.status).toBe(400));
    await place(alice, [{ product: p.id, quantity: 0 }]).then((r) => expect(r.status).toBe(400));
    await place(alice, [{ product: p.id, quantity: -2 }]).then((r) => expect(r.status).toBe(400));
    await place(alice, [{ product: p.id, quantity: 1.5 }]).then((r) => expect(r.status).toBe(400));
    await place(alice, [{ product: 'nope', quantity: 1 }]).then((r) => expect(r.status).toBe(400));
    await api().post('/api/v1/orders').set(alice.auth).send({ items: [{ product: p.id, quantity: 1 }] }).expect(400); // no address
    await api().post('/api/v1/orders').set(alice.auth).send({ items: [{ product: p.id, quantity: 1 }], shippingAddress: { fullName: 'x' } }).expect(400);
    expect(await stockOf(p.id)).toBe(10);
  });

  test('order keeps its price/name snapshot after product edits and deletion', async () => {
    const p = await mk({ name: 'Original', price: 50, stock: 5 });
    const o = (await place(alice, [{ product: p.id, quantity: 2 }])).body.data;
    await api().patch(`/api/v1/products/${p.id}`).set(admin.auth).send({ name: 'Renamed', price: 999 }).expect(200);
    await api().delete(`/api/v1/products/${p.id}`).set(admin.auth).expect(200);
    const got = (await api().get(`/api/v1/orders/${o.id}`).set(alice.auth)).body.data;
    expect(got.items[0]).toMatchObject({ name: 'Original', unitPrice: 50, lineTotal: 100 });
    expect(got.totalAmount).toBe(100);
  });
});

describe('concurrency / atomic stock', () => {
  test('30 parallel orders for 7 units -> exactly 7 succeed, stock never negative, no oversell', async () => {
    const p = await mk({ stock: 7 });
    const buyers = [alice, bob];
    const results = await Promise.all(Array.from({ length: 30 }, (_, i) => place(buyers[i % 2], [{ product: p.id, quantity: 1 }])));
    const ok = results.filter((r) => r.status === 201);
    const conflict = results.filter((r) => r.status === 409);
    expect(ok).toHaveLength(7);
    expect(conflict).toHaveLength(23);
    expect(await stockOf(p.id)).toBe(0);
    expect(await Order.countDocuments()).toBe(7);
  });

  test('parallel multi-product orders in opposite line order cannot deadlock or oversell', async () => {
    const a = await mk({ name: 'Item A', stock: 10 });
    const b = await mk({ name: 'Item B', stock: 10 });
    const reqs = Array.from({ length: 20 }, (_, i) =>
      place(i % 2 ? alice : bob, i % 2 ? [{ product: a.id, quantity: 1 }, { product: b.id, quantity: 1 }] : [{ product: b.id, quantity: 1 }, { product: a.id, quantity: 1 }]));
    const results = await Promise.all(reqs);
    const ok = results.filter((r) => r.status === 201).length;
    expect(ok).toBe(10);
    expect(results.filter((r) => r.status === 409)).toHaveLength(10);
    expect(await stockOf(a.id)).toBe(0);
    expect(await stockOf(b.id)).toBe(0);
  });

  test('stock accounting always balances: initial = remaining + sum(ordered)', async () => {
    const p = await mk({ stock: 25 });
    const qtys = [3, 5, 2, 4, 6, 1, 7, 2, 5, 3];
    await Promise.all(qtys.map((q, i) => place(i % 2 ? alice : bob, [{ product: p.id, quantity: q }])));
    const orders = await Order.find();
    const ordered = orders.reduce((s, o) => s + o.totalItems, 0);
    expect(ordered + (await stockOf(p.id))).toBe(25);
    expect(await stockOf(p.id)).toBeGreaterThanOrEqual(0);
  });
});

describe('viewing orders', () => {
  test('customers only see their own; foreign order id is 404; admin sees all with filters', async () => {
    const p = await mk({ stock: 50 });
    const a1 = (await place(alice, [{ product: p.id, quantity: 1 }])).body.data;
    await place(alice, [{ product: p.id, quantity: 2 }]);
    const b1 = (await place(bob, [{ product: p.id, quantity: 3 }])).body.data;

    const mine = await api().get('/api/v1/orders').set(alice.auth);
    expect(mine.status).toBe(200);
    expect(mine.body.meta.total).toBe(2);
    expect(mine.body.data.every((o) => o.user === alice.user.id)).toBe(true);
    // forging the user filter must not leak other customers' orders
    const forged = await api().get(`/api/v1/orders?user=${bob.user.id}`).set(alice.auth);
    expect(forged.body.meta.total).toBe(2);
    expect(forged.body.data.every((o) => o.user === alice.user.id)).toBe(true);

    await api().get(`/api/v1/orders/${a1.id}`).set(alice.auth).expect(200);
    await api().get(`/api/v1/orders/${b1.id}`).set(alice.auth).expect(404);
    await api().get(`/api/v1/orders/${a1.id}`).expect(401);
    await api().get('/api/v1/orders/xyz').set(alice.auth).expect(400);

    const all = await api().get('/api/v1/orders').set(admin.auth);
    expect(all.body.meta.total).toBe(3);
    expect(all.body.data[0].user).toMatchObject({ name: expect.any(String), email: expect.any(String) });
    const byUser = await api().get(`/api/v1/orders?user=${bob.user.id}`).set(admin.auth);
    expect(byUser.body.meta.total).toBe(1);
    const byNo = await api().get(`/api/v1/orders?orderNumber=${b1.orderNumber.toLowerCase()}`).set(admin.auth);
    expect(byNo.body.meta.total).toBe(1);
    await api().get(`/api/v1/orders/${b1.id}`).set(admin.auth).expect(200);
  });

  test('status filter, pagination, date range validation', async () => {
    const p = await mk({ stock: 50 });
    const o1 = (await place(alice, [{ product: p.id, quantity: 1 }])).body.data;
    await place(alice, [{ product: p.id, quantity: 1 }]);
    await api().patch(`/api/v1/orders/${o1.id}/status`).set(admin.auth).send({ status: 'confirmed' }).expect(200);

    expect((await api().get('/api/v1/orders?status=confirmed').set(alice.auth)).body.meta.total).toBe(1);
    expect((await api().get('/api/v1/orders?status=pending&limit=1').set(alice.auth)).body.meta.totalPages).toBe(1);
    expect((await api().get('/api/v1/orders?limit=1&page=2').set(alice.auth)).body.data).toHaveLength(1);
    await api().get('/api/v1/orders?status=bogus').set(alice.auth).expect(400);
    await api().get('/api/v1/orders?to=2020-01-01').set(alice.auth).expect(200); // `to` alone is fine
    await api().get('/api/v1/orders?from=2030-01-01&to=2020-01-01').set(alice.auth).expect(400);
    const future = await api().get('/api/v1/orders?from=2999-01-01').set(alice.auth);
    expect(future.body.meta.total).toBe(0);
  });
});

describe('status workflow & cancellation', () => {
  const fresh = async (qty = 2, stock = 10) => {
    const p = await mk({ stock });
    const o = (await place(alice, [{ product: p.id, quantity: qty }])).body.data;
    return { p, o };
  };
  const setStatus = (id, status, auth = admin.auth) => api().patch(`/api/v1/orders/${id}/status`).set(auth).send({ status });

  test('admin walks the happy path and history is recorded', async () => {
    const { o } = await fresh();
    for (const s of ['confirmed', 'processing', 'shipped', 'delivered']) {
      const r = await setStatus(o.id, s);
      expect(r.status).toBe(200);
      expect(r.body.data.status).toBe(s);
    }
    const final = (await api().get(`/api/v1/orders/${o.id}`).set(alice.auth)).body.data;
    expect(final.statusHistory.map((h) => h.status)).toEqual(['pending', 'confirmed', 'processing', 'shipped', 'delivered']);
    expect(final.deliveredAt).toBeTruthy();
    expect(final.statusHistory[1].changedBy).toBe(admin.user.id);
  });

  test('invalid transitions -> 409 with allowed next states; customers cannot change status', async () => {
    const { o } = await fresh();
    const skip = await setStatus(o.id, 'shipped');
    expect(skip.status).toBe(409);
    expect(skip.body.errors).toMatchObject({ currentStatus: 'pending', allowedNext: ['confirmed', 'cancelled'] });
    expect((await setStatus(o.id, 'pending')).status).toBe(409);
    await setStatus(o.id, 'confirmed').then((r) => expect(r.status).toBe(200));
    expect((await setStatus(o.id, 'confirmed')).status).toBe(409); // same status
    expect((await setStatus(o.id, 'delivered')).status).toBe(409);
    expect((await setStatus(o.id, 'confirmed', alice.auth)).status).toBe(403);
    expect((await setStatus(o.id, 'nonsense')).status).toBe(400);
    expect((await setStatus('665f1c2e8a1b2c3d4e5f6a7b', 'confirmed')).status).toBe(404);
  });

  test('admin cancel restores stock exactly once; terminal states are final', async () => {
    const { p, o } = await fresh(4, 10);
    expect(await stockOf(p.id)).toBe(6);
    await setStatus(o.id, 'cancelled').then((r) => {
      expect(r.status).toBe(200);
      expect(r.body.data.cancelledAt).toBeTruthy();
    });
    expect(await stockOf(p.id)).toBe(10);
    expect((await setStatus(o.id, 'cancelled')).status).toBe(409);
    expect((await setStatus(o.id, 'confirmed')).status).toBe(409);
    expect(await stockOf(p.id)).toBe(10);
  });

  test('cannot cancel after shipping; delivered is final', async () => {
    const { p, o } = await fresh(1, 5);
    for (const s of ['confirmed', 'processing', 'shipped']) await setStatus(o.id, s);
    expect((await setStatus(o.id, 'cancelled')).status).toBe(409);
    await setStatus(o.id, 'delivered');
    expect((await setStatus(o.id, 'cancelled')).status).toBe(409);
    expect(await stockOf(p.id)).toBe(4);
  });

  test('customer cancels own pending order (stock restored); not others\', not once confirmed, not twice', async () => {
    const { p, o } = await fresh(3, 10);
    await api().post(`/api/v1/orders/${o.id}/cancel`).set(bob.auth).expect(404);
    await api().post(`/api/v1/orders/${o.id}/cancel`).expect(401);
    await api().post(`/api/v1/orders/${o.id}/cancel`).set(admin.auth).expect(403);
    const r = await api().post(`/api/v1/orders/${o.id}/cancel`).set(alice.auth).send({ note: 'changed my mind' });
    expect(r.status).toBe(200);
    expect(r.body.data.status).toBe('cancelled');
    expect(r.body.data.statusHistory.at(-1)).toMatchObject({ status: 'cancelled', note: 'changed my mind', changedBy: alice.user.id });
    expect(await stockOf(p.id)).toBe(10);
    await api().post(`/api/v1/orders/${o.id}/cancel`).set(alice.auth).expect(409);

    const second = (await place(alice, [{ product: p.id, quantity: 1 }])).body.data;
    await setStatus(second.id, 'confirmed');
    await api().post(`/api/v1/orders/${second.id}/cancel`).set(alice.auth).expect(409);
    expect(await stockOf(p.id)).toBe(9);
  });

  test('concurrent double-cancel restores stock only once', async () => {
    const { p, o } = await fresh(5, 10);
    const results = await Promise.all([
      api().post(`/api/v1/orders/${o.id}/cancel`).set(alice.auth).send({}),
      api().post(`/api/v1/orders/${o.id}/cancel`).set(alice.auth).send({}),
      setStatus(o.id, 'cancelled'),
      setStatus(o.id, 'cancelled'),
    ]);
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(3);
    expect(await stockOf(p.id)).toBe(10);
  });

  test('cancelling a product-deleted order does not crash and does not resurrect the product', async () => {
    const { p, o } = await fresh(2, 5);
    await api().delete(`/api/v1/products/${p.id}`).set(admin.auth).expect(200);
    await setStatus(o.id, 'cancelled').then((r) => expect(r.status).toBe(200));
    expect(await Product.countDocuments()).toBe(0);
  });
});
