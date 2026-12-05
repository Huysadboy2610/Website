import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  BlockReason,
  BookingStatus,
  DiscountType,
  PaymentStatus,
  PrismaClient,
  PromotionType,
  RedemptionStatus,
} from '@prisma/client';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { loadRootEnvIfNeeded } from '../src/common/env.config';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';

loadRootEnvIfNeeded();

describe('BookingsModule (e2e)', () => {
  let app: INestApplication;
  const prisma = new PrismaClient();
  const password = 'Password123!';
  const testStartedAt = new Date();

  const createdBookingIds: string[] = [];
  const createdPromotionIds: string[] = [];
  const createdBlockIds: string[] = [];

  let adminToken: string;
  let owner1Token: string;
  let owner2Token: string;
  let player1Token: string;
  let player2Token: string;

  let owner1VenueId: string;
  let owner1Court1Id: string;
  let owner1Court2Id: string;
  let owner2VenueId: string;
  let owner2Court1Id: string;
  let owner1Id: string;
  let adminId: string;

  async function loginAs(email: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email, password })
      .expect(200);
    return res.body.accessToken as string;
  }

  async function cleanupSyntheticBookings(ids: string[]): Promise<void> {
    if (ids.length === 0) {
      return;
    }

    const activeRedemptions = await prisma.promotionRedemption.findMany({
      where: {
        bookingId: { in: ids },
        status: { in: [RedemptionStatus.RESERVED, RedemptionStatus.CONSUMED] },
      },
      select: { promotionId: true },
    });

    const decrementByPromo = new Map<string, number>();
    for (const r of activeRedemptions) {
      decrementByPromo.set(
        r.promotionId,
        (decrementByPromo.get(r.promotionId) ?? 0) + 1,
      );
    }

    for (const [promotionId, count] of decrementByPromo.entries()) {
      await prisma.$executeRaw`
        UPDATE promotions
        SET used_count = GREATEST(0, used_count - ${count}), updated_at = NOW()
        WHERE id = ${promotionId}::uuid
      `;
    }

    await prisma.promotionRedemption.deleteMany({
      where: { bookingId: { in: ids } },
    });
    await prisma.paymentTransaction.deleteMany({
      where: { bookingId: { in: ids } },
    });
    await prisma.booking.deleteMany({
      where: { id: { in: ids } },
    });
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
    player2Token = await loginAs('player2@pickleslot.vn');

    const venue1 = await prisma.venue.findUniqueOrThrow({
      where: { slug: 'thao-dien-pickleball-club' },
      include: {
        courts: {
          where: { isActive: true },
          orderBy: { displayOrder: 'asc' },
        },
      },
    });
    owner1VenueId = venue1.id;
    owner1Court1Id = venue1.courts[0].id;
    owner1Court2Id = venue1.courts[1].id;

    const venue2 = await prisma.venue.findUniqueOrThrow({
      where: { slug: 'cau-giay-smash-club' },
      include: {
        courts: {
          where: { isActive: true },
          orderBy: { displayOrder: 'asc' },
        },
      },
    });
    owner2VenueId = venue2.id;
    owner2Court1Id = venue2.courts[0].id;

    const owner1 = await prisma.user.findUniqueOrThrow({
      where: { email: 'owner1@pickleslot.vn' },
      select: { id: true },
    });
    owner1Id = owner1.id;

    const admin = await prisma.user.findUniqueOrThrow({
      where: { email: 'admin@pickleslot.vn' },
      select: { id: true },
    });
    adminId = admin.id;
  });

  afterAll(async () => {
    await cleanupSyntheticBookings(createdBookingIds);

    if (createdBlockIds.length > 0) {
      await prisma.courtBlock.deleteMany({
        where: { id: { in: createdBlockIds } },
      });
    }

    if (createdPromotionIds.length > 0) {
      await prisma.promotionRedemption.deleteMany({
        where: { promotionId: { in: createdPromotionIds } },
      });
      await prisma.promotion.deleteMany({
        where: { id: { in: createdPromotionIds } },
      });
    }

    await prisma.refreshToken.deleteMany({
      where: { createdAt: { gte: testStartedAt } },
    });

    await app.close();
    await prisma.$disconnect();
  });

  it('deduplicates POST /api/bookings with the same Idempotency-Key without double-booking', async () => {
    const idempotencyKey = `idem-${randomUUID()}`;
    const payload = {
      courtId: owner1Court1Id,
      startTime: '2099-08-10T09:00:00+07:00',
      endTime: '2099-08-10T10:00:00+07:00',
      voucherCode: '',
    };

    const firstRes = await request(app.getHttpServer())
      .post('/api/bookings')
      .set('Authorization', `Bearer ${player1Token}`)
      .set('Idempotency-Key', idempotencyKey)
      .send(payload)
      .expect(201);

    createdBookingIds.push(firstRes.body.id);
    expect(firstRes.body.status).toBe(BookingStatus.PENDING_PAYMENT);
    expect(firstRes.body.code).toMatch(/^PKB-\d{6}-[A-Z0-9]{4}$/);
    expect(firstRes.body.paymentTransaction).toBeTruthy();

    const secondRes = await request(app.getHttpServer())
      .post('/api/bookings')
      .set('Authorization', `Bearer ${player1Token}`)
      .set('Idempotency-Key', idempotencyKey)
      .send(payload);

    expect([200, 201]).toContain(secondRes.status);
    expect(secondRes.body.id).toBe(firstRes.body.id);
    expect(secondRes.body.idempotent).toBe(true);

    const dbCount = await prisma.booking.count({
      where: {
        courtId: owner1Court1Id,
        startTime: new Date(payload.startTime),
        endTime: new Date(payload.endTime),
      },
    });
    expect(dbCount).toBe(1);
  });

  it('rejects booking on a blocked slot with 409 SLOT_BLOCKED and outside operating hours with 400', async () => {
    const block = await prisma.courtBlock.create({
      data: {
        courtId: owner1Court2Id,
        createdBy: owner1Id,
        reason: BlockReason.MAINTENANCE,
        note: 'Surface repair',
        startTime: new Date('2099-08-11T10:00:00+07:00'),
        endTime: new Date('2099-08-11T12:00:00+07:00'),
      },
    });
    createdBlockIds.push(block.id);

    const blockedRes = await request(app.getHttpServer())
      .post('/api/bookings')
      .set('Authorization', `Bearer ${player1Token}`)
      .send({
        courtId: owner1Court2Id,
        startTime: '2099-08-11T10:30:00+07:00',
        endTime: '2099-08-11T11:30:00+07:00',
      })
      .expect(409);

    expect(blockedRes.body.code).toBe('SLOT_BLOCKED');

    // Venue opens 06:00-22:00 Asia/Ho_Chi_Minh; 21:30-22:30 crosses closeTime
    await request(app.getHttpServer())
      .post('/api/bookings')
      .set('Authorization', `Bearer ${player1Token}`)
      .send({
        courtId: owner1Court2Id,
        startTime: '2099-08-11T21:30:00+07:00',
        endTime: '2099-08-11T22:30:00+07:00',
      })
      .expect(400);
  });

  it('allows customer to cancel PENDING_PAYMENT anytime, enforces 2h cutoff on CONFIRMED, and refunds + releases voucher when >= 2h', async () => {
    const voucherCode = `CAN${randomUUID().slice(0, 6).toUpperCase()}`;
    const now = new Date();
    const promo = await prisma.promotion.create({
      data: {
        venueId: owner1VenueId,
        createdBy: adminId,
        type: PromotionType.VOUCHER_CODE,
        code: voucherCode,
        name: 'Cancel Refund Voucher',
        discountType: DiscountType.FIXED_VND,
        discountValue: 25000,
        minBookingAmountVnd: 0,
        maxUses: 5,
        usedCount: 0,
        perUserLimit: 5,
        startsAt: new Date(now.getTime() - 60_000),
        endsAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
        isActive: true,
      },
    });
    createdPromotionIds.push(promo.id);

    // 1. Customer cancels PENDING_PAYMENT anytime
    const pendingRes = await request(app.getHttpServer())
      .post('/api/bookings')
      .set('Authorization', `Bearer ${player1Token}`)
      .send({
        courtId: owner1Court1Id,
        startTime: '2099-08-12T08:00:00+07:00',
        endTime: '2099-08-12T09:00:00+07:00',
        voucherCode,
      })
      .expect(201);
    createdBookingIds.push(pendingRes.body.id);

    const cancelPendingRes = await request(app.getHttpServer())
      .post(`/api/bookings/${pendingRes.body.id}/cancel`)
      .set('Authorization', `Bearer ${player1Token}`)
      .send({ reason: 'Changed my mind' })
      .expect(200);

    expect(cancelPendingRes.body.status).toBe(BookingStatus.CANCELLED);
    expect(cancelPendingRes.body.paymentTransaction.status).toBe(PaymentStatus.FAILED);

    const promoAfterPendingCancel = await prisma.promotion.findUniqueOrThrow({
      where: { id: promo.id },
      select: { usedCount: true },
    });
    expect(promoAfterPendingCancel.usedCount).toBe(0);

    // 2. Customer cancels CONFIRMED >= 2h before startTime -> CANCELLED + REFUNDED + voucher released
    const confirmedFarRes = await request(app.getHttpServer())
      .post('/api/bookings')
      .set('Authorization', `Bearer ${player1Token}`)
      .send({
        courtId: owner1Court1Id,
        startTime: '2099-08-12T10:00:00+07:00',
        endTime: '2099-08-12T11:00:00+07:00',
        voucherCode,
      })
      .expect(201);
    createdBookingIds.push(confirmedFarRes.body.id);

    await prisma.booking.update({
      where: { id: confirmedFarRes.body.id },
      data: { status: BookingStatus.CONFIRMED, confirmedAt: new Date() },
    });
    await prisma.paymentTransaction.update({
      where: { bookingId: confirmedFarRes.body.id },
      data: { status: PaymentStatus.SUCCEEDED, paidAt: new Date() },
    });
    await prisma.promotionRedemption.update({
      where: { bookingId: confirmedFarRes.body.id },
      data: { status: RedemptionStatus.CONSUMED },
    });

    const cancelFarRes = await request(app.getHttpServer())
      .post(`/api/bookings/${confirmedFarRes.body.id}/cancel`)
      .set('Authorization', `Bearer ${player1Token}`)
      .send({})
      .expect(200);

    expect(cancelFarRes.body.status).toBe(BookingStatus.CANCELLED);
    expect(cancelFarRes.body.paymentTransaction.status).toBe(PaymentStatus.REFUNDED);
    expect(cancelFarRes.body.paymentTransaction.refundedAt).not.toBeNull();

    const promoAfterFarCancel = await prisma.promotion.findUniqueOrThrow({
      where: { id: promo.id },
      select: { usedCount: true },
    });
    expect(promoAfterFarCancel.usedCount).toBe(0);

    // 3. Customer cancelling CONFIRMED < 2h before startTime -> 400 CANCELLATION_WINDOW_PASSED
    const nearBookingRes = await request(app.getHttpServer())
      .post('/api/bookings')
      .set('Authorization', `Bearer ${player1Token}`)
      .send({
        courtId: owner1Court1Id,
        startTime: '2099-08-12T13:00:00+07:00',
        endTime: '2099-08-12T14:00:00+07:00',
      })
      .expect(201);
    createdBookingIds.push(nearBookingRes.body.id);

    const soonStart = new Date(Date.now() + 60 * 60 * 1000); // 1 hour from now (< 2h)
    const soonEnd = new Date(soonStart.getTime() + 60 * 60 * 1000);
    await prisma.booking.update({
      where: { id: nearBookingRes.body.id },
      data: {
        status: BookingStatus.CONFIRMED,
        confirmedAt: new Date(),
        startTime: soonStart,
        endTime: soonEnd,
      },
    });
    await prisma.paymentTransaction.update({
      where: { bookingId: nearBookingRes.body.id },
      data: { status: PaymentStatus.SUCCEEDED, paidAt: new Date() },
    });

    const cutoffRes = await request(app.getHttpServer())
      .post(`/api/bookings/${nearBookingRes.body.id}/cancel`)
      .set('Authorization', `Bearer ${player1Token}`)
      .send({ reason: 'Too late' })
      .expect(400);

    expect(cutoffRes.body.code).toBe('CANCELLATION_WINDOW_PASSED');
  });

  it('[Review Focus #5] enforces strict cross-user & cross-owner authorization and owner/admin cancel reason', async () => {
    // Player 1 books on Owner 1's venue (Court 2 to avoid colliding with test 3's active CONFIRMED booking on Court 1)
    const bookingRes = await request(app.getHttpServer())
      .post('/api/bookings')
      .set('Authorization', `Bearer ${player1Token}`)
      .send({
        courtId: owner1Court2Id,
        startTime: '2099-08-13T10:00:00+07:00',
        endTime: '2099-08-13T11:00:00+07:00',
      })
      .expect(201);
    const bookingId = bookingRes.body.id as string;
    createdBookingIds.push(bookingId);

    // Move to CONFIRMED with startTime < 2h from now
    const soonStart = new Date(Date.now() + 45 * 60 * 1000);
    const soonEnd = new Date(soonStart.getTime() + 60 * 60 * 1000);
    await prisma.booking.update({
      where: { id: bookingId },
      data: {
        status: BookingStatus.CONFIRMED,
        confirmedAt: new Date(),
        startTime: soonStart,
        endTime: soonEnd,
      },
    });
    await prisma.paymentTransaction.update({
      where: { bookingId },
      data: { status: PaymentStatus.SUCCEEDED, paidAt: new Date() },
    });

    // Player 2 reading Player 1's booking -> 403
    await request(app.getHttpServer())
      .get(`/api/bookings/${bookingId}`)
      .set('Authorization', `Bearer ${player2Token}`)
      .expect(403);

    // Player 2 cancelling Player 1's booking -> 403
    await request(app.getHttpServer())
      .post(`/api/bookings/${bookingId}/cancel`)
      .set('Authorization', `Bearer ${player2Token}`)
      .send({ reason: 'Hijack' })
      .expect(403);

    // Owner 2 reading Owner 1's venue booking -> 403
    await request(app.getHttpServer())
      .get(`/api/bookings/${bookingId}`)
      .set('Authorization', `Bearer ${owner2Token}`)
      .expect(403);

    // Owner 2 cancelling Owner 1's venue booking -> 403
    await request(app.getHttpServer())
      .post(`/api/bookings/${bookingId}/cancel`)
      .set('Authorization', `Bearer ${owner2Token}`)
      .send({ reason: 'Wrong owner' })
      .expect(403);

    // Player 1 and Owner 1 and Admin can read the booking -> 200
    await request(app.getHttpServer())
      .get(`/api/bookings/${bookingId}`)
      .set('Authorization', `Bearer ${player1Token}`)
      .expect(200);
    await request(app.getHttpServer())
      .get(`/api/bookings/${bookingId}`)
      .set('Authorization', `Bearer ${owner1Token}`)
      .expect(200);
    await request(app.getHttpServer())
      .get(`/api/bookings/${bookingId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    // Owner 1 cancelling without reason -> 400
    await request(app.getHttpServer())
      .post(`/api/bookings/${bookingId}/cancel`)
      .set('Authorization', `Bearer ${owner1Token}`)
      .send({ reason: '   ' })
      .expect(400);

    // Owner 1 cancelling CONFIRMED < 2h on own venue WITH reason -> 200 (bypasses 2h cutoff)
    const ownerCancelRes = await request(app.getHttpServer())
      .post(`/api/bookings/${bookingId}/cancel`)
      .set('Authorization', `Bearer ${owner1Token}`)
      .send({ reason: 'Sudden power outage on Court 1' })
      .expect(200);

    expect(ownerCancelRes.body.status).toBe(BookingStatus.CANCELLED);
    expect(ownerCancelRes.body.cancelReason).toBe('Sudden power outage on Court 1');
    expect(ownerCancelRes.body.paymentTransaction.status).toBe(PaymentStatus.REFUNDED);

    // Listing endpoints: /bookings/me, /owner/bookings, /admin/bookings
    const meRes = await request(app.getHttpServer())
      .get('/api/bookings/me')
      .set('Authorization', `Bearer ${player1Token}`)
      .expect(200);
    expect(Array.isArray(meRes.body)).toBe(true);
    expect(meRes.body.some((b: { id: string }) => b.id === bookingId)).toBe(true);

    const owner1ListRes = await request(app.getHttpServer())
      .get('/api/owner/bookings')
      .set('Authorization', `Bearer ${owner1Token}`)
      .expect(200);
    expect(owner1ListRes.body.some((b: { id: string }) => b.id === bookingId)).toBe(true);

    // Owner 2 must NOT see Owner 1's bookings
    const owner2ListRes = await request(app.getHttpServer())
      .get('/api/owner/bookings')
      .set('Authorization', `Bearer ${owner2Token}`)
      .expect(200);
    expect(owner2ListRes.body.some((b: { id: string }) => b.id === bookingId)).toBe(false);

    // Customer cannot access /owner/bookings or /admin/bookings
    await request(app.getHttpServer())
      .get('/api/owner/bookings')
      .set('Authorization', `Bearer ${player1Token}`)
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/admin/bookings')
      .set('Authorization', `Bearer ${owner1Token}`)
      .expect(403);

    // Admin can list all bookings and cancel with reason
    const adminBookingRes = await request(app.getHttpServer())
      .post('/api/bookings')
      .set('Authorization', `Bearer ${player2Token}`)
      .send({
        courtId: owner2Court1Id,
        startTime: '2099-08-14T10:00:00+07:00',
        endTime: '2099-08-14T11:00:00+07:00',
      })
      .expect(201);
    createdBookingIds.push(adminBookingRes.body.id);

    const adminListRes = await request(app.getHttpServer())
      .get(`/api/admin/bookings?venueId=${owner2VenueId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(
      adminListRes.body.some((b: { id: string }) => b.id === adminBookingRes.body.id),
    ).toBe(true);

    // Admin cancel without reason -> 400
    await request(app.getHttpServer())
      .post(`/api/bookings/${adminBookingRes.body.id}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({})
      .expect(400);

    // Admin cancel with reason -> 200
    const adminCancelRes = await request(app.getHttpServer())
      .post(`/api/bookings/${adminBookingRes.body.id}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Admin moderation' })
      .expect(200);
    expect(adminCancelRes.body.status).toBe(BookingStatus.CANCELLED);
    expect(adminCancelRes.body.cancelReason).toBe('Admin moderation');
  });
});
