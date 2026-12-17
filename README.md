# E-commerce REST API

Node.js 20+ · Express 4 · MongoDB / Mongoose 9 · JWT — users, unlimited-depth categories, products with search/filter/sort/pagination, and orders with atomic stock handling.

**Verified:** 82 Jest integration tests (on a replica set *and* on a standalone `mongod`) + a 65-request / 89-assertion Postman collection run end-to-end with Newman.

## Quick start

```bash
cp .env.example .env            # then set JWT_SECRET (min 32 chars) and MONGO_URI
npm install
npm run seed                    # creates the admin from ADMIN_EMAIL / ADMIN_PASSWORD
npm run seed:demo               # (optional) + demo customer, the sample category tree and products
npm run dev                     # or: npm start      -> http://localhost:3000
```

| | |
|---|---|
| Swagger UI | `http://localhost:3000/api-docs` (raw: `/api-docs.json`) |
| Postman | import `postman_collection.json` (run folders in order; admin credentials are collection variables) |
| Health | `GET /health` |
| Base path | `/api/v1` |

Demo logins after `seed:demo`: `admin@example.com / Admin@12345` (from `.env`) and `customer@example.com / Customer@123`.

### Docker
```bash
export JWT_SECRET=$(node -e "console.log(require('crypto').randomBytes(48).toString('hex'))")
docker compose up --build -d
docker compose exec api npm run seed:demo
```
Compose starts MongoDB as a single-node replica set (so transactions are on) plus the API.

### Tests
Tests use a **real MongoDB** and wipe the database they connect to (the name must end in `_test`; the suite refuses to run otherwise).
```bash
# default: mongodb://127.0.0.1:27017/ecommerce_test   override with TEST_MONGO_URI
npm test
npm run docs:validate           # validates the OpenAPI document
npm run docs:postman            # regenerates postman_collection.json
```
Newman: `npx newman run postman_collection.json --env-var baseUrl=http://localhost:3000` (server running, admin seeded).

## Environment variables (`.env.example`)
| Variable | Default | Notes |
|---|---|---|
| `MONGO_URI` | – (required) | standalone, replica set or Atlas |
| `JWT_SECRET` | – (required) | ≥ 32 chars; placeholder value is rejected in production |
| `JWT_EXPIRES_IN` | `1d` | always include a unit (`15m`, `12h`, `7d`) |
| `BCRYPT_ROUNDS` | `12` | |
| `PORT`, `CORS_ORIGIN`, `TRUST_PROXY` | `3000`, `*`, `false` | set `TRUST_PROXY=1` behind nginx/LB |
| `RATE_LIMIT_*`, `AUTH_RATE_LIMIT_MAX` | 300 / 15 min, 20 / 15 min for login+register | |
| `LOG_LEVEL` | `info` | pino, structured JSON, `Authorization` redacted |
| `ADMIN_NAME/EMAIL/PASSWORD` | – | used by the seed script only |

Config is validated at boot (Joi); the app refuses to start with a bad configuration.

## Project structure
```
src/
  config/        env (validated), db (connection + optional-transaction helper)
  models/        User, Category, Product, Order (+ constants: roles, statuses, transitions)
  validators/    Joi schemas per module (params / query / body)
  middlewares/   auth (authenticate, optionalAuth, authorize), validate, error, rateLimit
  services/      ALL business logic (controllers stay thin)
  controllers/   HTTP <-> service glue
  routes/        route + middleware wiring
  utils/         ApiError, asyncHandler, response, pagination, token, logger, helpers
  docs/          openapi.js (Swagger)
  seed/          idempotent seed
tests/           Jest + Supertest integration tests
scripts/         generate-postman.js, validate-openapi.js
```

## API overview
Responses: success `{ success, message?, data, meta? }` · error `{ success:false, message, errors?, requestId }`.
Roles: **A**dmin, **C**ustomer, **P**ublic (valid token optional — admins additionally see inactive data).

| Module | Endpoint | Access |
|---|---|---|
| Auth | `POST /auth/register`, `POST /auth/login` | P |
| Users | `GET/PATCH /users/me`, `PATCH /users/me/password` | any user |
| | `GET /users` (page, q, role, isActive), `GET /users/:id`, `PATCH /users/:id/status`, `PATCH /users/:id/role` | A |
| Categories | `GET /categories/tree`, `GET /categories`, `GET /categories/:id` | P |
| | `POST /categories`, `PATCH /categories/:id` (rename / move), `DELETE /categories/:id` | A |
| Products | `GET /products` (q, category, minPrice, maxPrice, inStock, sort, page, limit), `GET /products/:id` | P |
| | `POST`, `PATCH /:id`, `DELETE /:id` | A |
| Orders | `POST /orders` | C |
| | `GET /orders`, `GET /orders/:id` (customer: own only, admin: all + filters) | C / A |
| | `POST /orders/:id/cancel` (own, pending only) | C |
| | `PATCH /orders/:id/status` | A |

Order workflow: `pending → confirmed → processing → shipped → delivered`; `cancelled` is allowed from pending/confirmed/processing (restores stock) — `shipped`, `delivered`, `cancelled` are final for cancellation. Invalid moves return `409` with the allowed next states.

## Design decisions

**Multi-level categories (any depth).** Adjacency list + materialised path: every category stores `parent`, an ordered `ancestors` array and `level`.
- Full tree: one query, assembled in memory in O(n) (no recursion, no N+1).
- "All descendants of X" is one indexed query (`ancestors` multikey index) → product filtering by a parent category includes every sub-category at any depth.
- Circular relations are impossible: a category can't be its own parent, and a move is rejected if the new parent has the category in its `ancestors`. O(1) check.
- Moving a category re-roots its whole subtree with a single server-side pipeline update (inside a transaction when available).
- Unique sibling names via `(parent, slug)` unique index (case-insensitive). Deleting a category with children or products returns `409`.

**Atomic stock handling (no overselling).** Each order line does a conditional atomic update `{_id, status:'active', stock:{$gte:qty}} → $inc:{stock:-qty}`; the price/name/SKU snapshot is read from that same atomic operation, so totals always use the price that was actually reserved. Prices from the client are ignored; money is computed in integer cents. Products are processed in sorted id order (no cross-order lock cycles).
- **Replica set / Atlas:** the whole order runs in one MongoDB transaction (all-or-nothing). Auto-detected at startup.
- **Standalone `mongod`:** same code, no session; if a later line fails, already-reserved stock is compensated. Never oversells either way (proved by the parallel-order tests).
- Cancelling is a conditional state change, so stock is restored exactly once even under concurrent cancels.
- Orders store a snapshot (name, SKU, unit price), so later product edits/deletes never change history.

**Security.** bcrypt hashing (`bcryptjs`), JWT (HS256, algorithm pinned), user re-loaded on each request (deactivation/role changes apply instantly), password change bumps `tokenVersion` (invalidates all old tokens), uniform login errors + dummy hash to flatten timing, public sign-up can only create customers, Joi `stripUnknown` (mass-assignment protection) and strict typing (blocks NoSQL operator injection), helmet, CORS, body-size limit, rate limiting (stricter on auth), regex-escaped search, foreign order ids return `404` (no existence leak).

**Indexes.** `users.email` (unique) · `categories (parent, slug)` unique + `ancestors` · `products.sku` unique, `(category, status, effectivePrice)`, `(status, createdAt)`, `(status, effectivePrice)`, `name` · `orders (user, createdAt)`, `(status, createdAt)`, `orderNumber` (unique). `effectivePrice` (sale price if set, else price) is stored so price filtering/sorting is index-backed.

## Assumptions / trade-offs
- Product search is a case-insensitive substring match on name, SKU and description (best UX for partial words, not index-backed). For very large catalogues swap in a text/Atlas Search index.
- Access tokens only (no refresh tokens) to keep the scope focused; expiry is configurable.
- Admin accounts come from the seed script; an admin can promote others via `PATCH /users/:id/role`. Admins can't deactivate or demote themselves.
- Prices are single-currency numbers (2 decimals); no tax/shipping/payment modelling.
- The Docker files follow the standard patterns but were authored without a Docker daemon available; run `docker compose up --build` once to confirm in your environment.
