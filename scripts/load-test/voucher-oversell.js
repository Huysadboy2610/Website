import http from 'k6/http';
import { check } from 'k6';
import { Counter } from 'k6/metrics';

const API_BASE_URL = __ENV.API_BASE_URL || 'http://localhost:4000/api';
const PLAYER_EMAIL = __ENV.PLAYER_EMAIL || 'player1@pickleslot.vn';
const PLAYER_PASSWORD = __ENV.PLAYER_PASSWORD || 'Password123!';
const ADMIN_EMAIL = __ENV.ADMIN_EMAIL || 'admin@pickleslot.vn';
const ADMIN_PASSWORD = __ENV.ADMIN_PASSWORD || 'Password123!';

const TOTAL_VUS = 100;
const MAX_USES = 10;

const created201 = new Counter('created_201');
const conflict409 = new Counter('conflict_409');
const http5xx = new Counter('http_5xx');

http.setResponseCallback(http.expectedStatuses(200, 201, 409));

export const options = {
  scenarios: {
    voucher_oversell: {
      executor: 'per-vu-iterations',
      vus: TOTAL_VUS,
      iterations: 1,
      maxDuration: '30s',
    },
  },
  thresholds: {
    created_201: [`count==${MAX_USES}`],
    conflict_409: [`count==${TOTAL_VUS - MAX_USES}`],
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
  const adminToken = login(ADMIN_EMAIL, ADMIN_PASSWORD);
  const playerToken = login(PLAYER_EMAIL, PLAYER_PASSWORD);

  // Create a fresh uppercase-alphanumeric VOUCHER_CODE matching /^[A-Z0-9]+$/
  const voucherCode = `RACE${Date.now()}`;
  const now = Date.now();
  const promoRes = http.post(
    `${API_BASE_URL}/admin/promotions`,
    JSON.stringify({
      type: 'VOUCHER_CODE',
      code: voucherCode,
      name: `k6 Voucher Race ${voucherCode}`,
      description: 'Synthetic voucher for k6 anti-oversell verification',
      discountType: 'FIXED_VND',
      discountValue: 20000,
      minBookingAmountVnd: 0,
      maxUses: MAX_USES,
      perUserLimit: TOTAL_VUS,
      startsAt: new Date(now - 60_000).toISOString(),
      endsAt: new Date(now + 24 * 60 * 60 * 1000).toISOString(),
      isActive: true,
    }),
    {
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
    },
  );

  if (promoRes.status !== 201) {
    throw new Error(
      `Failed to create load-test voucher: status=${promoRes.status} body=${promoRes.body}`,
    );
  }
  const promotion = promoRes.json();

  // Collect all active courts across all approved venues
  const venuesRes = http.get(`${API_BASE_URL}/venues`);
  if (venuesRes.status !== 200) {
    throw new Error(`Failed to list venues: status=${venuesRes.status}`);
  }
  const venues = venuesRes.json();
  const courtIds = [];
  for (const v of venues) {
    const detailRes = http.get(`${API_BASE_URL}/venues/${v.slug}`);
    if (detailRes.status === 200) {
      const detail = detailRes.json();
      for (const c of detail.courts || []) {
        if (c.isActive) {
          courtIds.push(c.id);
        }
      }
    }
  }

  if (courtIds.length === 0) {
    throw new Error('No active courts available across approved venues.');
  }

  // Assign each VU i (0..99) a strictly distinct non-overlapping (courtId, startTime, endTime)
  // Using far-future dates (150-300 days ahead) with 10 1-hour slots/day (08:00..18:00 +07:00)
  const baseDaysAhead = 150 + Math.floor(Math.random() * 150);
  const slots = [];
  for (let i = 0; i < TOTAL_VUS; i += 1) {
    const courtId = courtIds[i % courtIds.length];
    const perCourtIdx = Math.floor(i / courtIds.length);
    const dayOffset = Math.floor(perCourtIdx / 10);
    const startHour = 8 + (perCourtIdx % 10);
    const dateStr = formatUtcPlus7Date(baseDaysAhead + dayOffset);

    slots.push({
      courtId,
      startTime: `${dateStr}T${String(startHour).padStart(2, '0')}:00:00+07:00`,
      endTime: `${dateStr}T${String(startHour + 1).padStart(2, '0')}:00:00+07:00`,
    });
  }

  console.log(
    `[voucher-oversell] Created voucher=${voucherCode} (maxUses=${MAX_USES}) across ${courtIds.length} courts`,
  );

  return {
    adminToken,
    playerToken,
    promotionId: promotion.id,
    voucherCode,
    slots,
  };
}

export default function (data) {
  const slot = data.slots[__VU - 1];
  const res = http.post(
    `${API_BASE_URL}/bookings`,
    JSON.stringify({
      courtId: slot.courtId,
      startTime: slot.startTime,
      endTime: slot.endTime,
      voucherCode: data.voucherCode,
    }),
    {
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${data.playerToken}`,
      },
    },
  );

  if (res.status === 201) {
    created201.add(1);
  } else if (res.status === 409) {
    conflict409.add(1);
  }
  if (res.status >= 500) {
    http5xx.add(1);
  }

  check(res, {
    'status is 201 or 409': (r) => r.status === 201 || r.status === 409,
    'no 5xx error': (r) => r.status < 500,
  });
}

export function teardown(data) {
  const res = http.get(`${API_BASE_URL}/admin/promotions?type=VOUCHER_CODE`, {
    headers: { Authorization: `Bearer ${data.adminToken}` },
  });
  if (res.status !== 200) {
    throw new Error(`Teardown verification failed: status=${res.status} body=${res.body}`);
  }

  const promotions = res.json();
  const promo = promotions.find((p) => p.id === data.promotionId);
  if (!promo) {
    throw new Error(`Voucher ${data.voucherCode} (${data.promotionId}) not found during teardown`);
  }

  console.log(
    `[voucher-oversell] Teardown check: promotion=${promo.code} usedCount=${promo.usedCount} maxUses=${promo.maxUses}`,
  );

  if (promo.usedCount !== MAX_USES) {
    throw new Error(
      `VOUCHER OVERSELL INVARIANT VIOLATION: expected usedCount=${MAX_USES}, got ${promo.usedCount}`,
    );
  }
}
