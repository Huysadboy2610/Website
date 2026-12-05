# Webhook Signature Verification, Idempotency, and Late Payment Handling

- **Status:** accepted

## Context

Payment providers deliver asynchronous webhook callbacks over an untrusted network and may retry identical events concurrently or after a booking hold has already expired. Tampered payloads, replayed signatures, duplicate deliveries, or a `SUCCEEDED` callback arriving after `expires_at` can corrupt booking state or double-release promotion quotas.

## Decision

We verify and process payment webhooks with three invariants:

1. **Raw-body HMAC-SHA256 verification:** The webhook endpoint captures the exact unparsed byte buffer (`req.rawBody`), rejects timestamps skewed beyond ±300 seconds, and compares the HMAC-SHA256 signature using constant-time `crypto.timingSafeEqual`.
2. **Event-level idempotency:** Every accepted delivery inserts into `webhook_events` with a `UNIQUE` constraint on `provider_event_id`. Duplicate deliveries (including parallel retries) short-circuit safely without re-mutating bookings, payments, or promotion redemptions.
3. **Terminal-state reconciliation on late callbacks:**
   - A `FAILED` callback on a `PENDING_PAYMENT` booking immediately cancels the booking, marks the payment `FAILED`, and releases the promotion redemption once.
   - A `SUCCEEDED` callback that arrives after the booking is already `EXPIRED` (locked via `SELECT ... FOR UPDATE` on the booking row) does **not** resurrect the booking into a potentially re-booked slot; instead, it records `LATE_PAYMENT_NEEDS_REFUND` on the payment transaction for admin reconciliation while keeping the booking `EXPIRED`.

## Consequences

- Replay and tampering attempts fail at the boundary with `401 Unauthorized` before touching database transactions.
- Late payments never violate the PostgreSQL `btree_gist` slot invariant and are surfaced cleanly in the admin reconciliation queue.
