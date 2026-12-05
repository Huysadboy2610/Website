# Hybrid Two-Layer Concurrency Control and Dual Expiry

- **Status:** accepted

## Context

PickleSlot allows bookings of variable duration (60 to 240 minutes in 30-minute increments) on shared courts, with temporary unpaid holds (`PENDING_PAYMENT`) that expire after a venue's hold window. Under high contention, two concurrent requests for overlapping intervals (for example, `18:00–19:30` and `19:00–20:30`) must never produce overlapping active bookings, and unpaid holds must reliably release their courts when their hold window ends.

## Decision

We chose a two-layer concurrency guard paired with dual-layer hold expiration:

1. **Fast coordination layer:** Before opening a database write transaction, the API acquires short-lived Redis locks across every 30-minute bucket in the requested interval via an atomic all-or-nothing Lua script, returning `409 Conflict` immediately on contention and releasing with a token-verified Lua script.
2. **Authoritative correctness layer:** PostgreSQL enforces an exclusion constraint (`EXCLUDE USING gist (court_id WITH =, time_range WITH &&) WHERE (status IN ('PENDING_PAYMENT', 'CONFIRMED'))`) using `btree_gist`, guaranteeing zero double-bookings even if Redis locks expire early, fail over, or are bypassed.
3. **Dual expiration:** Each hold schedules a delayed BullMQ job at `expires_at`, backed by a periodic leader-locked Cron sweeper that cancels any overdue holds missed by queue restarts or worker downtime.

## Considered Options

- **DB-only discrete 30-minute slot rows:** Pre-materializing or locking discrete slot rows causes multi-row lock ordering deadlocks on overlapping bookings and requires constant slot-table generation across future dates.
- **Redis-only TTL locks:** Holding availability solely in Redis risks double-booking during key eviction, split-brain, or clock drift between cache expiry and database state.

## Consequences

- Multi-bucket Redis locks eliminate most database contention under spikes while PostgreSQL `btree_gist` remains the single source of truth for non-overlapping reservations.
- Both the BullMQ worker and the Cron sweeper must execute expiration transitions idempotently under row-level locking (`SELECT ... FOR UPDATE`).
