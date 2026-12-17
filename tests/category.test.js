'use strict';
const { api, setupDb, clearDb, teardownDb, createUser, makeCategory, makeProduct } = require('./helpers');

let admin;
let customer;
beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(async () => {
  await clearDb();
  admin = await createUser('admin');
  customer = await createUser('customer');
});

// Electronics > Mobiles > Android Phones > (Samsung, OnePlus) ; Mobiles > iPhones ; Electronics > Computers > (Laptops, Desktops)
async function buildSpecTree() {
  const c = {};
  c.electronics = await makeCategory(admin.auth, 'Electronics');
  c.mobiles = await makeCategory(admin.auth, 'Mobiles', c.electronics.id);
  c.android = await makeCategory(admin.auth, 'Android Phones', c.mobiles.id);
  c.samsung = await makeCategory(admin.auth, 'Samsung', c.android.id);
  c.oneplus = await makeCategory(admin.auth, 'OnePlus', c.android.id);
  c.iphones = await makeCategory(admin.auth, 'iPhones', c.mobiles.id);
  c.computers = await makeCategory(admin.auth, 'Computers', c.electronics.id);
  c.laptops = await makeCategory(admin.auth, 'Laptops', c.computers.id);
  c.desktops = await makeCategory(admin.auth, 'Desktops', c.computers.id);
  return c;
}
const get = async (id) => (await api().get(`/api/v1/categories/${id}`).set(admin.auth)).body.data;

describe('create + hierarchy', () => {
  test('maintains parent, ancestors (root->parent order), level', async () => {
    const c = await buildSpecTree();
    expect(c.electronics).toMatchObject({ parent: null, ancestors: [], level: 0, slug: 'electronics' });
    expect(c.samsung.level).toBe(3);
    expect(c.samsung.ancestors).toEqual([c.electronics.id, c.mobiles.id, c.android.id]);
    expect(c.samsung.parent).toBe(c.android.id);
  });

  test('only admins can write; anonymous 401', async () => {
    await api().post('/api/v1/categories').send({ name: 'X1' }).expect(401);
    await api().post('/api/v1/categories').set(customer.auth).send({ name: 'X1' }).expect(403);
    await api().patch('/api/v1/categories/665f1c2e8a1b2c3d4e5f6a7b').set(customer.auth).send({ name: 'X1' }).expect(403);
    await api().delete('/api/v1/categories/665f1c2e8a1b2c3d4e5f6a7b').set(customer.auth).expect(403);
  });

  test('validation: short name, symbols-only name, bad/unknown parent', async () => {
    await api().post('/api/v1/categories').set(admin.auth).send({ name: 'a' }).expect(400);
    await api().post('/api/v1/categories').set(admin.auth).send({ name: '!!!' }).expect(400);
    await api().post('/api/v1/categories').set(admin.auth).send({ name: 'Valid', parent: 'nope' }).expect(400);
    await api().post('/api/v1/categories').set(admin.auth).send({ name: 'Valid', parent: '665f1c2e8a1b2c3d4e5f6a7b' }).expect(400);
  });

  test('sibling names unique (case-insensitive) but reusable under another parent', async () => {
    const a = await makeCategory(admin.auth, 'Accessories');
    const b = await makeCategory(admin.auth, 'Gadgets');
    await api().post('/api/v1/categories').set(admin.auth).send({ name: 'accessories' }).expect(409);
    await api().post('/api/v1/categories').set(admin.auth).send({ name: 'Cables', parent: a.id }).expect(201);
    await api().post('/api/v1/categories').set(admin.auth).send({ name: 'Cables', parent: b.id }).expect(201);
    await api().post('/api/v1/categories').set(admin.auth).send({ name: 'CABLES', parent: a.id }).expect(409);
  });

  test('unlimited depth (30 levels) creates and renders as a tree', async () => {
    let parent;
    for (let i = 0; i < 30; i += 1) parent = await makeCategory(admin.auth, `Level ${i}`, parent && parent.id);
    expect(parent.level).toBe(29);
    expect(parent.ancestors).toHaveLength(29);
    const tree = (await api().get('/api/v1/categories/tree')).body.data;
    let node = tree[0];
    let depth = 1;
    while (node.children.length) { node = node.children[0]; depth += 1; }
    expect(depth).toBe(30);
  });
});

describe('tree + listing', () => {
  test('tree endpoint returns the complete nested hierarchy (public)', async () => {
    const c = await buildSpecTree();
    const res = await api().get('/api/v1/categories/tree');
    expect(res.status).toBe(200);
    const [root] = res.body.data;
    expect(res.body.data).toHaveLength(1);
    expect(root.name).toBe('Electronics');
    expect(root.children.map((n) => n.name)).toEqual(['Computers', 'Mobiles']);
    const mobiles = root.children.find((n) => n.name === 'Mobiles');
    expect(mobiles.children.map((n) => n.name)).toEqual(['Android Phones', 'iPhones']);
    const android = mobiles.children.find((n) => n.name === 'Android Phones');
    expect(android.children.map((n) => n.name)).toEqual(['OnePlus', 'Samsung']);
    expect(android.children[0].children).toEqual([]);
    expect(android.id).toBe(c.android.id);
  });

  test('inactive categories hide (with their subtree) from the public tree, admins can include them', async () => {
    const c = await buildSpecTree();
    await api().patch(`/api/v1/categories/${c.mobiles.id}`).set(admin.auth).send({ isActive: false }).expect(200);
    const pub = (await api().get('/api/v1/categories/tree')).body.data[0];
    expect(pub.children.map((n) => n.name)).toEqual(['Computers']);
    const cust = (await api().get('/api/v1/categories/tree?includeInactive=true').set(customer.auth)).body.data[0];
    expect(cust.children).toHaveLength(1); // flag ignored for non-admins
    const adm = (await api().get('/api/v1/categories/tree?includeInactive=true').set(admin.auth)).body.data[0];
    expect(adm.children).toHaveLength(2);
    await api().get(`/api/v1/categories/${c.mobiles.id}`).expect(404);
    await api().get(`/api/v1/categories/${c.mobiles.id}`).set(admin.auth).expect(200);
  });

  test('flat list: pagination, root filter, parent filter, search', async () => {
    const c = await buildSpecTree();
    const roots = await api().get('/api/v1/categories?parent=null');
    expect(roots.body.data.map((x) => x.name)).toEqual(['Electronics']);
    const kids = await api().get(`/api/v1/categories?parent=${c.mobiles.id}`);
    expect(kids.body.meta.total).toBe(2);
    const page = await api().get('/api/v1/categories?limit=4&page=3');
    expect(page.body.data).toHaveLength(1);
    expect(page.body.meta).toMatchObject({ total: 9, totalPages: 3, hasPrev: true, hasNext: false });
    const q = await api().get('/api/v1/categories?q=phone');
    expect(q.body.data.map((x) => x.name).sort()).toEqual(['Android Phones', 'iPhones']);
    await api().get('/api/v1/categories?parent=garbage').expect(400);
  });

  test('get by id includes breadcrumb (ordered) and direct children', async () => {
    const c = await buildSpecTree();
    const res = await api().get(`/api/v1/categories/${c.android.id}`);
    expect(res.status).toBe(200);
    expect(res.body.data.ancestors.map((a) => a.name)).toEqual(['Electronics', 'Mobiles']);
    expect(res.body.data.children.map((a) => a.name)).toEqual(['OnePlus', 'Samsung']);
    await api().get('/api/v1/categories/665f1c2e8a1b2c3d4e5f6a7b').expect(404);
    await api().get('/api/v1/categories/xyz').expect(400);
  });
});

describe('update / move / circular protection', () => {
  test('rename updates slug; conflicting rename 409', async () => {
    const c = await buildSpecTree();
    const r = await api().patch(`/api/v1/categories/${c.iphones.id}`).set(admin.auth).send({ name: 'Apple Phones' });
    expect(r.status).toBe(200);
    expect(r.body.data.slug).toBe('apple-phones');
    await api().patch(`/api/v1/categories/${c.iphones.id}`).set(admin.auth).send({ name: 'android phones' }).expect(409);
    await api().patch(`/api/v1/categories/${c.iphones.id}`).set(admin.auth).send({}).expect(400);
    await api().patch('/api/v1/categories/665f1c2e8a1b2c3d4e5f6a7b').set(admin.auth).send({ name: 'Ghost' }).expect(404);
  });

  test('cannot be its own parent', async () => {
    const c = await buildSpecTree();
    const r = await api().patch(`/api/v1/categories/${c.mobiles.id}`).set(admin.auth).send({ parent: c.mobiles.id });
    expect(r.status).toBe(400);
    expect(r.body.message).toMatch(/own parent/i);
  });

  test('cannot move under any descendant (child, grandchild, deep) — tree unchanged afterwards', async () => {
    const c = await buildSpecTree();
    for (const d of [c.android, c.samsung, c.iphones]) {
      const r = await api().patch(`/api/v1/categories/${c.electronics.id}`).set(admin.auth).send({ parent: d.id });
      expect(r.status).toBe(400);
      expect(r.body.message).toMatch(/descendant/i);
    }
    const r2 = await api().patch(`/api/v1/categories/${c.mobiles.id}`).set(admin.auth).send({ parent: c.samsung.id });
    expect(r2.status).toBe(400);
    expect((await get(c.electronics.id)).parent).toBeNull();
    expect((await get(c.samsung.id)).level).toBe(3);
  });

  test('moving a node re-roots its whole subtree (ancestors + level of every descendant)', async () => {
    const c = await buildSpecTree();
    // Mobiles (+ Android + Samsung/OnePlus + iPhones) -> under Laptops
    const r = await api().patch(`/api/v1/categories/${c.mobiles.id}`).set(admin.auth).send({ parent: c.laptops.id });
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ level: 3, parent: c.laptops.id });

    const samsung = await get(c.samsung.id);
    expect(samsung.level).toBe(5);
    expect(samsung.ancestors.map((a) => a.id)).toEqual([c.electronics.id, c.computers.id, c.laptops.id, c.mobiles.id, c.android.id]);
    expect((await get(c.iphones.id)).level).toBe(4);
    // untouched branch
    expect((await get(c.desktops.id)).level).toBe(2);
    // tree reflects the move
    const tree = (await api().get('/api/v1/categories/tree')).body.data[0];
    const computers = tree.children.find((n) => n.name === 'Computers');
    expect(tree.children.map((n) => n.name)).toEqual(['Computers']);
    expect(computers.children.find((n) => n.name === 'Laptops').children[0].name).toBe('Mobiles');
  });

  test('move to root with parent:null, then back under another parent', async () => {
    const c = await buildSpecTree();
    const r = await api().patch(`/api/v1/categories/${c.android.id}`).set(admin.auth).send({ parent: null });
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ level: 0, parent: null, ancestors: [] });
    const samsung = await get(c.samsung.id);
    expect(samsung.level).toBe(1);
    expect(samsung.ancestors.map((a) => a.id)).toEqual([c.android.id]);

    await api().patch(`/api/v1/categories/${c.android.id}`).set(admin.auth).send({ parent: c.desktops.id }).expect(200);
    expect((await get(c.oneplus.id)).level).toBe(4);
  });

  test('move into a parent that already has a same-named child -> 409 and nothing changes', async () => {
    const a = await makeCategory(admin.auth, 'Alpha');
    const b = await makeCategory(admin.auth, 'Beta');
    const dup1 = await makeCategory(admin.auth, 'Shared', a.id);
    await makeCategory(admin.auth, 'Shared', b.id);
    await makeCategory(admin.auth, 'Inner', dup1.id);
    await api().patch(`/api/v1/categories/${dup1.id}`).set(admin.auth).send({ parent: b.id }).expect(409);
    const after = await get(dup1.id);
    expect(after.parent).toBe(a.id);
    const inner = (await api().get(`/api/v1/categories?q=Inner`)).body.data[0];
    expect(inner.level).toBe(2);
  });
});

describe('delete', () => {
  test('blocked while it has children or products; leaf deletes; then 404', async () => {
    const c = await buildSpecTree();
    const withKids = await api().delete(`/api/v1/categories/${c.mobiles.id}`).set(admin.auth);
    expect(withKids.status).toBe(409);
    expect(withKids.body.message).toMatch(/sub-categories/i);

    await makeProduct(admin.auth, { name: 'Pixel 9', sku: 'PX9', price: 100, stock: 1, category: c.iphones.id });
    const withProducts = await api().delete(`/api/v1/categories/${c.iphones.id}`).set(admin.auth);
    expect(withProducts.status).toBe(409);
    expect(withProducts.body.message).toMatch(/products/i);

    await api().delete(`/api/v1/categories/${c.oneplus.id}`).set(admin.auth).expect(200);
    await api().delete(`/api/v1/categories/${c.oneplus.id}`).set(admin.auth).expect(404);
    await api().get(`/api/v1/categories/${c.oneplus.id}`).expect(404);
  });
});
