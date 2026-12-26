# Tomato Live - Order Dispatch and Live Tracking Backend

Backend for food delivery dispatch with live tracking. Handles 50K orders/day with nearest-rider assignment, real-time tracking, and payment webhooks.

## Architecture

```
server.js              - Entry point (Express)
src/config/            - Database (SQLite), Geo store (in-memory Redis-compatible)
src/models/            - Order, Rider, User, Payment data models
src/middleware/        - Auth (JWT), Validation (Zod), Error handler
src/routes/            - API route handlers
src/services/          - Dispatch, Location, Payment, AI Support business logic
src/workers/           - Async dispatch worker (interval-based queue processor)
```

## Quick Start

```bash
# Install dependencies
npm install

# Copy environment config
cp .env.example .env

# Start the server
npm start

# Server runs on http://localhost:3000
# API docs at http://localhost:3000/docs
```

## Required Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | 3000 | Server port |
| `JWT_SECRET` | change-me | JWT signing secret |
| `WEBHOOK_SECRET` | whsec_aiopen_r2_test | Payment webhook secret (must match tests) |
| `ENABLE_EVAL` | true | Enable /api/eval/actors test hook |
| `DISPATCH_RADIUS_KM` | 3 | Dispatch radius in km |
| `OFFER_TIMEOUT_SECONDS` | 30 | Offer expiry timeout |
| `RIDER_OFFLINE_SECONDS` | 60 | Seconds before rider goes offline |
| `CORS_ORIGIN` | * | CORS allowed origin |

## API Contract

### Authentication

`POST /api/auth/login` - Login with email/password, returns JWT token.

### Orders

| Method | Endpoint | Description | Roles |
|--------|----------|-------------|-------|
| POST | `/api/orders` | Create order (idempotent via Idempotency-Key header) | customer |
| POST | `/api/orders/:id/status` | Update order status (state machine) | customer/restaurant/rider |
| GET | `/api/orders/:id` | Get order details | customer/restaurant/rider/admin |
| GET | `/api/orders/:id/track` | SSE live tracking stream | customer/restaurant/rider |

### Riders

| Method | Endpoint | Description | Roles |
|--------|----------|-------------|-------|
| POST | `/api/riders/:id/location` | Send location ping | rider |
| GET | `/api/riders/:id/offers` | Get pending offers | rider |
| POST | `/api/riders/:id/offers/:offerId/accept` | Accept a delivery offer | rider |
| POST | `/api/riders/:id/offers/:offerId/reject` | Reject a delivery offer | rider |

### Payments

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/payments/webhook` | Mock payment provider webhook (HMAC-SHA256 signed) |

### Support

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/support/ask` | AI support: "where is my order?" / "why is it late?" |

### Eval (test hooks)

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/eval/actors` | Create test riders/restaurants/customers (requires ENABLE_EVAL=true) |

## Key Design Decisions

### M1: Auth and Roles
- JWT-based authentication with 4 roles: customer, restaurant, rider, admin
- Zod input validation on all endpoints
- Consistent error format: `{ error: "...", message: "...", errors?: [...] }`

### M2: Order State Machine
`PLACED → ACCEPTED → READY → PICKED_UP → DELIVERED` with `CANCELLED` available from most states. Illegal transitions return 409. Idempotent order creation via `Idempotency-Key` header.

### M3: Rider Locations
- In-memory geohash-based spatial index with Redis-compatible interface
- Location pings every 5 seconds, riders silent for 60s go offline
- Persisted to SQLite history table

### M4: Dispatch Concurrency Safety
- **SQLite `BEGIN IMMEDIATE` transactions** prevent double assignment
- Order assignment uses `WHERE rider_id IS NULL AND status = 'READY'` atomic check
- Rider capacity enforced inside the same transaction
- Expired offers move to next rider automatically

### M5: Live Tracking
- SSE endpoint at `GET /api/orders/:id/track`
- Clients receive connection event and can receive broadcast updates
- ETA calculated from rider-to-dropoff distance (~4 min/km city factor)
- Broadcast via internal endpoint for the dispatch worker to push updates

### M6: Payment Webhook
- HMAC-SHA256 signature verification: `t=<unix_seconds>,v1=<hex>`
- Replay protection: timestamp must be within 5 minutes
- Idempotent: webhook event ID stored, duplicates return cached result
- Order only accepted after payment succeeds

### M7: AI Support
- `POST /api/support/ask` answers "where is my order?" and "why is it late?"
- All answers grounded in real order data from the database
- Classifies delay reasons: restaurant_delay, preparation_delay, dispatch_delay, delivery_delay, on_time, cancelled

## Running the Simulator

```bash
# Start the server first
npm start

# In another terminal, run the simulator
node simulator.js
```

This creates 200 orders, 100 riders with locations, and simulates restaurant workflow.

## Testing

```bash
npm test
```

## Deployment

```bash
# Set production environment variables
export JWT_SECRET=your-production-secret
export WEBHOOK_SECRET=whsec_aiopen_r2_test
export ENABLE_EVAL=true
export NODE_ENV=production

npm start
```

## License

MIT

---

## Test Logins

After seeding the database (via `POST /api/eval/actors` or manual creation), use these credentials:

| Role | Email | Password |
|------|-------|----------|
| Customer | customer@test.com | password |
| Restaurant | restaurant@test.com | password |
| Rider | rider@test.com | password |
| Admin | admin@test.com | password |

Create an admin user manually:
```bash
node -e "const {User} = require('./src/models/user'); User.create({ email: 'admin@test.com', password: 'password', role: 'admin' });"
```

## Feature Status

| Requirement | Status | Details |
|-------------|--------|---------|
| M1: Auth & Roles | ✅ | JWT auth, 4 roles, Zod validation, consistent error format |
| M2: Order State Machine | ✅ | PLACED→ACCEPTED→READY→PICKED_UP→DELIVERED, idempotent creation |
| M3: Rider Locations | ✅ | Geohash spatial index, 60s offline detection |
| M4: Dispatch Concurrency | ✅ | BEGIN IMMEDIATE transactions, atomic capacity checks |
| M5: Live Tracking | ✅ | SSE at /api/orders/:id/track, ETA updates |
| M6: Payment Webhook | ✅ | HMAC-SHA256 verification, replay protection, idempotent |
| M7: AI Support | ✅ | Grounded answers, delay classification |
| G1: Integration Tests | ⚠️ | Test script exists; needs jest integration tests |
| G2: Simulator | ✅ | `node simulator.js` creates 200 orders, 100 riders |
| Bonus: Rate Limiting | ✅ | 1000 req/min general, 10 req/min auth |

## AI Usage Log

| Date | Feature | Tool Used | Notes |
|------|---------|-----------|-------|
| 2026-12-26 | Full backend implementation | Cline (plan + act modes) | Built complete order dispatch, tracking, payment, and AI support system |
| 2026-12-26 | Security fixes | Cline | CORS restriction, CSP headers, rate limiting, error handling, request timeout |
| 2026-12-26 | Documentation | Cline | README.md and ARCHITECTURE.md |
