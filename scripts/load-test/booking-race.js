import http from 'k6/http';
import { check } from 'k6';
import { Counter } from 'k6/metrics';

const API_BASE_URL = __ENV.API_BASE_URL || 'http://localhost:4000/api';
const PLAYER_EMAIL = __ENV.PLAYER_EMAIL || 'player1@pickleslot.vn';
const PLAYER_PASSWORD = __ENV.PLAYER_PASSWORD || 'Password123!';
const ADMIN_EMAIL = __ENV.ADMIN_EMAIL || 'admin@pickleslot.vn';
const ADMIN_PASSWORD = __ENV.ADMIN_PASSWORD || 'Password123!';

const created201 = new Counter('created_201');
const conflict409 = new Counter('conflict_409');
const http5xx = new Counter('http_5xx');

http.setResponseCallback(http.expectedStatuses(200, 201, 409));

export const options = {
  scenarios: {
    booking_race: {
      executor: 'per-vu-iterations',
      vus: 100,
      iterations: 1,
      maxDuration: '30s',
    },
  },
  thresholds: {
    created_201: ['count==1'],
    conflict_409: ['count==99'],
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
  const adminToken = login(ADMIN_EMAIL, ADMIN_PASSWORD);

  const venuesRes = http.get(`${API_BASE_URL}/venues`);
  if (venuesRes.status !== 200) {
    throw new Error(`Failed to fetch venues: status=${venuesRes.status} body=${venuesRes.body}`);
  }
  const venues = venuesRes.json();
  if (!Array.isArray(venues) || venues.length === 0) {
    throw new Error('No approved venues found. Ensure database is seeded.');
  }

  const venueSummary = venues[0];
  const detailRes = http.get(`${API_BASE_URL}/venues/${venueSummary.slug}`);
  if (detailRes.status !== 200) {
    throw new Error(`Failed to fetch venue ${venueSummary.slug}: status=${detailRes.status}`);
  }
  const venue = detailRes.json();
  const activeCourts = (venue.courts || []).filter((c) => c.isActive);
  if (activeCourts.length === 0) {
    throw new Error(`No active courts found for venue ${venueSummary.slug}`);
  }

  const court = activeCourts[0];

  // Pick a random unused future date 60-120 days ahead so repeated runs never collide
  let dateStr = '';
  let startHour = 10;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const daysAhead = 60 + Math.floor(Math.random() * 61);
    const candidateDate = formatUtcPlus7Date(daysAhead);
    const candidateHour = 8 + Math.floor(Math.random() * 11); // 08:00 .. 18:00
    const availRes = http.get(
      `${API_BASE_URL}/venues/${venue.slug}/availability?date=${candidateDate}`,
    );
    if (availRes.status === 200) {
      const avail = availRes.json();
      const courtAvail = (avail.courts || []).find((c) => c.id === court.id);
      const occupied = courtAvail
        ? [...(courtAvail.bookings || []), ...(courtAvail.blocks || [])]
        : [];
      const candStart = Date.parse(
        `${candidateDate}T${String(candidateHour).padStart(2, '0')}:00:00+07:00`,
      );
      const candEnd = Date.parse(
        `${candidateDate}T${String(candidateHour + 1).padStart(2, '0')}:00:00+07:00`,
      );
      const hasOverlap = occupied.some((item) => {
        const s = Date.parse(item.startTime);
        const e = Date.parse(item.endTime);
        return s < candEnd && e > candStart;
      });
      if (!hasOverlap) {
        dateStr = candidateDate;
        startHour = candidateHour;
        break;
      }
    }
  }

  if (!dateStr) {
    dateStr = formatUtcPlus7Date(90);
    startHour = 10;
  }

  const startTime = `${dateStr}T${String(startHour).padStart(2, '0')}:00:00+07:00`;
  const endTime = `${dateStr}T${String(startHour + 1).padStart(2, '0')}:00:00+07:00`;

  console.log(
    `[booking-race] Target: venue=${venue.slug} court=${court.id} slot=${startTime}..${endTime}`,
  );

  return {
    token,
    adminToken,
    venueId: venue.id,
    venueSlug: venue.slug,
    courtId: court.id,
    dateStr,
    startTime,
    endTime,
  };
}

export default function (data) {
  const res = http.post(
    `${API_BASE_URL}/bookings`,
    JSON.stringify({
      courtId: data.courtId,
      startTime: data.startTime,
      endTime: data.endTime,
    }),
    {
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${data.token}`,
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
  const res = http.get(`${API_BASE_URL}/admin/bookings?venueId=${data.venueId}`, {
    headers: { Authorization: `Bearer ${data.adminToken}` },
  });
  if (res.status !== 200) {
    throw new Error(`Teardown verification failed: status=${res.status} body=${res.body}`);
  }

  const bookings = res.json();
  const targetStartMs = Date.parse(data.startTime);
  const targetEndMs = Date.parse(data.endTime);

  const activeForSlot = bookings.filter((b) => {
    if (b.courtId !== data.courtId) return false;
    if (b.status !== 'PENDING_PAYMENT' && b.status !== 'CONFIRMED') return false;
    const s = Date.parse(b.startTime);
    const e = Date.parse(b.endTime);
    return s < targetEndMs && e > targetStartMs;
  });

  console.log(
    `[booking-race] Teardown check: active bookings for slot=${activeForSlot.length} (expected=1)`,
  );

  if (activeForSlot.length !== 1) {
    throw new Error(
      `DOUBLE-BOOKING INVARIANT VIOLATION: expected 1 active booking for slot, found ${activeForSlot.length}`,
    );
  }
}
