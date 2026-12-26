# Tomato Live — Architecture

## System Diagram

```
Customer ──HTTP──┐
Restaurant ──HTTP──┼── Express API ── SQLite DB
Rider ──HTTP/Ping ──┘                  │
                              In-Memory Geo Store ── SSE Tracking
```

Components:
- **Express API Server**: Order, rider, payment, support routes
- **Dispatch Worker**: 1s interval, runs outside HTTP request path
- **SQLite Database**: orders, riders, users, payments, offers, locations
- **In-Memory Geo Store**: Geohash index for nearest-rider queries
- **SSE Tracking Hub**: Real-time order tracking stream


## Data Model

### Users
```
users: id(PK), email(UQ), password_hash, role(customer|restaurant|rider|admin), created_at
```

### Restaurants
```
restaurants: id(PK), user_id(UQ→users), name, address, lat, lng, created_at
```

### Riders
```
riders: id(PK), user_id(UQ→users), capacity(default 2), current_load(default 0),
        status(online|offline|busy), created_at
```

### Orders
```
orders: id(PK), customer_id→users, restaurant_id→restaurants, rider_id→riders,
        status(PLACED|ACCEPTED|READY|PICKED_UP|DELIVERED|CANCELLED),
        total, payment_status(pending|paid|failed), payment_id,
        pickup_lat, pickup_lng, dropoff_lat, dropoff_lng, eta_minutes,
        idempotency_key(UQ), created_at, updated_at, accepted_at, ready_at,
        picked_up_at, delivered_at, cancelled_at
```

### Order Offers (Dispatch)
```
order_offers: id(PK), order_id→orders, rider_id→riders,
              status(pending|accepted|rejected|expired),
              offered_at, expires_at, responded_at
```

### Payments
```
payments: id(PK), order_id→orders, amount, status(pending|succeeded|failed),
          processed_at, idempotency_key(UQ), created_at
```

### Rider Location History
```
rider_location_history: id(PK), rider_id→riders, lat, lng, recorded_at
```

### Support Conversations
```
support_conversations: id(PK), order_id→orders, user_id, question, answer, created_at
```

## State Machine

```
PLACED → ACCEPTED → READY → PICKED_UP → DELIVERED
  ↓         ↓         ↓         ↓
 CANCELLED CANCELLED CANCELLED CANCELLED
```

Illegal transitions return HTTP 409 Conflict.

## Concurrency Safety (M4)

**Problem**: Multiple dispatch workers could assign the same order to two riders, or exceed a rider's capacity.

**Solution**: Two-layer protection:

1. **Database-level locking**: `BEGIN IMMEDIATE` transactions in SQLite acquire a write lock immediately, serializing all dispatch operations.

2. **Atomic conditional update**: The rider assignment SQL includes a guard clause:
   ```sql
   UPDATE orders SET rider_id = ?, status = 'ACCEPTED'
   WHERE id = ? AND rider_id IS NULL AND status = 'READY'
   ```
   If another worker already assigned the rider, `changes === 0` and the assignment is rejected.

3. **Capacity check inside transaction**: `current_load < capacity` is verified within the same transaction before incrementing.

## Trade-offs

| Decision | Pros | Cons |
|----------|------|------|
| **SQLite (sql.js)** | Zero-config, single file, ACID transactions, no external dependency | Not suitable for multi-instance deployment, limited concurrent writes |
| **In-memory geo store** | O(1) reads/writes, no network latency, simple | Doesn't survive restarts, not shared across instances |
| **Interval-based dispatch worker** (1s) | Simple, no queue dependency, runs outside HTTP | Polling overhead, up to 1s delay in dispatch |
| **SSE for tracking** | Simple HTTP, works through most firewalls/proxies | One-way (server→client), connection limits per browser |
| **Geohash spatial index** | Simple implementation, no Redis dependency | Less precise than PostGIS/Redis GEO, fixed cell sizes |

## Production Recommendations

1. Replace SQLite with PostgreSQL + PostGIS for multi-instance support
2. Replace in-memory geo store with Redis GEOADD/GEORADIUS
3. Replace interval polling with a proper queue (BullMQ, RabbitMQ, or AWS SQS)
4. Add WebSocket support alongside SSE for bidirectional communication
5. Deploy behind HTTPS with restricted CORS origins
6. Rotate JWT_SECRET and WEBHOOK_SECRET regularly

## Endpoint Contract (Exact)

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| POST | `/api/auth/login` | Public | Login, returns JWT |
| POST | `/api/orders` | customer + Idempotency-Key | Create order |
| POST | `/api/orders/:id/status` | customer/restaurant/rider | Update status |
| GET | `/api/orders/:id` | customer/restaurant/rider/admin | Get order |
| GET | `/api/orders/:id/track` | customer/restaurant/rider | SSE tracking |
| POST | `/api/riders/:id/location` | rider | Location ping |
| GET | `/api/riders/:id/offers` | rider | Pending offers |
| POST | `/api/riders/:id/offers/:offerId/accept` | rider | Accept offer |
| POST | `/api/payments/webhook` | Public (HMAC verified) | Payment callback |
| POST | `/api/support/ask` | Authenticated | AI support |
| POST | `/api/eval/actors` | Authenticated + ENABLE_EVAL=true | Test actors |