'use strict';
const { api, setupDb, clearDb, teardownDb, createUser, makeCategory, makeProduct } = require('./helpers');

let admin;
let customer;
let cat; // electronics tree
beforeAll(setupDb);
afterAll(teardownDb);

beforeEach(async () => {
  await clearDb();
  admin = await createUser('admin');
  customer = await createUser('customer');
  cat = {};
  cat.electronics = await makeCategory(admin.auth, 'Electronics');
  cat.mobiles = await makeCategory(admin.auth, 'Mobiles', cat.electronics.id);
  cat.android = await makeCategory(admin.auth, 'Android Phones', cat.mobiles.id);
  cat.samsung = await makeCategory(admin.auth, 'Samsung', cat.android.id);
  cat.iphones = await makeCategory(admin.auth, 'iPhones', cat.mobiles.id);
  cat.computers = await makeCategory(admin.auth, 'Computers', cat.electronics.id);
  cat.laptops = await makeCategory(admin.auth, 'Laptops', cat.computers.id);
  cat.books = await makeCategory(admin.auth, 'Books');
});

const base = (o = {}) => ({ name: 'Item', sku: `SKU-${Math.random().toString(36).slice(2, 8)}`, price: 100, stock: 10, category: cat.samsung.id, ...o });

describe('admin CRUD', () => {
  test('create returns populated category + effectivePrice; sku uppercased', async () => {
    const res = await api().post('/api/v1/products').set(admin.auth).send(base({ name: 'Galaxy S24', sku: 'sam-s24', price: 799.99, salePrice: 699.5, description: 'Flagship' }));
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ sku: 'SAM-S24', price: 799.99, salePrice: 699.5, effectivePrice: 699.5, stock: 10, status: 'active' });
    expect(res.body.data.category).toMatchObject({ id: cat.samsung.id, name: 'Samsung' });
  });

  test('authorization: customers 403, anonymous 401 for every write', async () => {
    const p = await makeProduct(admin.auth, base());
    for (const [method, url] of [['post', '/api/v1/products'], ['patch', `/api/v1/products/${p.id}`], ['delete', `/api/v1/products/${p.id}`]]) {
      await api()[method](url).set(customer.auth).send(base()).expect(403);
      await api()[method](url).send(base()).expect(401);
    }
  });

  test.each([
    ['salePrice above price', { price: 50, salePrice: 60 }],
    ['negative price', { price: -1 }],
    ['negative stock', { stock: -5 }],
    ['fractional stock', { stock: 1.5 }],
    ['missing category', { category: undefined }],
    ['bad category id', { category: 'abc' }],
    ['missing name', { name: undefined }],
    ['non-numeric price', { price: 'free' }],
  ])('validation: %s -> 400', async (_n, over) => {
    await api().post('/api/v1/products').set(admin.auth).send(base(over)).expect(400);
  });

  test('unknown category 400; duplicate SKU 409 (case-insensitive)', async () => {
    await api().post('/api/v1/products').set(admin.auth).send(base({ category: '665f1c2e8a1b2c3d4e5f6a7b' })).expect(400);
    await makeProduct(admin.auth, base({ sku: 'DUP-1' }));
    await api().post('/api/v1/products').set(admin.auth).send(base({ sku: 'dup-1' })).expect(409);
  });

  test('update: partial, price/sale math, move category, sku clash, sale > price rejected on merged state', async () => {
    const p = await makeProduct(admin.auth, base({ price: 100, salePrice: 80 }));
    const other = await makeProduct(admin.auth, base({ sku: 'OTHER-1' }));

    const r1 = await api().patch(`/api/v1/products/${p.id}`).set(admin.auth).send({ salePrice: null });
    expect(r1.body.data).toMatchObject({ salePrice: null, effectivePrice: 100 });
    const r2 = await api().patch(`/api/v1/products/${p.id}`).set(admin.auth).send({ price: 120, salePrice: 90, stock: 3, category: cat.laptops.id });
    expect(r2.body.data).toMatchObject({ price: 120, effectivePrice: 90, stock: 3 });
    expect(r2.body.data.category.name).toBe('Laptops');

    await api().patch(`/api/v1/products/${p.id}`).set(admin.auth).send({ price: 50 }).expect(400); // would put sale (90) above price
    await api().patch(`/api/v1/products/${p.id}`).set(admin.auth).send({ salePrice: 500 }).expect(400);
    await api().patch(`/api/v1/products/${p.id}`).set(admin.auth).send({ sku: other.sku }).expect(409);
    await api().patch(`/api/v1/products/${p.id}`).set(admin.auth).send({ category: '665f1c2e8a1b2c3d4e5f6a7b' }).expect(400);
    await api().patch(`/api/v1/products/${p.id}`).set(admin.auth).send({}).expect(400);
    await api().patch('/api/v1/products/665f1c2e8a1b2c3d4e5f6a7b').set(admin.auth).send({ stock: 1 }).expect(404);
  });

  test('delete', async () => {
    const p = await makeProduct(admin.auth, base());
    await api().delete(`/api/v1/products/${p.id}`).set(admin.auth).expect(200);
    await api().delete(`/api/v1/products/${p.id}`).set(admin.auth).expect(404);
    await api().get(`/api/v1/products/${p.id}`).expect(404);
  });
});

describe('customer listing', () => {
  let ids;
  beforeEach(async () => {
    const mk = (name, sku, price, salePrice, stock, category, extra = {}) => makeProduct(admin.auth, { name, sku, price, salePrice, stock, category: category.id, ...extra });
    ids = {
      s24: (await mk('Galaxy S24', 'SAM-S24', 800, 700, 5, cat.samsung, { description: 'Flagship android' })).id,
      a55: (await mk('Galaxy A55', 'SAM-A55', 400, null, 0, cat.samsung)).id,
      ip15: (await mk('iPhone 15', 'IP-15', 900, null, 8, cat.iphones)).id,
      zen: (await mk('Zenbook', 'LAP-ZEN', 1200, 950, 3, cat.laptops)).id,
      book: (await mk('Node.js in Action', 'BK-NODE', 30, null, 100, cat.books)).id,
      hidden: (await mk('Secret Phone', 'HID-1', 10, null, 5, cat.samsung, { status: 'inactive' })).id,
    };
  });
  const list = async (qs = '', auth) => {
    const r = api().get(`/api/v1/products${qs}`);
    return auth ? r.set(auth) : r;
  };
  const names = (res) => res.body.data.map((p) => p.name);

  test('public access, pagination meta, default newest first', async () => {
    const res = await list('?limit=2');
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(2);
    expect(res.body.meta).toMatchObject({ total: 5, page: 1, limit: 2, totalPages: 3, hasNext: true, hasPrev: false });
    expect(names(res)).toEqual(['Node.js in Action', 'Zenbook']);
    const last = await list('?limit=2&page=3');
    expect(names(last)).toEqual(['Galaxy S24']);
    expect(last.body.meta.hasNext).toBe(false);
    expect((await list('?page=99')).body.data).toEqual([]);
  });

  test('customers never see inactive products (list or detail); admins do and can filter by status', async () => {
    expect((await list('', customer.auth)).body.meta.total).toBe(5);
    await api().get(`/api/v1/products/${ids.hidden}`).set(customer.auth).expect(404);
    await api().get(`/api/v1/products/${ids.hidden}`).set(admin.auth).expect(200);
    expect((await list('', admin.auth)).body.meta.total).toBe(6);
    expect(names(await list('?status=inactive', admin.auth))).toEqual(['Secret Phone']);
    expect((await list('?status=inactive', customer.auth)).body.meta.total).toBe(5); // param ignored for customers
  });

  test('search: name, sku, description; case-insensitive; regex chars are literal', async () => {
    expect(names(await list('?q=galaxy')).sort()).toEqual(['Galaxy A55', 'Galaxy S24']);
    expect(names(await list('?q=lap-zen'))).toEqual(['Zenbook']);
    expect(names(await list('?q=FLAGSHIP'))).toEqual(['Galaxy S24']);
    const weird = await list('?q=(.*)');
    expect(weird.status).toBe(200);
    expect(weird.body.data).toEqual([]);
    expect((await list('?q=node.js')).body.meta.total).toBe(1);
    expect((await list('?q=nodexjs')).body.meta.total).toBe(0);
  });

  test('category filter on a LEAF returns only its products', async () => {
    expect(names(await list(`?category=${cat.iphones.id}`))).toEqual(['iPhone 15']);
  });

  test('category filter on a PARENT includes all descendants at any depth', async () => {
    expect(names(await list(`?category=${cat.android.id}&sort=name_asc`))).toEqual(['Galaxy A55', 'Galaxy S24']);
    expect(names(await list(`?category=${cat.mobiles.id}&sort=name_asc`))).toEqual(['Galaxy A55', 'Galaxy S24', 'iPhone 15']);
    const all = await list(`?category=${cat.electronics.id}&sort=name_asc`);
    expect(names(all)).toEqual(['Galaxy A55', 'Galaxy S24', 'iPhone 15', 'Zenbook']);
    expect(all.body.meta.total).toBe(4); // inactive + Books excluded
    expect(names(await list(`?category=${cat.books.id}`))).toEqual(['Node.js in Action']);
  });

  test('category filter: unknown -> 404, malformed -> 400', async () => {
    await list('?category=665f1c2e8a1b2c3d4e5f6a7b').then((r) => expect(r.status).toBe(404));
    await list('?category=abc').then((r) => expect(r.status).toBe(400));
  });

  test('price filter uses the effective (sale) price', async () => {
    // effective: S24=700, A55=400, iPhone=900, Zenbook=950, Book=30
    expect(names(await list('?minPrice=500&maxPrice=900&sort=price_asc'))).toEqual(['Galaxy S24', 'iPhone 15']);
    expect(names(await list('?maxPrice=400&sort=price_asc'))).toEqual(['Node.js in Action', 'Galaxy A55']);
    expect(names(await list('?minPrice=950'))).toEqual(['Zenbook']);
    expect((await list('?minPrice=700&maxPrice=700')).body.meta.total).toBe(1); // inclusive bounds
    await list('?minPrice=900&maxPrice=100').then((r) => expect(r.status).toBe(400));
    await list('?minPrice=-1').then((r) => expect(r.status).toBe(400));
  });

  test('combined filters: parent category + price + search + inStock + sort + pagination', async () => {
    const res = await list(`?category=${cat.electronics.id}&maxPrice=1000&inStock=true&q=a&sort=price_desc&limit=2`);
    // in stock + effective<=1000 + "a" in name/sku/description (case-insensitive): Zenbook (sku LAP-ZEN, 950), Galaxy S24 (700)
    expect(res.status).toBe(200);
    expect(names(res)).toEqual(['Zenbook', 'Galaxy S24']);
    expect(res.body.meta.total).toBe(2);
  });

  test('inStock filter', async () => {
    expect(names(await list(`?category=${cat.samsung.id}&inStock=true`))).toEqual(['Galaxy S24']);
    expect(names(await list(`?category=${cat.samsung.id}&inStock=false`))).toEqual(['Galaxy A55']);
  });

  test('sorting: price asc/desc, name asc/desc, oldest; invalid sort 400', async () => {
    expect(names(await list('?sort=price_asc'))).toEqual(['Node.js in Action', 'Galaxy A55', 'Galaxy S24', 'iPhone 15', 'Zenbook']);
    expect(names(await list('?sort=price_desc'))[0]).toBe('Zenbook');
    expect(names(await list('?sort=name_asc'))).toEqual(['Galaxy A55', 'Galaxy S24', 'iPhone 15', 'Node.js in Action', 'Zenbook']);
    expect(names(await list('?sort=name_desc'))[0]).toBe('Zenbook');
    expect(names(await list('?sort=oldest'))[0]).toBe('Galaxy S24');
    await list('?sort=bogus').then((r) => expect(r.status).toBe(400));
    await list('?limit=0').then((r) => expect(r.status).toBe(400));
    await list('?page=abc').then((r) => expect(r.status).toBe(400));
  });

  test('pagination is stable (no duplicates / gaps) across pages with equal sort keys', async () => {
    await Promise.all([1, 2, 3, 4].map((i) => makeProduct(admin.auth, base({ name: `Same ${i}`, sku: `SAME-${i}`, price: 10, category: cat.books.id }))));
    const seen = [];
    for (let page = 1; page <= 4; page += 1) {
      const r = await list(`?category=${cat.books.id}&sort=price_asc&limit=2&page=${page}`);
      seen.push(...r.body.data.map((p) => p.id));
    }
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen).toHaveLength(5);
  });

  test('get by id returns populated category; bad id 400', async () => {
    const res = await api().get(`/api/v1/products/${ids.s24}`);
    expect(res.status).toBe(200);
    expect(res.body.data.category.name).toBe('Samsung');
    await api().get('/api/v1/products/zzz').expect(400);
  });

  test('invalid bearer token on a public route is rejected, not silently ignored', async () => {
    await api().get('/api/v1/products').set({ Authorization: 'Bearer junk' }).expect(401);
  });
});
