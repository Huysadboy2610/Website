import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  BookingStatus,
  PaymentStatus,
  PrismaClient,
  SurfaceType,
  VenueStatus,
} from '@prisma/client';
import { toVenueLocalParts } from '@pickleslot/shared';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { loadRootEnvIfNeeded } from '../src/common/env.config';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';

loadRootEnvIfNeeded();

describe('AnalyticsModule (e2e)', () => {
  let app: INestApplication;
  const prisma = new PrismaClient();
  const password = 'Password123!';
  const testStartedAt = new Date();
  const runId = Date.now();

  // Isolated far-future 3-day window in Asia/Ho_Chi_Minh
  const testFrom = '2099-07-10';
  const testTo = '2099-07-12';

  const createdBookingIds: string[] = [];
  const createdVenueIds: string[] = [];

  let adminToken: string;
  let owner1Token: string;
  let owner2Token: string;
  let player1Token: string;

  let owner1Id: string;
  let owner2Id: string;
  let player1Id: string;

  let owner1SeededVenueId: string;
  let owner1SeededCourtId: string;
  let owner2SeededVenueId: string;
  let owner2SeededCourtId: string;

  let owner1TestVenueId: string;
  let owner1TestCourt1Id: string;
  let owner1TestCourt2Id: string;
  let zeroCourtVenueId: string;
  let pendingVenueId: string;
  let pendingCourtId: string;
  let suspendedVenueId: string;
  let suspendedCourtId: string;
  let extraApprovedVenueId: string;
  let extraApprovedCourtId: string;

  let baselineVenuesTotal = 0;
  let baselineApprovedVenues = 0;
  let baselinePendingVenues = 0;
  let baselineSuspendedVenues = 0;
  let baselineUsersTotal = 0;
  let baselineUnresolvedLatePayments = 0;

  async function loginAs(email: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email, password })
      .expect(200);
    return res.body.accessToken as string;
  }

  async function createSyntheticVenue(params: {
    ownerId: string;
    name: string;
    slugSuffix: string;
    status: VenueStatus;
    activeCourts?: number;
    inactiveCourts?: number;
  }) {
    const venue = await prisma.venue.create({
      data: {
        ownerId: params.ownerId,
        name: params.name,
        slug: `analytics-${params.slugSuffix}-${runId}-${randomUUID().slice(0, 6)}`,
        address: '123 Test Street',
        district: 'District 1',
        city: 'TP.HCM',
        openTime: '06:00',
        closeTime: '22:00',
        timezone: 'Asia/Ho_Chi_Minh',
        status: params.status,
      },
    });
    createdVenueIds.push(venue.id);

    const courts = [];
    const activeCount = params.activeCourts ?? 0;
    const inactiveCount = params.inactiveCourts ?? 0;

    for (let i = 0; i < activeCount; i += 1) {
      const court = await prisma.court.create({
        data: {
          venueId: venue.id,
          name: `Active Court ${i + 1}`,
          surfaceType: SurfaceType.INDOOR,
          isActive: true,
          displayOrder: i + 1,
        },
      });
      courts.push(court);
    }

    for (let i = 0; i < inactiveCount; i += 1) {
      await prisma.court.create({
        data: {
          venueId: venue.id,
          name: `Inactive Court ${i + 1}`,
          surfaceType: SurfaceType.OUTDOOR,
          isActive: false,
          displayOrder: activeCount + i + 1,
        },
      });
    }

    return { venue, courts };
  }

  async function createSyntheticBooking(params: {
    venueId: string;
    courtId: string;
    customerId: string;
    startIso: string;
    endIso: string;
    subtotalPriceVnd: number;
    discountAmountVnd: number;
    totalPriceVnd: number;
    status: BookingStatus;
    paymentStatus?: PaymentStatus;
  }) {
    const id = randomUUID();
    const booking = await prisma.booking.create({
      data: {
        id,
        code: `ANL-${id.slice(0, 8).toUpperCase()}`,
        venueId: params.venueId,
        courtId: params.courtId,
        customerId: params.customerId,
        startTime: new Date(params.startIso),
        endTime: new Date(params.endIso),
        subtotalPriceVnd: params.subtotalPriceVnd,
        discountAmountVnd: params.discountAmountVnd,
        totalPriceVnd: params.totalPriceVnd,
        priceBreakdown: [],
        status: params.status,
        expiresAt: new Date(Date.now() + 30 * 60 * 1000),
        confirmedAt:
          params.status === BookingStatus.CONFIRMED ? new Date() : null,
        cancelledAt:
          params.status === BookingStatus.CANCELLED ? new Date() : null,
      },
    });
    createdBookingIds.push(booking.id);

    if (params.paymentStatus) {
      await prisma.paymentTransaction.create({
        data: {
          bookingId: booking.id,
          paymentCode: `PAY-ANL-${id.slice(0, 8).toUpperCase()}`,
          amountVnd: params.totalPriceVnd,
          status: params.paymentStatus,
          paidAt:
            params.paymentStatus === PaymentStatus.SUCCEEDED
              ? new Date()
              : null,
          refundedAt:
            params.paymentStatus === PaymentStatus.REFUNDED ? new Date() : null,
        },
      });
    }

    return booking;
  }

  beforeAll(async () => {
    await prisma.$connect();

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication({ rawBody: true });
    app.use(helmet());
    app.use(cookieParser());
    app.setGlobalPrefix('api');
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();

    adminToken = await loginAs('admin@pickleslot.vn');
    owner1Token = await loginAs('owner1@pickleslot.vn');
    owner2Token = await loginAs('owner2@pickleslot.vn');
    player1Token = await loginAs('player1@pickleslot.vn');

    const [o1, o2, p1] = await Promise.all([
      prisma.user.findUniqueOrThrow({
        where: { email: 'owner1@pickleslot.vn' },
        select: { id: true },
      }),
      prisma.user.findUniqueOrThrow({
        where: { email: 'owner2@pickleslot.vn' },
        select: { id: true },
      }),
      prisma.user.findUniqueOrThrow({
        where: { email: 'player1@pickleslot.vn' },
        select: { id: true },
      }),
    ]);
    owner1Id = o1.id;
    owner2Id = o2.id;
    player1Id = p1.id;

    const venue1 = await prisma.venue.findUniqueOrThrow({
      where: { slug: 'thao-dien-pickleball-club' },
      include: { courts: { where: { isActive: true }, orderBy: { displayOrder: 'asc' } } },
    });
    owner1SeededVenueId = venue1.id;
    owner1SeededCourtId = venue1.courts[0].id;

    const venue2 = await prisma.venue.findUniqueOrThrow({
      where: { slug: 'cau-giay-smash-club' },
      include: { courts: { where: { isActive: true }, orderBy: { displayOrder: 'asc' } } },
    });
    owner2SeededVenueId = venue2.id;
    owner2SeededCourtId = venue2.courts[0].id;

    // Record baseline counts before synthetic venues/payments
    const [
      totalV,
      approvedV,
      pendingV,
      suspendedV,
      totalU,
      unresolvedLate,
    ] = await Promise.all([
      prisma.venue.count(),
      prisma.venue.count({ where: { status: VenueStatus.APPROVED } }),
      prisma.venue.count({ where: { status: VenueStatus.PENDING_APPROVAL } }),
      prisma.venue.count({ where: { status: VenueStatus.SUSPENDED } }),
      prisma.user.count(),
      prisma.paymentTransaction.count({
        where: { status: PaymentStatus.LATE_PAYMENT_NEEDS_REFUND },
      }),
    ]);
    baselineVenuesTotal = totalV;
    baselineApprovedVenues = approvedV;
    baselinePendingVenues = pendingV;
    baselineSuspendedVenues = suspendedV;
    baselineUsersTotal = totalU;
    baselineUnresolvedLatePayments = unresolvedLate;

    // Synthetic venues for owner1 and owner2
    const testVenue = await createSyntheticVenue({
      ownerId: owner1Id,
      name: 'Owner1 Analytics Club',
      slugSuffix: 'o1-club',
      status: VenueStatus.APPROVED,
      activeCourts: 2,
      inactiveCourts: 1,
    });
    owner1TestVenueId = testVenue.venue.id;
    owner1TestCourt1Id = testVenue.courts[0].id;
    owner1TestCourt2Id = testVenue.courts[1].id;

    const zeroVenue = await createSyntheticVenue({
      ownerId: owner1Id,
      name: 'Owner1 Zero Court Club',
      slugSuffix: 'o1-zero',
      status: VenueStatus.APPROVED,
      activeCourts: 0,
      inactiveCourts: 1,
    });
    zeroCourtVenueId = zeroVenue.venue.id;

    const pendingVRes = await createSyntheticVenue({
      ownerId: owner2Id,
      name: 'Pending Analytics Venue',
      slugSuffix: 'o2-pending',
      status: VenueStatus.PENDING_APPROVAL,
      activeCourts: 1,
    });
    pendingVenueId = pendingVRes.venue.id;
    pendingCourtId = pendingVRes.courts[0].id;

    const suspendedVRes = await createSyntheticVenue({
      ownerId: owner2Id,
      name: 'Suspended Analytics Venue',
      slugSuffix: 'o2-suspended',
      status: VenueStatus.SUSPENDED,
      activeCourts: 1,
    });
    suspendedVenueId = suspendedVRes.venue.id;
    suspendedCourtId = suspendedVRes.courts[0].id;

    const extraVRes = await createSyntheticVenue({
      ownerId: owner2Id,
      name: 'Extra Top Venue',
      slugSuffix: 'o2-extra',
      status: VenueStatus.APPROVED,
      activeCourts: 1,
    });
    extraApprovedVenueId = extraVRes.venue.id;
    extraApprovedCourtId = extraVRes.courts[0].id;

    // Bookings on owner1TestVenueId in [2099-07-10, 2099-07-12] (Asia/Ho_Chi_Minh)
    // 1. CONFIRMED on 2099-07-10 at 00:30+07:00 (2099-07-09T17:30Z -> tests UTC+7 date boundary!) (60 min)
    await createSyntheticBooking({
      venueId: owner1TestVenueId,
      courtId: owner1TestCourt1Id,
      customerId: player1Id,
      startIso: '2099-07-10T00:30:00+07:00',
      endIso: '2099-07-10T01:30:00+07:00',
      subtotalPriceVnd: 160_000,
      discountAmountVnd: 20_000,
      totalPriceVnd: 140_000,
      status: BookingStatus.CONFIRMED,
      paymentStatus: PaymentStatus.SUCCEEDED,
    });

    // 2. CONFIRMED on 2099-07-12 10:00-11:00+07:00 (60 min) -> total confirmed = 120 min on 2 active courts * 960 min * 3 days = 5760 min -> 2.08%
    await createSyntheticBooking({
      venueId: owner1TestVenueId,
      courtId: owner1TestCourt2Id,
      customerId: player1Id,
      startIso: '2099-07-12T10:00:00+07:00',
      endIso: '2099-07-12T11:00:00+07:00',
      subtotalPriceVnd: 200_000,
      discountAmountVnd: 10_000,
      totalPriceVnd: 190_000,
      status: BookingStatus.CONFIRMED,
      paymentStatus: PaymentStatus.SUCCEEDED,
    });

    // 3. Non-confirmed statuses on owner1TestVenueId (must be excluded from revenue & utilization)
    await createSyntheticBooking({
      venueId: owner1TestVenueId,
      courtId: owner1TestCourt1Id,
      customerId: player1Id,
      startIso: '2099-07-10T08:00:00+07:00',
      endIso: '2099-07-10T09:00:00+07:00',
      subtotalPriceVnd: 999_000,
      discountAmountVnd: 99_000,
      totalPriceVnd: 900_000,
      status: BookingStatus.PENDING_PAYMENT,
      paymentStatus: PaymentStatus.PENDING,
    });

    await createSyntheticBooking({
      venueId: owner1TestVenueId,
      courtId: owner1TestCourt1Id,
      customerId: player1Id,
      startIso: '2099-07-11T08:00:00+07:00',
      endIso: '2099-07-11T09:00:00+07:00',
      subtotalPriceVnd: 888_000,
      discountAmountVnd: 88_000,
      totalPriceVnd: 800_000,
      status: BookingStatus.EXPIRED,
      paymentStatus: PaymentStatus.LATE_PAYMENT_NEEDS_REFUND,
    });

    await createSyntheticBooking({
      venueId: owner1TestVenueId,
      courtId: owner1TestCourt2Id,
      customerId: player1Id,
      startIso: '2099-07-11T10:00:00+07:00',
      endIso: '2099-07-11T11:00:00+07:00',
      subtotalPriceVnd: 777_000,
      discountAmountVnd: 77_000,
      totalPriceVnd: 700_000,
      status: BookingStatus.CANCELLED,
      paymentStatus: PaymentStatus.REFUNDED,
    });

    // 4. Out-of-range CONFIRMED booking (2099-07-13) -> must be ignored for 2099-07-10..2099-07-12
    await createSyntheticBooking({
      venueId: owner1TestVenueId,
      courtId: owner1TestCourt1Id,
      customerId: player1Id,
      startIso: '2099-07-13T08:00:00+07:00',
      endIso: '2099-07-13T09:00:00+07:00',
      subtotalPriceVnd: 500_000,
      discountAmountVnd: 50_000,
      totalPriceVnd: 450_000,
      status: BookingStatus.CONFIRMED,
    });

    // 5. Additional CONFIRMED bookings on other venues to test multi-venue owner aggregation & admin topVenues (6 venues total in range -> top 5 returned)
    // owner1SeededVenueId: 600,000 VND (2 confirmed)
    await createSyntheticBooking({
      venueId: owner1SeededVenueId,
      courtId: owner1SeededCourtId,
      customerId: player1Id,
      startIso: '2099-07-10T14:00:00+07:00',
      endIso: '2099-07-10T15:00:00+07:00',
      subtotalPriceVnd: 350_000,
      discountAmountVnd: 50_000,
      totalPriceVnd: 300_000,
      status: BookingStatus.CONFIRMED,
    });
    await createSyntheticBooking({
      venueId: owner1SeededVenueId,
      courtId: owner1SeededCourtId,
      customerId: player1Id,
      startIso: '2099-07-11T14:00:00+07:00',
      endIso: '2099-07-11T15:00:00+07:00',
      subtotalPriceVnd: 300_000,
      discountAmountVnd: 0,
      totalPriceVnd: 300_000,
      status: BookingStatus.CONFIRMED,
    });

    // owner2SeededVenueId: 500,000 VND (1 confirmed)
    await createSyntheticBooking({
      venueId: owner2SeededVenueId,
      courtId: owner2SeededCourtId,
      customerId: player1Id,
      startIso: '2099-07-10T16:00:00+07:00',
      endIso: '2099-07-10T17:00:00+07:00',
      subtotalPriceVnd: 520_000,
      discountAmountVnd: 20_000,
      totalPriceVnd: 500_000,
      status: BookingStatus.CONFIRMED,
    });

    // extraApprovedVenueId: 400,000 VND (1 confirmed)
    await createSyntheticBooking({
      venueId: extraApprovedVenueId,
      courtId: extraApprovedCourtId,
      customerId: player1Id,
      startIso: '2099-07-11T16:00:00+07:00',
      endIso: '2099-07-11T17:00:00+07:00',
      subtotalPriceVnd: 400_000,
      discountAmountVnd: 0,
      totalPriceVnd: 400_000,
      status: BookingStatus.CONFIRMED,
    });

    // pendingVenueId: 250,000 VND (1 confirmed)
    await createSyntheticBooking({
      venueId: pendingVenueId,
      courtId: pendingCourtId,
      customerId: player1Id,
      startIso: '2099-07-12T16:00:00+07:00',
      endIso: '2099-07-12T17:00:00+07:00',
      subtotalPriceVnd: 250_000,
      discountAmountVnd: 0,
      totalPriceVnd: 250_000,
      status: BookingStatus.CONFIRMED,
    });

    // suspendedVenueId: 100,000 VND (1 confirmed -> 6th place, should be excluded from top 5)
    await createSyntheticBooking({
      venueId: suspendedVenueId,
      courtId: suspendedCourtId,
      customerId: player1Id,
      startIso: '2099-07-12T18:00:00+07:00',
      endIso: '2099-07-12T19:00:00+07:00',
      subtotalPriceVnd: 100_000,
      discountAmountVnd: 0,
      totalPriceVnd: 100_000,
      status: BookingStatus.CONFIRMED,
    });
  });

  afterAll(async () => {
    if (createdBookingIds.length > 0) {
      await prisma.paymentTransaction.deleteMany({
        where: { bookingId: { in: createdBookingIds } },
      });
      await prisma.booking.deleteMany({
        where: { id: { in: createdBookingIds } },
      });
    }
    if (createdVenueIds.length > 0) {
      await prisma.court.deleteMany({
        where: { venueId: { in: createdVenueIds } },
      });
      await prisma.venue.deleteMany({
        where: { id: { in: createdVenueIds } },
      });
    }
    await prisma.refreshToken.deleteMany({
      where: {
        user: {
          email: {
            in: [
              'admin@pickleslot.vn',
              'owner1@pickleslot.vn',
              'owner2@pickleslot.vn',
              'player1@pickleslot.vn',
            ],
          },
        },
        createdAt: { gte: testStartedAt },
      },
    });
    await prisma.$disconnect();
    await app.close();
  });

  describe('RBAC & Validation', () => {
    it('rejects unauthenticated requests with 401', async () => {
      await request(app.getHttpServer()).get('/api/owner/analytics').expect(401);
      await request(app.getHttpServer()).get('/api/admin/analytics').expect(401);
    });

    it('returns 403 when CUSTOMER calls /api/owner/analytics or /api/admin/analytics', async () => {
      await request(app.getHttpServer())
        .get('/api/owner/analytics')
        .set('Authorization', `Bearer ${player1Token}`)
        .expect(403);

      await request(app.getHttpServer())
        .get('/api/admin/analytics')
        .set('Authorization', `Bearer ${player1Token}`)
        .expect(403);
    });

    it('returns 403 when OWNER calls /api/admin/analytics', async () => {
      await request(app.getHttpServer())
        .get('/api/admin/analytics')
        .set('Authorization', `Bearer ${owner1Token}`)
        .expect(403);
    });

    it('[Review Focus #5] returns 403 Forbidden when owner2 passes owner1 venueId', async () => {
      await request(app.getHttpServer())
        .get('/api/owner/analytics')
        .set('Authorization', `Bearer ${owner2Token}`)
        .query({ venueId: owner1TestVenueId, from: testFrom, to: testTo })
        .expect(403);
    });

    it('returns 404 when venueId does not exist and 400 when venueId is invalid UUID', async () => {
      await request(app.getHttpServer())
        .get('/api/owner/analytics')
        .set('Authorization', `Bearer ${owner1Token}`)
        .query({ venueId: randomUUID(), from: testFrom, to: testTo })
        .expect(404);

      await request(app.getHttpServer())
        .get('/api/owner/analytics')
        .set('Authorization', `Bearer ${owner1Token}`)
        .query({ venueId: 'not-a-uuid', from: testFrom, to: testTo })
        .expect(400);
    });

    it('returns 400 for invalid YYYY-MM-DD dates or from > to on both endpoints', async () => {
      for (const endpoint of ['/api/owner/analytics', '/api/admin/analytics']) {
        const token = endpoint.includes('admin') ? adminToken : owner1Token;

        await request(app.getHttpServer())
          .get(endpoint)
          .set('Authorization', `Bearer ${token}`)
          .query({ from: '2099-02-30', to: '2099-03-01' })
          .expect(400);

        await request(app.getHttpServer())
          .get(endpoint)
          .set('Authorization', `Bearer ${token}`)
          .query({ from: 'invalid', to: testTo })
          .expect(400);

        await request(app.getHttpServer())
          .get(endpoint)
          .set('Authorization', `Bearer ${token}`)
          .query({ from: '2099-07-15', to: '2099-07-10' })
          .expect(400);

        const tooLargeRes = await request(app.getHttpServer())
          .get(endpoint)
          .set('Authorization', `Bearer ${token}`)
          .query({ from: '2025-01-01', to: '2027-01-01' })
          .expect(400);

        expect(JSON.stringify(tooLargeRes.body)).toContain('DATE_RANGE_TOO_LARGE');
      }
    });
  });

  describe('GET /api/owner/analytics', () => {
    it('aggregates ONLY CONFIRMED bookings, computes accurate utilizationPercent, and returns sorted dailyRevenue for every day in range', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/owner/analytics')
        .set('Authorization', `Bearer ${owner1Token}`)
        .query({ from: testFrom, to: testTo, venueId: owner1TestVenueId })
        .expect(200);

      expect(res.body.totalRevenueVnd).toBe(330_000); // 140_000 + 190_000
      expect(res.body.totalDiscountVnd).toBe(30_000); // 20_000 + 10_000
      expect(res.body.confirmedCount).toBe(2);
      expect(res.body.pendingCount).toBe(1);
      expect(res.body.expiredCount).toBe(1);
      expect(res.body.cancelledCount).toBe(1);

      // 120 confirmed min / (2 active courts * 960 min/day * 3 days = 5760 min) = 2.0833...% -> 2.08
      expect(res.body.utilizationPercent).toBe(2.08);

      expect(res.body.dailyRevenue).toEqual([
        { date: '2099-07-10', revenueVnd: 140_000, bookingsCount: 1 },
        { date: '2099-07-11', revenueVnd: 0, bookingsCount: 0 },
        { date: '2099-07-12', revenueVnd: 190_000, bookingsCount: 1 },
      ]);
    });

    it('aggregates across all owned venues when venueId is omitted and excludes other owners', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/owner/analytics')
        .set('Authorization', `Bearer ${owner1Token}`)
        .query({ from: testFrom, to: testTo })
        .expect(200);

      // owner1TestVenueId (330_000, 2 confirmed) + owner1SeededVenueId (600_000, 2 confirmed)
      expect(res.body.totalRevenueVnd).toBe(930_000);
      expect(res.body.totalDiscountVnd).toBe(80_000); // 30_000 + 50_000
      expect(res.body.confirmedCount).toBe(4);
      expect(res.body.utilizationPercent).toBeGreaterThan(0);
      expect(res.body.dailyRevenue).toEqual([
        { date: '2099-07-10', revenueVnd: 440_000, bookingsCount: 2 },
        { date: '2099-07-11', revenueVnd: 300_000, bookingsCount: 1 },
        { date: '2099-07-12', revenueVnd: 190_000, bookingsCount: 1 },
      ]);
    });

    it('returns utilizationPercent = 0 when selected venue has 0 active courts', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/owner/analytics')
        .set('Authorization', `Bearer ${owner1Token}`)
        .query({ from: testFrom, to: testTo, venueId: zeroCourtVenueId })
        .expect(200);

      expect(res.body.utilizationPercent).toBe(0);
      expect(res.body.totalRevenueVnd).toBe(0);
    });

    it('defaults from to 30 days ago (UTC+7) and to to today (UTC+7) when omitted', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/owner/analytics')
        .set('Authorization', `Bearer ${owner1Token}`)
        .expect(200);

      const expectedTo = toVenueLocalParts(new Date(), 'Asia/Ho_Chi_Minh').dateStr;
      const expectedFrom = toVenueLocalParts(
        new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
        'Asia/Ho_Chi_Minh',
      ).dateStr;

      expect(Array.isArray(res.body.dailyRevenue)).toBe(true);
      expect(res.body.dailyRevenue).toHaveLength(31);
      expect(res.body.dailyRevenue[0].date).toBe(expectedFrom);
      expect(res.body.dailyRevenue[30].date).toBe(expectedTo);
    });
  });

  describe('GET /api/admin/analytics', () => {
    it('returns accurate platformGmvVnd, platformDiscountVnd, venue/user counts, unresolvedLatePaymentsCount, and top 5 venues', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/admin/analytics')
        .set('Authorization', `Bearer ${adminToken}`)
        .query({ from: testFrom, to: testTo })
        .expect(200);

      // Platform CONFIRMED bookings in [2099-07-10, 2099-07-12]:
      // 330_000 + 600_000 + 500_000 + 400_000 + 250_000 + 100_000 = 2_180_000
      expect(res.body.platformGmvVnd).toBe(2_180_000);
      // Discounts: 30_000 + 50_000 + 20_000 = 100_000
      expect(res.body.platformDiscountVnd).toBe(100_000);

      expect(res.body.totalVenues).toBe(baselineVenuesTotal + 5);
      expect(res.body.approvedVenuesCount).toBe(baselineApprovedVenues + 3);
      expect(res.body.pendingVenuesCount).toBe(baselinePendingVenues + 1);
      expect(res.body.suspendedVenuesCount).toBe(baselineSuspendedVenues + 1);
      expect(res.body.totalUsers).toBe(baselineUsersTotal);
      expect(res.body.unresolvedLatePaymentsCount).toBe(
        baselineUnresolvedLatePayments + 1,
      );

      expect(Array.isArray(res.body.topVenues)).toBe(true);
      expect(res.body.topVenues).toHaveLength(5);
      expect(res.body.topVenues).toEqual([
        expect.objectContaining({
          venueId: owner1SeededVenueId,
          slug: 'thao-dien-pickleball-club',
          revenueVnd: 600_000,
          confirmedCount: 2,
        }),
        expect.objectContaining({
          venueId: owner2SeededVenueId,
          slug: 'cau-giay-smash-club',
          revenueVnd: 500_000,
          confirmedCount: 1,
        }),
        expect.objectContaining({
          venueId: extraApprovedVenueId,
          name: 'Extra Top Venue',
          revenueVnd: 400_000,
          confirmedCount: 1,
        }),
        expect.objectContaining({
          venueId: owner1TestVenueId,
          name: 'Owner1 Analytics Club',
          revenueVnd: 330_000,
          confirmedCount: 2,
        }),
        expect.objectContaining({
          venueId: pendingVenueId,
          name: 'Pending Analytics Venue',
          revenueVnd: 250_000,
          confirmedCount: 1,
        }),
      ]);
    });
  });
});
