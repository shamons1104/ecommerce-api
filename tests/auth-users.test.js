'use strict';
const { api, setupDb, clearDb, teardownDb, createUser, bearer } = require('./helpers');

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(clearDb);

const valid = { name: 'Asha Menon', email: 'Asha@Example.com', password: 'Passw0rd!23' };

describe('auth', () => {
  test('register creates a customer, returns token, hides password, ignores role/isActive in body', async () => {
    const res = await api().post('/api/v1/auth/register').send({ ...valid, role: 'admin', isActive: false });
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.token).toEqual(expect.any(String));
    expect(res.body.data.user).toMatchObject({ email: 'asha@example.com', role: 'customer', isActive: true });
    expect(res.body.data.user.password).toBeUndefined();
    expect(res.body.data.user._id).toBeUndefined();
    expect(res.body.data.user.id).toEqual(expect.any(String));
  });

  test('duplicate email (any case) -> 409', async () => {
    await api().post('/api/v1/auth/register').send(valid).expect(201);
    const res = await api().post('/api/v1/auth/register').send({ ...valid, email: 'ASHA@example.com' });
    expect(res.status).toBe(409);
  });

  test.each([
    [{ ...valid, password: 'short1' }, 'password'],
    [{ ...valid, password: 'onlyletters' }, 'password'],
    [{ ...valid, email: 'not-an-email' }, 'email'],
    [{ email: valid.email, password: valid.password }, 'name'],
  ])('invalid payload -> 400 with field errors (%#)', async (body, field) => {
    const res = await api().post('/api/v1/auth/register').send(body);
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.errors.map((e) => e.field)).toContain(field);
  });

  test('login ok / wrong password / unknown email (same message) / deactivated', async () => {
    await api().post('/api/v1/auth/register').send(valid).expect(201);
    const ok = await api().post('/api/v1/auth/login').send({ email: 'asha@example.com', password: valid.password });
    expect(ok.status).toBe(200);
    expect(ok.body.data.token).toBeTruthy();

    const bad = await api().post('/api/v1/auth/login').send({ email: 'asha@example.com', password: 'Wrong123456' });
    const unknown = await api().post('/api/v1/auth/login').send({ email: 'nobody@example.com', password: 'Wrong123456' });
    expect(bad.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(bad.body.message).toBe(unknown.body.message);

    const admin = await createUser('admin');
    await api().patch(`/api/v1/users/${ok.body.data.user.id}/status`).set(admin.auth).send({ isActive: false }).expect(200);
    const blocked = await api().post('/api/v1/auth/login').send({ email: 'asha@example.com', password: valid.password });
    expect(blocked.status).toBe(403);
  });

  test('protected routes: missing / garbage / tampered / non-bearer token -> 401', async () => {
    await api().get('/api/v1/users/me').expect(401);
    await api().get('/api/v1/users/me').set(bearer('garbage')).expect(401);
    const { token } = await createUser();
    await api().get('/api/v1/users/me').set(bearer(`${token}x`)).expect(401);
    await api().get('/api/v1/users/me').set({ Authorization: `Basic ${token}` }).expect(401);
    await api().get('/api/v1/users/me').set(bearer(token)).expect(200);
  });

  test('token of a deleted user is rejected', async () => {
    const { user, auth } = await createUser();
    await user.deleteOne();
    await api().get('/api/v1/users/me').set(auth).expect(401);
  });
});

describe('profile', () => {
  test('get + partial update (address merges)', async () => {
    const { auth } = await createUser();
    const me = await api().get('/api/v1/users/me').set(auth);
    expect(me.status).toBe(200);
    expect(me.body.data.password).toBeUndefined();

    await api().patch('/api/v1/users/me').set(auth).send({ name: 'New Name', address: { city: 'Kochi', country: 'India' } }).expect(200);
    const res = await api().patch('/api/v1/users/me').set(auth).send({ address: { postalCode: '682001' } });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ name: 'New Name', address: { city: 'Kochi', country: 'India', postalCode: '682001' } });
  });

  test('cannot escalate privileges through profile update (role/email ignored) and empty body is 400', async () => {
    const { auth } = await createUser();
    const res = await api().patch('/api/v1/users/me').set(auth).send({ name: 'Okay Name', role: 'admin', email: 'x@y.com' });
    expect(res.status).toBe(200);
    expect(res.body.data.role).toBe('customer');
    expect(res.body.data.email).not.toBe('x@y.com');
    await api().patch('/api/v1/users/me').set(auth).send({ role: 'admin' }).expect(400);
  });

  test('change password: wrong current 400, success returns working token and kills the old one', async () => {
    const { auth, user } = await createUser();
    await api().patch('/api/v1/users/me/password').set(auth).send({ currentPassword: 'Nope12345', newPassword: 'NewPassw0rd1' }).expect(400);
    await api().patch('/api/v1/users/me/password').set(auth).send({ currentPassword: 'Passw0rd!23', newPassword: 'Passw0rd!23' }).expect(400);

    const res = await api().patch('/api/v1/users/me/password').set(auth).send({ currentPassword: 'Passw0rd!23', newPassword: 'NewPassw0rd1' });
    expect(res.status).toBe(200);
    await api().get('/api/v1/users/me').set(auth).expect(401); // old token dead immediately
    await api().get('/api/v1/users/me').set(bearer(res.body.data.token)).expect(200);
    await api().post('/api/v1/auth/login').send({ email: user.email, password: 'NewPassw0rd1' }).expect(200);
  });
});

describe('admin user management', () => {
  test('customer cannot access admin endpoints; anonymous gets 401', async () => {
    const { auth } = await createUser();
    await api().get('/api/v1/users').set(auth).expect(403);
    await api().get('/api/v1/users').expect(401);
  });

  test('list with pagination, filters and search', async () => {
    const admin = await createUser('admin');
    await Promise.all([1, 2, 3].map(() => createUser('customer')));
    await createUser('customer', { isActive: false, name: 'Zed Inactive' });

    const all = await api().get('/api/v1/users?limit=2&page=1').set(admin.auth);
    expect(all.status).toBe(200);
    expect(all.body.data).toHaveLength(2);
    expect(all.body.meta).toMatchObject({ total: 5, page: 1, limit: 2, totalPages: 3, hasNext: true, hasPrev: false });
    expect(all.body.data[0].password).toBeUndefined();

    const inactive = await api().get('/api/v1/users?isActive=false').set(admin.auth);
    expect(inactive.body.data.map((u) => u.name)).toEqual(['Zed Inactive']);
    const admins = await api().get('/api/v1/users?role=admin').set(admin.auth);
    expect(admins.body.meta.total).toBe(1);
    const search = await api().get('/api/v1/users?q=zed').set(admin.auth);
    expect(search.body.meta.total).toBe(1);
    await api().get('/api/v1/users?limit=1000').set(admin.auth).expect(400);
  });

  test('deactivate blocks the user immediately, activate restores access', async () => {
    const admin = await createUser('admin');
    const cust = await createUser('customer');
    await api().get('/api/v1/users/me').set(cust.auth).expect(200);

    const off = await api().patch(`/api/v1/users/${cust.user.id}/status`).set(admin.auth).send({ isActive: false });
    expect(off.status).toBe(200);
    expect(off.body.data.isActive).toBe(false);
    await api().get('/api/v1/users/me').set(cust.auth).expect(403);

    await api().patch(`/api/v1/users/${cust.user.id}/status`).set(admin.auth).send({ isActive: true }).expect(200);
    await api().get('/api/v1/users/me').set(cust.auth).expect(200);
  });

  test('admin cannot deactivate or demote self; bad ids / unknown ids handled', async () => {
    const admin = await createUser('admin');
    await api().patch(`/api/v1/users/${admin.user.id}/status`).set(admin.auth).send({ isActive: false }).expect(400);
    await api().patch(`/api/v1/users/${admin.user.id}/role`).set(admin.auth).send({ role: 'customer' }).expect(400);
    await api().get('/api/v1/users/not-an-id').set(admin.auth).expect(400);
    await api().get('/api/v1/users/665f1c2e8a1b2c3d4e5f6a7b').set(admin.auth).expect(404);
    await api().patch('/api/v1/users/665f1c2e8a1b2c3d4e5f6a7b/status').set(admin.auth).send({ isActive: 'maybe' }).expect(400);
  });

  test('promote a customer to admin', async () => {
    const admin = await createUser('admin');
    const cust = await createUser('customer');
    await api().patch(`/api/v1/users/${cust.user.id}/role`).set(admin.auth).send({ role: 'admin' }).expect(200);
    await api().get('/api/v1/users').set(cust.auth).expect(200);
  });
});

describe('platform behaviour', () => {
  test('health, unknown route 404 json, malformed json 400, request id header', async () => {
    const h = await api().get('/health');
    expect(h.status).toBe(200);
    const nf = await api().get('/api/v1/nope');
    expect(nf.status).toBe(404);
    expect(nf.body).toMatchObject({ success: false });
    const bad = await api().post('/api/v1/auth/login').set('Content-Type', 'application/json').send('{"email":');
    expect(bad.status).toBe(400);
    expect(bad.body.message).toMatch(/malformed/i);
    expect(h.headers['x-request-id']).toBeTruthy();
  });

  test('NoSQL operator injection in login body is rejected, not executed', async () => {
    await createUser('customer', { email: 'victim@example.com' });
    const res = await api().post('/api/v1/auth/login').send({ email: { $ne: null }, password: { $ne: null } });
    expect(res.status).toBe(400);
  });

  test('swagger docs are served', async () => {
    const json = await api().get('/api-docs.json');
    expect(json.status).toBe(200);
    expect(json.body.openapi).toBe('3.0.3');
    const ui = await api().get('/api-docs/');
    expect(ui.status).toBe(200);
  });
});
