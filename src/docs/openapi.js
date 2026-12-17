'use strict';
/* OpenAPI 3.0 spec — served at /api-docs (UI) and /api-docs.json (raw). */

const ref = (n) => ({ $ref: `#/components/schemas/${n}` });
const idP = (desc = 'Resource id') => ({ name: 'id', in: 'path', required: true, description: desc, schema: { type: 'string', pattern: '^[a-f0-9]{24}$', example: '665f1c2e8a1b2c3d4e5f6a7b' } });
const qp = (name, type, description, extra = {}) => ({ name, in: 'query', description, schema: { type, ...extra } });
const PAGE = [qp('page', 'integer', 'Page number', { default: 1, minimum: 1 }), qp('limit', 'integer', 'Items per page (max 100)', { default: 20, minimum: 1, maximum: 100 })];

const json = (schema, example) => ({ content: { 'application/json': { schema, ...(example ? { example } : {}) } } });
const envelope = (data, list) => ({
  type: 'object',
  properties: {
    success: { type: 'boolean', example: true },
    message: { type: 'string' },
    ...(data ? { data } : {}),
    ...(list ? { meta: ref('Meta') } : {}),
  },
});
const ERR = {
  400: 'Validation failed / malformed request',
  401: 'Missing, invalid or expired token',
  403: 'Authenticated but not allowed (role / deactivated account)',
  404: 'Resource not found',
  409: 'Conflict (duplicate, invalid state, insufficient stock, ...)',
  429: 'Rate limit exceeded',
};

function op({ tag, summary, description, auth = 'none', params = [], query = [], body, example, status = 200, data, list = false, errors = [] }) {
  const o = { tags: [tag], summary };
  if (description) o.description = description;
  if (auth === 'none') o.security = [];
  const all = [...params, ...query];
  if (all.length) o.parameters = all;
  if (body) o.requestBody = { required: true, ...json(body, example) };
  const codes = new Set([...errors, 429]);
  if (auth !== 'none' && auth !== 'optional') { codes.add(401); }
  if (auth === 'admin' || auth === 'customer') codes.add(403);
  if (auth === 'optional') o.security = [{}, { bearerAuth: [] }];
  o.responses = { [status]: { description: 'Success', ...json(envelope(data, list)) } };
  [...codes].sort().forEach((c) => {
    o.responses[c] = { description: ERR[c], ...json(ref('Error')) };
  });
  return o;
}

const addressProps = {
  fullName: { type: 'string', example: 'Asha Menon' },
  phone: { type: 'string', example: '+91 98765 43210' },
  line1: { type: 'string', example: '12 MG Road' },
  line2: { type: 'string' },
  city: { type: 'string', example: 'Thiruvananthapuram' },
  state: { type: 'string', example: 'Kerala' },
  postalCode: { type: 'string', example: '695001' },
  country: { type: 'string', example: 'India' },
};

const productBody = {
  type: 'object',
  properties: {
    name: { type: 'string', example: 'Galaxy S24' },
    sku: { type: 'string', example: 'SAM-S24-128' },
    description: { type: 'string' },
    price: { type: 'number', example: 79999 },
    salePrice: { type: 'number', nullable: true, example: 74999, description: 'Must be <= price' },
    stock: { type: 'integer', example: 50 },
    category: { type: 'string', description: 'Category id' },
    status: { type: 'string', enum: ['active', 'inactive'] },
  },
};
const orderStatuses = ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled'];

const spec = {
  openapi: '3.0.3',
  info: {
    title: 'E-commerce REST API',
    version: '1.0.0',
    description:
      'Users, unlimited-depth categories, products and orders with atomic stock handling.\n\n' +
      '**Auth:** `POST /auth/login`, then click *Authorize* and paste the token.\n\n' +
      '**Envelope:** success `{ success, message?, data, meta? }` — error `{ success:false, message, errors?, requestId }`.',
  },
  servers: [{ url: '/api/v1', description: 'This server' }],
  security: [{ bearerAuth: [] }],
  tags: ['Auth', 'Users', 'Categories', 'Products', 'Orders'].map((name) => ({ name })),
  paths: {
    '/auth/register': {
      post: op({
        tag: 'Auth', summary: 'Register a customer account', status: 201,
        body: {
          type: 'object', required: ['name', 'email', 'password'],
          properties: { name: { type: 'string' }, email: { type: 'string', format: 'email' }, password: { type: 'string', minLength: 8, maxLength: 72, description: 'letters + numbers' }, phone: { type: 'string' } },
        },
        example: { name: 'Asha Menon', email: 'asha@example.com', password: 'Passw0rd!23' },
        data: { type: 'object', properties: { user: ref('User'), token: { type: 'string' } } }, errors: [400, 409],
      }),
    },
    '/auth/login': {
      post: op({
        tag: 'Auth', summary: 'Login (admin or customer)',
        body: { type: 'object', required: ['email', 'password'], properties: { email: { type: 'string', format: 'email' }, password: { type: 'string' } } },
        example: { email: 'admin@example.com', password: 'Admin@12345' },
        data: { type: 'object', properties: { user: ref('User'), token: { type: 'string' } } }, errors: [400, 401, 403],
      }),
    },
    '/users/me': {
      get: op({ tag: 'Users', summary: 'Get my profile', auth: 'user', data: ref('User') }),
      patch: op({
        tag: 'Users', summary: 'Update my profile', auth: 'user',
        body: { type: 'object', properties: { name: { type: 'string' }, phone: { type: 'string', nullable: true }, address: { type: 'object', properties: { line1: { type: 'string' }, line2: { type: 'string' }, city: { type: 'string' }, state: { type: 'string' }, postalCode: { type: 'string' }, country: { type: 'string' } } } } },
        example: { name: 'Asha M', phone: '+91 98765 43210', address: { city: 'Kochi' } }, data: ref('User'), errors: [400],
      }),
    },
    '/users/me/password': {
      patch: op({
        tag: 'Users', summary: 'Change my password', description: 'Invalidates every previously issued token and returns a fresh one.', auth: 'user',
        body: { type: 'object', required: ['currentPassword', 'newPassword'], properties: { currentPassword: { type: 'string' }, newPassword: { type: 'string', minLength: 8 } } },
        data: { type: 'object', properties: { token: { type: 'string' } } }, errors: [400],
      }),
    },
    '/users': {
      get: op({
        tag: 'Users', summary: 'List users (admin)', auth: 'admin', list: true, data: { type: 'array', items: ref('User') }, errors: [400],
        query: [...PAGE, qp('q', 'string', 'Search name/email'), qp('role', 'string', 'Filter by role', { enum: ['admin', 'customer'] }), qp('isActive', 'boolean', 'Filter by active flag')],
      }),
    },
    '/users/{id}': { get: op({ tag: 'Users', summary: 'Get a user (admin)', auth: 'admin', params: [idP('User id')], data: ref('User'), errors: [400, 404] }) },
    '/users/{id}/status': {
      patch: op({
        tag: 'Users', summary: 'Activate / deactivate a user (admin)', description: 'Deactivated users are rejected on their next request. Admins cannot change their own status.',
        auth: 'admin', params: [idP('User id')], body: { type: 'object', required: ['isActive'], properties: { isActive: { type: 'boolean' } } }, example: { isActive: false }, data: ref('User'), errors: [400, 404],
      }),
    },
    '/users/{id}/role': {
      patch: op({
        tag: 'Users', summary: 'Change a user role (admin)', auth: 'admin', params: [idP('User id')],
        body: { type: 'object', required: ['role'], properties: { role: { type: 'string', enum: ['admin', 'customer'] } } }, example: { role: 'admin' }, data: ref('User'), errors: [400, 404],
      }),
    },
    '/categories/tree': {
      get: op({
        tag: 'Categories', summary: 'Full category hierarchy (nested tree, any depth)', auth: 'optional',
        description: 'One query + in-memory assembly. Inactive categories (and their subtrees) are hidden unless the caller is an admin who passes `includeInactive=true`.',
        query: [qp('includeInactive', 'boolean', 'Admin only')], data: { type: 'array', items: ref('CategoryNode') },
      }),
    },
    '/categories': {
      get: op({
        tag: 'Categories', summary: 'List categories (flat, paginated)', auth: 'optional', list: true, data: { type: 'array', items: ref('Category') }, errors: [400],
        query: [...PAGE, qp('q', 'string', 'Search by name'), qp('parent', 'string', 'Parent id, or the literal `null` for root categories'), qp('isActive', 'boolean', 'Admin only')],
      }),
      post: op({
        tag: 'Categories', summary: 'Create a category (admin)', auth: 'admin', status: 201,
        body: { type: 'object', required: ['name'], properties: { name: { type: 'string' }, description: { type: 'string' }, parent: { type: 'string', nullable: true, description: 'Parent category id (omit/null for a root category)' }, isActive: { type: 'boolean' } } },
        example: { name: 'Electronics', description: 'Gadgets' }, data: ref('Category'), errors: [400, 409],
      }),
    },
    '/categories/{id}': {
      get: op({ tag: 'Categories', summary: 'Get a category with breadcrumb and direct children', auth: 'optional', params: [idP('Category id')], data: ref('Category'), errors: [400, 404] }),
      patch: op({
        tag: 'Categories', summary: 'Update / move a category (admin)',
        description: 'Send `parent` to move the category (and its entire subtree). Moving under itself or any descendant is rejected (400).',
        auth: 'admin', params: [idP('Category id')],
        body: { type: 'object', properties: { name: { type: 'string' }, description: { type: 'string' }, parent: { type: 'string', nullable: true }, isActive: { type: 'boolean' } } },
        example: { name: 'Consumer Electronics' }, data: ref('Category'), errors: [400, 404, 409],
      }),
      delete: op({ tag: 'Categories', summary: 'Delete a category (admin)', description: 'Rejected with 409 while the category has sub-categories or products.', auth: 'admin', params: [idP('Category id')], errors: [400, 404, 409] }),
    },
    '/products': {
      get: op({
        tag: 'Products', summary: 'List products (search, filter, sort, paginate)', auth: 'optional', list: true, data: { type: 'array', items: ref('Product') }, errors: [400, 404],
        description: 'Customers/anonymous see only `active` products. Filtering by a parent category also returns products of all its descendants. Price filter/sort use the effective price (sale price when set).',
        query: [
          ...PAGE,
          qp('q', 'string', 'Case-insensitive search in name, SKU, description'),
          qp('category', 'string', 'Category id (includes all sub-categories)'),
          qp('minPrice', 'number', 'Minimum effective price'),
          qp('maxPrice', 'number', 'Maximum effective price'),
          qp('inStock', 'boolean', 'true => stock > 0'),
          qp('status', 'string', 'Admin only', { enum: ['active', 'inactive'] }),
          qp('sort', 'string', 'Sort order', { enum: ['newest', 'oldest', 'price_asc', 'price_desc', 'name_asc', 'name_desc'], default: 'newest' }),
        ],
      }),
      post: op({
        tag: 'Products', summary: 'Create a product (admin)', auth: 'admin', status: 201, errors: [400, 409],
        body: { ...productBody, required: ['name', 'sku', 'price', 'category'] },
        example: { name: 'Galaxy S24', sku: 'SAM-S24-128', price: 79999, salePrice: 74999, stock: 50, category: '665f1c2e8a1b2c3d4e5f6a7b' }, data: ref('Product'),
      }),
    },
    '/products/{id}': {
      get: op({ tag: 'Products', summary: 'Get a product', auth: 'optional', params: [idP('Product id')], data: ref('Product'), errors: [400, 404] }),
      patch: op({ tag: 'Products', summary: 'Update a product (admin)', auth: 'admin', params: [idP('Product id')], body: productBody, example: { stock: 40, salePrice: null }, data: ref('Product'), errors: [400, 404, 409] }),
      delete: op({ tag: 'Products', summary: 'Delete a product (admin)', description: 'Existing orders keep their own snapshot of the product.', auth: 'admin', params: [idP('Product id')], errors: [400, 404] }),
    },
    '/orders': {
      post: op({
        tag: 'Orders', summary: 'Place an order (customer)', status: 201, auth: 'customer', errors: [400, 404, 409],
        description: 'Prices and totals are computed server-side; any client-sent price is ignored. Stock is reserved atomically; fails with 409 if any product is unavailable or short on stock (nothing is reserved in that case).',
        body: { type: 'object', required: ['items', 'shippingAddress'], properties: { items: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'object', required: ['product', 'quantity'], properties: { product: { type: 'string' }, quantity: { type: 'integer', minimum: 1 } } } }, shippingAddress: { type: 'object', required: Object.keys(addressProps).filter((k) => k !== 'line2'), properties: addressProps }, notes: { type: 'string' } } },
        example: { items: [{ product: '665f1c2e8a1b2c3d4e5f6a7b', quantity: 2 }], shippingAddress: { fullName: 'Asha Menon', phone: '+91 98765 43210', line1: '12 MG Road', city: 'Thiruvananthapuram', state: 'Kerala', postalCode: '695001', country: 'India' } },
        data: ref('Order'),
      }),
      get: op({
        tag: 'Orders', summary: 'List orders (customer: own, admin: all)', auth: 'user', list: true, data: { type: 'array', items: ref('Order') }, errors: [400],
        query: [...PAGE, qp('status', 'string', 'Filter by status', { enum: orderStatuses }), qp('orderNumber', 'string', 'Exact order number'), qp('user', 'string', 'Admin only: filter by user id'), qp('from', 'string', 'createdAt >= (ISO date)', { format: 'date-time' }), qp('to', 'string', 'createdAt <= (ISO date)', { format: 'date-time' })],
      }),
    },
    '/orders/{id}': { get: op({ tag: 'Orders', summary: 'Get an order (customer: own only)', auth: 'user', params: [idP('Order id')], data: ref('Order'), errors: [400, 404] }) },
    '/orders/{id}/cancel': {
      post: op({ tag: 'Orders', summary: 'Cancel my order (customer, only while pending)', description: 'Restores stock.', auth: 'customer', params: [idP('Order id')], body: { type: 'object', properties: { note: { type: 'string' } } }, example: {}, data: ref('Order'), errors: [400, 404, 409] }),
    },
    '/orders/{id}/status': {
      patch: op({
        tag: 'Orders', summary: 'Update order status (admin)', auth: 'admin', params: [idP('Order id')], errors: [400, 404, 409],
        description: 'Allowed: pending→confirmed|cancelled, confirmed→processing|cancelled, processing→shipped|cancelled, shipped→delivered. Cancelling restores stock exactly once.',
        body: { type: 'object', required: ['status'], properties: { status: { type: 'string', enum: orderStatuses }, note: { type: 'string' } } }, example: { status: 'confirmed' }, data: ref('Order'),
      }),
    },
  },
  components: {
    securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
    schemas: {
      Meta: { type: 'object', properties: { total: { type: 'integer' }, page: { type: 'integer' }, limit: { type: 'integer' }, totalPages: { type: 'integer' }, hasNext: { type: 'boolean' }, hasPrev: { type: 'boolean' } } },
      Error: { type: 'object', properties: { success: { type: 'boolean', example: false }, message: { type: 'string' }, errors: { type: 'array', items: { type: 'object' } }, requestId: { type: 'string' } } },
      User: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' }, email: { type: 'string' }, role: { type: 'string', enum: ['admin', 'customer'] }, isActive: { type: 'boolean' }, phone: { type: 'string' }, address: { type: 'object' }, createdAt: { type: 'string', format: 'date-time' }, updatedAt: { type: 'string', format: 'date-time' } } },
      Category: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' }, slug: { type: 'string' }, description: { type: 'string' }, parent: { type: 'string', nullable: true }, ancestors: { type: 'array', items: { type: 'string' } }, level: { type: 'integer' }, isActive: { type: 'boolean' }, children: { type: 'array', items: { type: 'object' } } } },
      CategoryNode: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' }, slug: { type: 'string' }, level: { type: 'integer' }, isActive: { type: 'boolean' }, parent: { type: 'string', nullable: true }, children: { type: 'array', items: { type: 'object' } } } },
      Product: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' }, sku: { type: 'string' }, description: { type: 'string' }, price: { type: 'number' }, salePrice: { type: 'number', nullable: true }, effectivePrice: { type: 'number' }, stock: { type: 'integer' }, category: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' }, slug: { type: 'string' } } }, status: { type: 'string', enum: ['active', 'inactive'] } } },
      Order: { type: 'object', properties: { id: { type: 'string' }, orderNumber: { type: 'string', example: 'ORD-20261216-7K2M9QXA' }, user: { type: 'string' }, items: { type: 'array', items: { type: 'object', properties: { product: { type: 'string' }, name: { type: 'string' }, sku: { type: 'string' }, unitPrice: { type: 'number' }, quantity: { type: 'integer' }, lineTotal: { type: 'number' } } } }, totalItems: { type: 'integer' }, totalAmount: { type: 'number' }, shippingAddress: { type: 'object', properties: addressProps }, status: { type: 'string', enum: orderStatuses }, statusHistory: { type: 'array', items: { type: 'object' } } } },
    },
  },
};

module.exports = spec;
