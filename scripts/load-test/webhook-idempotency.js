import http from 'k6/http';
import { check } from 'k6';
import crypto from 'k6/crypto';
import { Counter } from 'k6/metrics';

const API_BASE_URL = __ENV.API_BASE_URL || 'http://localhost:4000/api';
const WEBHOOK_SECRET = __ENV.WEBHOOK_SECRET || 'change-me-webhook-hmac-secret';
const PLAYER_EMAIL = __ENV.PLAYER_EMAIL || 'player1@pickleslot.vn';
const PLAYER_PASSWORD = __ENV.PLAYER_PASSWORD || 'Password123!';

const TOTAL_VUS = 10;

const ok200 = new Counter('ok_200');
const processedOnce = new Counter('processed_once');
const idempotentReplays = new Counter('idempotent_replays');
const http5xx = new Counter('http_5xx');

export const options = {
  scenarios: {
    webhook_idempotency: {
      executor: 'per-vu-iterations',
      vus: TOTAL_VUS,
      iterations: 1,
      maxDuration: '30s',
    },
  },
  thresholds: {
    ok_200: [`count==${TOTAL_VUS}`],
    processed_once: ['count==1'],
    idempotent_replays: [`count==${TOTAL_VUS - 1}`],
    http_5xx: ['count==0'],
    checks: ['rate==1.0'],
  },
};

function login(email, password) {
  const res = http.post(
    `${API_BASE_URL}/auth/login`,
    JSON.stringify({ email, password }),
    { headers: { 'Content-Type': 'application/json' } },
  );
  if (res.status !== 200) {
    throw new Error(`Login failed for ${email}: status=${res.status} body=${res.body}`);
  }
  return res.json('accessToken');
}

function formatUtcPlus7Date(daysAhead) {
  const target = new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000 + 7 * 60 * 60 * 1000);
  const year = target.getUTCFullYear();
  const month = String(target.getUTCMonth() + 1).padStart(2, '0');
  const day = String(target.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function setup() {
  const token = login(PLAYER_EMAIL, PLAYER_PASSWORD);

  const venuesRes = http.get(`${API_BASE_URL}/venues`);
  if (venuesRes.status !== 200) {
    throw new Error(`Failed to fetch venues: status=${venuesRes.status}`);
  }
  const venues = venuesRes.json();
  if (!Array.isArray(venues) || venues.length === 0) {
    throw new Error('No approved venues found.');
  }

  const detailRes = http.get(`${API_BASE_URL}/venues/${venues[0].slug}`);
  if (detailRes.status !== 200) {
    throw new Error(`Failed to fetch venue detail: status=${detailRes.status}`);
  }
  const venue = detailRes.json();
  const court = (venue.courts || []).find((c) => c.isActive);
  if (!court) {
    throw new Error('No active court found.');
  }

  // Create 1 pending booking on a clean future date (310-360 days ahead)
  let booking = null;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const daysAhead = 310 + Math.floor(Math.random() * 50);
    const hour = 9 + Math.floor(Math.random() * 9);
    const dateStr = formatUtcPlus7Date(daysAhead);
    const startTime = `${dateStr}T${String(hour).padStart(2, '0')}:00:00+07:00`;
    const endTime = `${dateStr}T${String(hour + 1).padStart(2, '0')}:00:00+07:00`;

    const createRes = http.post(
      `${API_BASE_URL}/bookings`,
      JSON.stringify({ courtId: court.id, startTime, endTime }),
      {
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      },
    );

    if (createRes.status === 201) {
      booking = createRes.json();
      break;
    }
  }

  if (!booking || !booking.paymentTransaction || !booking.paymentTransaction.paymentCode) {
    throw new Error('Failed to create pending booking with paymentTransaction in setup()');
  }

  const timestampSec = Math.floor(Date.now() / 1000);
  const eventId = `evt-k6-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
  const payload = {
    eventId,
    paymentCode: booking.paymentTransaction.paymentCode,
    status: 'SUCCEEDED',
    amountVnd: booking.totalPriceVnd,
    timestamp: timestampSec,
  };

  // Match apps/api/src/modules/payments/hmac-signer.ts verbatim:
  // sha256= + HMAC-SHA256(secret, `${timestampSec}.${rawBody}`)
  const rawBody = JSON.stringify(payload);
  const digest = crypto.hmac('sha256', WEBHOOK_SECRET, `${timestampSec}.${rawBody}`, 'hex');
  const signature = `sha256=${digest}`;

  console.log(
    `[webhook-idempotency] Created booking=${booking.code} paymentCode=${payload.paymentCode} eventId=${eventId}`,
  );

  return {
    token,
    bookingId: booking.id,
    bookingCode: booking.code,
    eventId,
    rawBody,
    signature,
    timestampHeader: String(timestampSec),
  };
}

export default function (data) {
  const res = http.post(`${API_BASE_URL}/webhooks/mock-payment`, data.rawBody, {
    headers: {
      'Content-Type': 'application/json',
      'X-Webhook-Signature': data.signature,
      'X-Webhook-Timestamp': data.timestampHeader,
    },
  });

  if (res.status === 200) {
    ok200.add(1);
  }
  if (res.status >= 500) {
    http5xx.add(1);
  }

  let body = null;
  try {
    body = res.json();
  } catch {
    body = null;
  }

  if (body && body.ok === true && body.idempotent === false) {
    processedOnce.add(1);
  } else if (body && body.ok === true && body.idempotent === true) {
    idempotentReplays.add(1);
  }

  check(res, {
    'status is 200': (r) => r.status === 200,
    'body.ok is true': () => Boolean(body && body.ok === true),
    'body.idempotent is boolean': () => Boolean(body && typeof body.idempotent === 'boolean'),
    'no 5xx error': (r) => r.status < 500,
  });
}

export function teardown(data) {
  const res = http.get(`${API_BASE_URL}/bookings/${data.bookingId}`, {
    headers: { Authorization: `Bearer ${data.token}` },
  });
  if (res.status !== 200) {
    throw new Error(`Teardown booking verification failed: status=${res.status}`);
  }
  const booking = res.json();
  console.log(
    `[webhook-idempotency] Teardown check: booking=${booking.code} status=${booking.status} paymentStatus=${booking.paymentTransaction && booking.paymentTransaction.status}`,
  );
  if (
    booking.status !== 'CONFIRMED' ||
    !booking.paymentTransaction ||
    booking.paymentTransaction.status !== 'SUCCEEDED'
  ) {
    throw new Error(
      `WEBHOOK IDEMPOTENCY VIOLATION: expected CONFIRMED/SUCCEEDED, got ${booking.status}/${booking.paymentTransaction && booking.paymentTransaction.status}`,
    );
  }
}
