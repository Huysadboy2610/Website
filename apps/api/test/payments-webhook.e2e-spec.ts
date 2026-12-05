import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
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
import { BookingEngineService } from '../src/modules/bookings/booking-engine.service';
import { signWebhookPayload } from '../src/modules/payments/hmac-signer';

loadRootEnvIfNeeded();

describe('PaymentsModule & HMAC Webhook Receiver (e2e)', () => {
  let app: INestApplication;
  const prisma = new PrismaClient();
  const password = 'Password123!';
  const testStartedAt = new Date();

  const createdBookingIds: string[] = [];
  const createdPromotionIds: string[] = [];
  const createdEventIds: string[] = [];

  let webhookSecret: string;
  let adminToken: string;
  let owner1Token: string;
  let owner2Token: string;
  let player1Token: string;
  let player2Token: string;

  let adminId: string;
  let owner1VenueId: string;
  let owner1Court1Id: string;
  let owner1Court2Id: string;

  async function loginAs(email: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email, password })
      .expect(200);
    return res.body.accessToken as string;
  }

  function signRequest(
    payload: Record<string, unknown>,
    options?: { timestampSec?: number; secret?: string },
  ): { raw: string; signature: string; timestamp: string } {
    const timestampSec = options?.timestampSec ?? Math.floor(Date.now() / 1000);
    const raw = JSON.stringify(payload);
    const signature = signWebhookPayload(
      raw,
      timestampSec,
      options?.secret ?? webhookSecret,
    );
    return {
      raw,
      signature,
      timestamp: String(timestampSec),
    };
  }

  async function createVoucher(codePrefix: string, maxUses = 10) {
    const code = `${codePrefix}${randomUUID().slice(0, 6).toUpperCase()}`;
    const now = new Date();
    const promo = await prisma.promotion.create({
      data: {
        venueId: owner1VenueId,
        createdBy: adminId,
        type: PromotionType.VOUCHER_CODE,
        code,
        name: `Test Voucher ${code}`,
        discountType: DiscountType.FIXED_VND,
        discountValue: 20_000,
        minBookingAmountVnd: 0,
        maxUses,
        usedCount: 0,
        perUserLimit: 10,
        startsAt: new Date(now.getTime() - 60_000),
        endsAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
        isActive: true,
      },
    });
    createdPromotionIds.push(promo.id);
    return promo;
  }

  async function createBooking(params: {
    token: string;
    courtId: string;
    startTime: string;
    endTime: string;
    voucherCode?: string;
  }) {
    const res = await request(app.getHttpServer())
      .post('/api/bookings')
      .set('Authorization', `Bearer ${params.token}`)
      .send({
        courtId: params.courtId,
        startTime: params.startTime,
        endTime: params.endTime,
        voucherCode: params.voucherCode,
      })
      .expect(201);
    createdBookingIds.push(res.body.id as string);
    return res.body as {
      id: string;
      code: string;
      status: BookingStatus;
      totalPriceVnd: number;
      paymentTransaction: {
        id: string;
        paymentCode: string;
        amountVnd: number;
        status: PaymentStatus;
      };
    };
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

    webhookSecret =
      process.env.WEBHOOK_SECRET || 'change-me-webhook-hmac-secret';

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

    const admin = await prisma.user.findUniqueOrThrow({
      where: { email: 'admin@pickleslot.vn' },
      select: { id: true },
    });
    adminId = admin.id;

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
  });

  afterAll(async () => {
    if (createdEventIds.length > 0) {
      await prisma.webhookEvent.deleteMany({
        where: { providerEventId: { in: createdEventIds } },
      });
    }
    await prisma.webhookEvent.deleteMany({
      where: { processedAt: { gte: testStartedAt } },
    });

    await cleanupSyntheticBookings(createdBookingIds);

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

    if (app) {
      await app.close();
    }
    await prisma.$disconnect();
  });

  it('[Review Focus #4] rejects invalid HMAC, tampered JSON body, and stale timestamp (>300s) with 401', async () => {
    const payload = {
      eventId: `evt-invalid-${randomUUID()}`,
      paymentCode: 'PAY-999999-DOESNOTEXIST',
      status: 'SUCCEEDED',
      amountVnd: 150_000,
    };
    const nowSec = Math.floor(Date.now() / 1000);

    // 1. Invalid HMAC signature
    const badSigReq = signRequest(payload, {
      timestampSec: nowSec,
      secret: 'wrong-secret',
    });
    const badSigRes = await request(app.getHttpServer())
      .post('/api/webhooks/mock-payment')
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Signature', badSigReq.signature)
      .set('X-Webhook-Timestamp', badSigReq.timestamp)
      .send(badSigReq.raw)
      .expect(401);
    expect(badSigRes.body.code).toBe('INVALID_WEBHOOK_SIGNATURE');

    // 2. Tampered JSON body (signed original payload, sent modified body)
    const validSigReq = signRequest(payload, { timestampSec: nowSec });
    const tamperedBody = JSON.stringify({ ...payload, amountVnd: 1 });
    const tamperedRes = await request(app.getHttpServer())
      .post('/api/webhooks/mock-payment')
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Signature', validSigReq.signature)
      .set('X-Webhook-Timestamp', validSigReq.timestamp)
      .send(tamperedBody)
      .expect(401);
    expect(tamperedRes.body.code).toBe('INVALID_WEBHOOK_SIGNATURE');

    // 3. Stale timestamp (> 300s old)
    const staleReq = signRequest(payload, { timestampSec: nowSec - 305 });
    const staleRes = await request(app.getHttpServer())
      .post('/api/webhooks/mock-payment')
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Signature', staleReq.signature)
      .set('X-Webhook-Timestamp', staleReq.timestamp)
      .send(staleReq.raw)
      .expect(401);
    expect(staleRes.body.code).toBe('INVALID_WEBHOOK_SIGNATURE');
  });

  it('serves GET /api/mock-payments/:paymentCode and confirms booking + consumes promotion on valid SUCCEEDED webhook', async () => {
    const promo = await createVoucher('PAYOK');
    const booking = await createBooking({
      token: player1Token,
      courtId: owner1Court1Id,
      startTime: '2099-09-10T08:00:00+07:00',
      endTime: '2099-09-10T09:00:00+07:00',
      voucherCode: promo.code ?? undefined,
    });

    const paymentCode = booking.paymentTransaction.paymentCode;

    // Fetch mock payment info
    const infoRes = await request(app.getHttpServer())
      .get(`/api/mock-payments/${paymentCode}`)
      .expect(200);
    expect(infoRes.body.paymentCode).toBe(paymentCode);
    expect(infoRes.body.booking.id).toBe(booking.id);
    expect(infoRes.body.court.id).toBe(owner1Court1Id);
    expect(infoRes.body.venue.id).toBe(owner1VenueId);
    expect(infoRes.body.promotion?.code).toBe(promo.code);
    expect(infoRes.body.expiresAt).toBeTruthy();
    expect(infoRes.body.now).toBeTruthy();

    await request(app.getHttpServer())
      .get('/api/mock-payments/PAY-000000-NOTFOUND')
      .expect(404);

    // Deliver signed SUCCEEDED webhook
    const eventId = `evt-ok-${randomUUID()}`;
    createdEventIds.push(eventId);
    const signed = signRequest({
      eventId,
      paymentCode,
      status: 'SUCCEEDED',
      amountVnd: booking.totalPriceVnd,
    });

    const webhookRes = await request(app.getHttpServer())
      .post('/api/webhooks/mock-payment')
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Signature', signed.signature)
      .set('X-Webhook-Timestamp', signed.timestamp)
      .send(signed.raw)
      .expect(200);

    expect(webhookRes.body.ok).toBe(true);
    expect(webhookRes.body.idempotent).toBe(false);
    expect(webhookRes.body.resultStatus).toBe('CONFIRMED');
    expect(webhookRes.body.bookingStatus).toBe(BookingStatus.CONFIRMED);
    expect(webhookRes.body.paymentStatus).toBe(PaymentStatus.SUCCEEDED);

    const dbBooking = await prisma.booking.findUniqueOrThrow({
      where: { id: booking.id },
      include: { paymentTransaction: true, promotionRedemption: true },
    });
    expect(dbBooking.status).toBe(BookingStatus.CONFIRMED);
    expect(dbBooking.confirmedAt).not.toBeNull();
    expect(dbBooking.paymentTransaction?.status).toBe(PaymentStatus.SUCCEEDED);
    expect(dbBooking.paymentTransaction?.paidAt).not.toBeNull();
    expect(dbBooking.promotionRedemption?.status).toBe(
      RedemptionStatus.CONSUMED,
    );
  });

  it('handles 5-way concurrent duplicate eventId idempotency race cleanly', async () => {
    const booking = await createBooking({
      token: player1Token,
      courtId: owner1Court1Id,
      startTime: '2099-09-10T10:00:00+07:00',
      endTime: '2099-09-10T11:00:00+07:00',
    });

    const eventId = `evt-race5-${randomUUID()}`;
    createdEventIds.push(eventId);
    const signed = signRequest({
      eventId,
      paymentCode: booking.paymentTransaction.paymentCode,
      status: 'SUCCEEDED',
      amountVnd: booking.totalPriceVnd,
    });

    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        request(app.getHttpServer())
          .post('/api/webhooks/mock-payment')
          .set('Content-Type', 'application/json')
          .set('X-Webhook-Signature', signed.signature)
          .set('X-Webhook-Timestamp', signed.timestamp)
          .send(signed.raw),
      ),
    );

    for (const res of responses) {
      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);
    }

    const processed = responses.filter((r) => r.body.idempotent === false);
    const duplicates = responses.filter((r) => r.body.idempotent === true);
    expect(processed).toHaveLength(1);
    expect(duplicates).toHaveLength(4);

    const eventRows = await prisma.webhookEvent.count({
      where: { providerEventId: eventId },
    });
    expect(eventRows).toBe(1);

    const dbBooking = await prisma.booking.findUniqueOrThrow({
      where: { id: booking.id },
      include: { paymentTransaction: true },
    });
    expect(dbBooking.status).toBe(BookingStatus.CONFIRMED);
    expect(dbBooking.paymentTransaction?.status).toBe(PaymentStatus.SUCCEEDED);
  });

  it('cancels booking immediately on FAILED webhook, releases voucher quota, and frees slot for re-booking', async () => {
    const promo = await createVoucher('PAYFAIL');
    const slot = {
      courtId: owner1Court1Id,
      startTime: '2099-09-10T13:00:00+07:00',
      endTime: '2099-09-10T14:00:00+07:00',
    };

    const booking = await createBooking({
      token: player1Token,
      ...slot,
      voucherCode: promo.code ?? undefined,
    });

    const promoDuringHold = await prisma.promotion.findUniqueOrThrow({
      where: { id: promo.id },
      select: { usedCount: true },
    });
    expect(promoDuringHold.usedCount).toBe(1);

    const eventId = `evt-fail-${randomUUID()}`;
    createdEventIds.push(eventId);
    const signed = signRequest({
      eventId,
      paymentCode: booking.paymentTransaction.paymentCode,
      status: 'FAILED',
      amountVnd: booking.totalPriceVnd,
    });

    const res = await request(app.getHttpServer())
      .post('/api/webhooks/mock-payment')
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Signature', signed.signature)
      .set('X-Webhook-Timestamp', signed.timestamp)
      .send(signed.raw)
      .expect(200);

    expect(res.body.ok).toBe(true);
    expect(res.body.idempotent).toBe(false);
    expect(res.body.resultStatus).toBe('CANCELLED_PAYMENT_FAILED');
    expect(res.body.bookingStatus).toBe(BookingStatus.CANCELLED);
    expect(res.body.paymentStatus).toBe(PaymentStatus.FAILED);

    const dbBooking = await prisma.booking.findUniqueOrThrow({
      where: { id: booking.id },
      include: { paymentTransaction: true, promotionRedemption: true },
    });
    expect(dbBooking.status).toBe(BookingStatus.CANCELLED);
    expect(dbBooking.cancelReason).toBe('PAYMENT_FAILED');
    expect(dbBooking.cancelledAt).not.toBeNull();
    expect(dbBooking.paymentTransaction?.status).toBe(PaymentStatus.FAILED);
    expect(dbBooking.promotionRedemption?.status).toBe(
      RedemptionStatus.RELEASED,
    );

    const promoAfterFail = await prisma.promotion.findUniqueOrThrow({
      where: { id: promo.id },
      select: { usedCount: true },
    });
    expect(promoAfterFail.usedCount).toBe(0);

    // Slot is immediately free for re-booking by another customer
    const rebooked = await createBooking({
      token: player2Token,
      ...slot,
    });
    expect(rebooked.status).toBe(BookingStatus.PENDING_PAYMENT);
  });

  it('[Review Focus #3] handles late SUCCEEDED on EXPIRED -> LATE_PAYMENT_NEEDS_REFUND without re-decrementing quota, and out-of-order FAILED after CONFIRMED -> IGNORED_TERMINAL_STATE', async () => {
    // Part A: Late SUCCEEDED on an already-EXPIRED booking
    const promo = await createVoucher('LATEPAY');
    const expiredBooking = await createBooking({
      token: player1Token,
      courtId: owner1Court2Id,
      startTime: '2099-09-11T08:00:00+07:00',
      endTime: '2099-09-11T09:00:00+07:00',
      voucherCode: promo.code ?? undefined,
    });

    // Simulate clean expiration (as BookingExpirationWorker/Sweeper does)
    await prisma.$transaction(async (tx) => {
      await tx.booking.update({
        where: { id: expiredBooking.id },
        data: {
          status: BookingStatus.EXPIRED,
          cancelReason: 'PAYMENT_TIMEOUT',
          cancelledAt: new Date(),
          expiresAt: new Date(Date.now() - 60_000),
        },
      });
      await tx.paymentTransaction.update({
        where: { bookingId: expiredBooking.id },
        data: { status: PaymentStatus.FAILED },
      });
      await tx.promotionRedemption.update({
        where: { bookingId: expiredBooking.id },
        data: { status: RedemptionStatus.RELEASED, releasedAt: new Date() },
      });
      await tx.promotion.update({
        where: { id: promo.id },
        data: { usedCount: { decrement: 1 } },
      });
    });

    const lateEventId = `evt-late-${randomUUID()}`;
    createdEventIds.push(lateEventId);
    const lateSigned = signRequest({
      eventId: lateEventId,
      paymentCode: expiredBooking.paymentTransaction.paymentCode,
      status: 'SUCCEEDED',
      amountVnd: expiredBooking.totalPriceVnd,
    });

    const lateRes = await request(app.getHttpServer())
      .post('/api/webhooks/mock-payment')
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Signature', lateSigned.signature)
      .set('X-Webhook-Timestamp', lateSigned.timestamp)
      .send(lateSigned.raw)
      .expect(200);

    expect(lateRes.body.ok).toBe(true);
    expect(lateRes.body.idempotent).toBe(false);
    expect(lateRes.body.resultStatus).toBe('LATE_PAYMENT_NEEDS_REFUND');
    expect(lateRes.body.bookingStatus).toBe(BookingStatus.EXPIRED);
    expect(lateRes.body.paymentStatus).toBe(
      PaymentStatus.LATE_PAYMENT_NEEDS_REFUND,
    );

    const dbExpiredBooking = await prisma.booking.findUniqueOrThrow({
      where: { id: expiredBooking.id },
      include: { paymentTransaction: true },
    });
    expect(dbExpiredBooking.status).toBe(BookingStatus.EXPIRED);
    expect(dbExpiredBooking.paymentTransaction?.status).toBe(
      PaymentStatus.LATE_PAYMENT_NEEDS_REFUND,
    );
    expect(dbExpiredBooking.paymentTransaction?.paidAt).not.toBeNull();

    const promoAfterLate = await prisma.promotion.findUniqueOrThrow({
      where: { id: promo.id },
      select: { usedCount: true },
    });
    expect(promoAfterLate.usedCount).toBe(0);

    // Part B: Out-of-order FAILED webhook after booking is already CONFIRMED
    const confirmedBooking = await createBooking({
      token: player2Token,
      courtId: owner1Court2Id,
      startTime: '2099-09-11T10:00:00+07:00',
      endTime: '2099-09-11T11:00:00+07:00',
    });

    const confirmEvtId = `evt-confirm-${randomUUID()}`;
    createdEventIds.push(confirmEvtId);
    const confirmSigned = signRequest({
      eventId: confirmEvtId,
      paymentCode: confirmedBooking.paymentTransaction.paymentCode,
      status: 'SUCCEEDED',
      amountVnd: confirmedBooking.totalPriceVnd,
    });
    await request(app.getHttpServer())
      .post('/api/webhooks/mock-payment')
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Signature', confirmSigned.signature)
      .set('X-Webhook-Timestamp', confirmSigned.timestamp)
      .send(confirmSigned.raw)
      .expect(200);

    const outOfOrderFailEvtId = `evt-ooo-fail-${randomUUID()}`;
    createdEventIds.push(outOfOrderFailEvtId);
    const oooSigned = signRequest({
      eventId: outOfOrderFailEvtId,
      paymentCode: confirmedBooking.paymentTransaction.paymentCode,
      status: 'FAILED',
      amountVnd: confirmedBooking.totalPriceVnd,
    });

    const oooRes = await request(app.getHttpServer())
      .post('/api/webhooks/mock-payment')
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Signature', oooSigned.signature)
      .set('X-Webhook-Timestamp', oooSigned.timestamp)
      .send(oooSigned.raw)
      .expect(200);

    expect(oooRes.body.ok).toBe(true);
    expect(oooRes.body.idempotent).toBe(false);
    expect(oooRes.body.resultStatus).toBe('IGNORED_TERMINAL_STATE');
    expect(oooRes.body.bookingStatus).toBe(BookingStatus.CONFIRMED);
    expect(oooRes.body.paymentStatus).toBe(PaymentStatus.SUCCEEDED);

    const dbConfirmed = await prisma.booking.findUniqueOrThrow({
      where: { id: confirmedBooking.id },
      include: { paymentTransaction: true },
    });
    expect(dbConfirmed.status).toBe(BookingStatus.CONFIRMED);
    expect(dbConfirmed.paymentTransaction?.status).toBe(PaymentStatus.SUCCEEDED);

    // Part C: Second SUCCEEDED with a different eventId on already-CONFIRMED -> IGNORED_ALREADY_CONFIRMED
    const dupSucceededEvtId = `evt-dup-conf-${randomUUID()}`;
    createdEventIds.push(dupSucceededEvtId);
    const dupSucceededSigned = signRequest({
      eventId: dupSucceededEvtId,
      paymentCode: confirmedBooking.paymentTransaction.paymentCode,
      status: 'SUCCEEDED',
      amountVnd: confirmedBooking.totalPriceVnd,
    });
    const dupSucceededRes = await request(app.getHttpServer())
      .post('/api/webhooks/mock-payment')
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Signature', dupSucceededSigned.signature)
      .set('X-Webhook-Timestamp', dupSucceededSigned.timestamp)
      .send(dupSucceededSigned.raw)
      .expect(200);
    expect(dupSucceededRes.body.resultStatus).toBe('IGNORED_ALREADY_CONFIRMED');
    expect(dupSucceededRes.body.bookingStatus).toBe(BookingStatus.CONFIRMED);

    // Part D: Late SUCCEEDED arriving while booking is still PENDING_PAYMENT in DB but expiresAt <= now
    const racePromo = await createVoucher('RACEXP');
    const stalePendingBooking = await createBooking({
      token: player1Token,
      courtId: owner1Court2Id,
      startTime: '2099-09-11T13:00:00+07:00',
      endTime: '2099-09-11T14:00:00+07:00',
      voucherCode: racePromo.code ?? undefined,
    });

    // Move expiresAt into the past WITHOUT running sweeper yet
    await prisma.booking.update({
      where: { id: stalePendingBooking.id },
      data: { expiresAt: new Date(Date.now() - 30_000) },
    });

    const raceLateEvtId = `evt-race-late-${randomUUID()}`;
    createdEventIds.push(raceLateEvtId);
    const raceLateSigned = signRequest({
      eventId: raceLateEvtId,
      paymentCode: stalePendingBooking.paymentTransaction.paymentCode,
      status: 'SUCCEEDED',
      amountVnd: stalePendingBooking.totalPriceVnd,
    });

    const raceLateRes = await request(app.getHttpServer())
      .post('/api/webhooks/mock-payment')
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Signature', raceLateSigned.signature)
      .set('X-Webhook-Timestamp', raceLateSigned.timestamp)
      .send(raceLateSigned.raw)
      .expect(200);

    expect(raceLateRes.body.resultStatus).toBe('LATE_PAYMENT_NEEDS_REFUND');
    expect(raceLateRes.body.bookingStatus).toBe(BookingStatus.EXPIRED);
    expect(raceLateRes.body.paymentStatus).toBe(
      PaymentStatus.LATE_PAYMENT_NEEDS_REFUND,
    );

    const dbStale = await prisma.booking.findUniqueOrThrow({
      where: { id: stalePendingBooking.id },
      include: { paymentTransaction: true, promotionRedemption: true },
    });
    expect(dbStale.status).toBe(BookingStatus.EXPIRED);
    expect(dbStale.cancelReason).toBe('PAYMENT_TIMEOUT');
    expect(dbStale.paymentTransaction?.status).toBe(
      PaymentStatus.LATE_PAYMENT_NEEDS_REFUND,
    );
    expect(dbStale.promotionRedemption?.status).toBe(RedemptionStatus.RELEASED);

    const racePromoAfter = await prisma.promotion.findUniqueOrThrow({
      where: { id: racePromo.id },
      select: { usedCount: true },
    });
    expect(racePromoAfter.usedCount).toBe(0);

    // Part E: AMOUNT_MISMATCH returns 400 and records audit status without confirming booking
    const mismatchBooking = await createBooking({
      token: player2Token,
      courtId: owner1Court2Id,
      startTime: '2099-09-11T15:00:00+07:00',
      endTime: '2099-09-11T16:00:00+07:00',
    });
    const mismatchEvtId = `evt-mismatch-${randomUUID()}`;
    createdEventIds.push(mismatchEvtId);
    const mismatchSigned = signRequest({
      eventId: mismatchEvtId,
      paymentCode: mismatchBooking.paymentTransaction.paymentCode,
      status: 'SUCCEEDED',
      amountVnd: mismatchBooking.totalPriceVnd - 1_000,
    });
    const mismatchRes = await request(app.getHttpServer())
      .post('/api/webhooks/mock-payment')
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Signature', mismatchSigned.signature)
      .set('X-Webhook-Timestamp', mismatchSigned.timestamp)
      .send(mismatchSigned.raw)
      .expect(400);
    expect(mismatchRes.body.code).toBe('AMOUNT_MISMATCH');

    const mismatchEvent = await prisma.webhookEvent.findUniqueOrThrow({
      where: { providerEventId: mismatchEvtId },
    });
    expect(mismatchEvent.resultStatus).toBe('AMOUNT_MISMATCH');
  });

  it('supports POST /api/mock-payments/:paymentCode/simulate with DUPLICATE_X3 returning 1 processed + 2 idempotent attempts', async () => {
    const booking = await createBooking({
      token: player1Token,
      courtId: owner1Court2Id,
      startTime: '2099-09-12T08:00:00+07:00',
      endTime: '2099-09-12T09:00:00+07:00',
    });

    const simRes = await request(app.getHttpServer())
      .post(
        `/api/mock-payments/${booking.paymentTransaction.paymentCode}/simulate`,
      )
      .send({ outcome: 'DUPLICATE_X3' })
      .expect(200);

    expect(Array.isArray(simRes.body.attempts)).toBe(true);
    expect(simRes.body.attempts).toHaveLength(3);

    const attempts = simRes.body.attempts as Array<{
      ok: boolean;
      idempotent: boolean;
      eventId?: string;
    }>;
    expect(attempts.filter((a) => a.idempotent === false)).toHaveLength(1);
    expect(attempts.filter((a) => a.idempotent === true)).toHaveLength(2);

    const dbBooking = await prisma.booking.findUniqueOrThrow({
      where: { id: booking.id },
      include: { paymentTransaction: true },
    });
    expect(dbBooking.status).toBe(BookingStatus.CONFIRMED);
    expect(dbBooking.paymentTransaction?.status).toBe(PaymentStatus.SUCCEEDED);
  });

  it('allows Admin to refund LATE_PAYMENT_NEEDS_REFUND (200), denies Owner refund (403), and scopes Owner read-only alerts strictly to own venues', async () => {
    // Create a booking on Owner 1's venue and trigger a late payment
    const booking = await createBooking({
      token: player1Token,
      courtId: owner1Court2Id,
      startTime: '2099-09-12T10:00:00+07:00',
      endTime: '2099-09-12T11:00:00+07:00',
    });

    // Expire booking via past expiresAt so late webhook triggers LATE_PAYMENT_NEEDS_REFUND directly
    await prisma.booking.update({
      where: { id: booking.id },
      data: {
        status: BookingStatus.EXPIRED,
        cancelReason: 'PAYMENT_TIMEOUT',
        cancelledAt: new Date(),
        expiresAt: new Date(Date.now() - 120_000),
      },
    });
    await prisma.paymentTransaction.update({
      where: { bookingId: booking.id },
      data: { status: PaymentStatus.FAILED },
    });

    const lateEventId = `evt-recon-${randomUUID()}`;
    createdEventIds.push(lateEventId);
    const lateSigned = signRequest({
      eventId: lateEventId,
      paymentCode: booking.paymentTransaction.paymentCode,
      status: 'SUCCEEDED',
      amountVnd: booking.totalPriceVnd,
    });
    await request(app.getHttpServer())
      .post('/api/webhooks/mock-payment')
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Signature', lateSigned.signature)
      .set('X-Webhook-Timestamp', lateSigned.timestamp)
      .send(lateSigned.raw)
      .expect(200);

    const txId = booking.paymentTransaction.id;

    // Owner 1 sees the alert for their own venue (read-only)
    const owner1Alerts = await request(app.getHttpServer())
      .get('/api/owner/late-payment-alerts')
      .set('Authorization', `Bearer ${owner1Token}`)
      .expect(200);
    expect(Array.isArray(owner1Alerts.body)).toBe(true);
    expect(
      owner1Alerts.body.some((item: { id: string }) => item.id === txId),
    ).toBe(true);

    // Owner 2 must NOT see Owner 1's late-payment alert
    const owner2Alerts = await request(app.getHttpServer())
      .get('/api/owner/late-payment-alerts')
      .set('Authorization', `Bearer ${owner2Token}`)
      .expect(200);
    expect(
      owner2Alerts.body.some((item: { id: string }) => item.id === txId),
    ).toBe(false);

    // Customer cannot read owner alerts or admin reconciliation
    await request(app.getHttpServer())
      .get('/api/owner/late-payment-alerts')
      .set('Authorization', `Bearer ${player1Token}`)
      .expect(403);

    // Owner cannot access admin reconciliation or refund
    await request(app.getHttpServer())
      .get('/api/admin/reconciliation')
      .set('Authorization', `Bearer ${owner1Token}`)
      .expect(403);

    await request(app.getHttpServer())
      .post(`/api/admin/reconciliation/${txId}/refund`)
      .set('Authorization', `Bearer ${owner1Token}`)
      .expect(403);

    // Admin sees it in GET /api/admin/reconciliation?status=LATE_PAYMENT_NEEDS_REFUND
    const adminList = await request(app.getHttpServer())
      .get('/api/admin/reconciliation?status=LATE_PAYMENT_NEEDS_REFUND')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(
      adminList.body.some((item: { id: string }) => item.id === txId),
    ).toBe(true);

    // Admin marks LATE_PAYMENT_NEEDS_REFUND -> REFUNDED (200)
    const refundRes = await request(app.getHttpServer())
      .post(`/api/admin/reconciliation/${txId}/refund`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(refundRes.body.id).toBe(txId);
    expect(refundRes.body.status).toBe(PaymentStatus.REFUNDED);
    expect(refundRes.body.refundedAt).not.toBeNull();

    // Trying to refund again returns 400
    await request(app.getHttpServer())
      .post(`/api/admin/reconciliation/${txId}/refund`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(400);

    // Sending a new-eventId SUCCEEDED webhook after Admin refund must NOT regress REFUNDED -> LATE_PAYMENT_NEEDS_REFUND
    const postRefundEvtId = `evt-post-refund-${randomUUID()}`;
    createdEventIds.push(postRefundEvtId);
    const postRefundSigned = signRequest({
      eventId: postRefundEvtId,
      paymentCode: booking.paymentTransaction.paymentCode,
      status: 'SUCCEEDED',
      amountVnd: booking.totalPriceVnd,
    });
    const postRefundRes = await request(app.getHttpServer())
      .post('/api/webhooks/mock-payment')
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Signature', postRefundSigned.signature)
      .set('X-Webhook-Timestamp', postRefundSigned.timestamp)
      .send(postRefundSigned.raw)
      .expect(200);

    expect(postRefundRes.body.ok).toBe(true);
    expect(postRefundRes.body.idempotent).toBe(false);
    expect(postRefundRes.body.resultStatus).toBe('IGNORED_ALREADY_REFUNDED');
    expect(postRefundRes.body.bookingStatus).toBe(BookingStatus.EXPIRED);
    expect(postRefundRes.body.paymentStatus).toBe(PaymentStatus.REFUNDED);

    const dbTxAfterPostRefund = await prisma.paymentTransaction.findUniqueOrThrow({
      where: { id: txId },
    });
    expect(dbTxAfterPostRefund.status).toBe(PaymentStatus.REFUNDED);

    const postRefundEvent = await prisma.webhookEvent.findUniqueOrThrow({
      where: { providerEventId: postRefundEvtId },
    });
    expect(postRefundEvent.resultStatus).toBe('IGNORED_ALREADY_REFUNDED');
  });

  it('serializes concurrent expireBooking() vs SUCCEEDED webhook near expires_at and never returns stale PENDING paymentStatus', async () => {
    const bookingEngine = app.get(BookingEngineService);

    // Part A: Concurrent expireBooking(id) vs signed SUCCEEDED webhook at/past expires_at
    const raceBooking = await createBooking({
      token: player1Token,
      courtId: owner1Court2Id,
      startTime: '2099-09-12T13:00:00+07:00',
      endTime: '2099-09-12T14:00:00+07:00',
    });

    await prisma.booking.update({
      where: { id: raceBooking.id },
      data: { expiresAt: new Date(Date.now() - 500) },
    });

    const raceEvtId = `evt-expire-race-${randomUUID()}`;
    createdEventIds.push(raceEvtId);
    const raceSigned = signRequest({
      eventId: raceEvtId,
      paymentCode: raceBooking.paymentTransaction.paymentCode,
      status: 'SUCCEEDED',
      amountVnd: raceBooking.totalPriceVnd,
    });

    const [expiredResult, webhookRes] = await Promise.all([
      bookingEngine.expireBooking(raceBooking.id),
      request(app.getHttpServer())
        .post('/api/webhooks/mock-payment')
        .set('Content-Type', 'application/json')
        .set('X-Webhook-Signature', raceSigned.signature)
        .set('X-Webhook-Timestamp', raceSigned.timestamp)
        .send(raceSigned.raw),
    ]);

    expect(typeof expiredResult).toBe('boolean');
    expect(webhookRes.status).toBe(200);
    expect(webhookRes.body.ok).toBe(true);
    expect(webhookRes.body.bookingStatus).toBe(BookingStatus.EXPIRED);
    expect(webhookRes.body.paymentStatus).toBe(
      PaymentStatus.LATE_PAYMENT_NEEDS_REFUND,
    );
    expect(webhookRes.body.paymentStatus).not.toBe(PaymentStatus.PENDING);
    expect(webhookRes.body.resultStatus).toBe('LATE_PAYMENT_NEEDS_REFUND');

    const dbRaceBooking = await prisma.booking.findUniqueOrThrow({
      where: { id: raceBooking.id },
      include: { paymentTransaction: true },
    });
    expect(dbRaceBooking.status).toBe(BookingStatus.EXPIRED);
    expect(dbRaceBooking.paymentTransaction?.status).toBe(
      PaymentStatus.LATE_PAYMENT_NEEDS_REFUND,
    );

    // Second new-eventId SUCCEEDED while already LATE_PAYMENT_NEEDS_REFUND -> IGNORED_ALREADY_LATE_PAYMENT
    const dupLateEvtId = `evt-dup-late-${randomUUID()}`;
    createdEventIds.push(dupLateEvtId);
    const dupLateSigned = signRequest({
      eventId: dupLateEvtId,
      paymentCode: raceBooking.paymentTransaction.paymentCode,
      status: 'SUCCEEDED',
      amountVnd: raceBooking.totalPriceVnd,
    });
    const dupLateRes = await request(app.getHttpServer())
      .post('/api/webhooks/mock-payment')
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Signature', dupLateSigned.signature)
      .set('X-Webhook-Timestamp', dupLateSigned.timestamp)
      .send(dupLateSigned.raw)
      .expect(200);
    expect(dupLateRes.body.resultStatus).toBe('IGNORED_ALREADY_LATE_PAYMENT');
    expect(dupLateRes.body.paymentStatus).toBe(
      PaymentStatus.LATE_PAYMENT_NEEDS_REFUND,
    );

    // Part B: Concurrent distinct-eventId SUCCEEDED vs FAILED on active PENDING_PAYMENT
    const dualBooking = await createBooking({
      token: player2Token,
      courtId: owner1Court2Id,
      startTime: '2099-09-12T15:00:00+07:00',
      endTime: '2099-09-12T16:00:00+07:00',
    });

    const succEvtId = `evt-dual-ok-${randomUUID()}`;
    const failEvtId = `evt-dual-fail-${randomUUID()}`;
    createdEventIds.push(succEvtId, failEvtId);

    const succSigned = signRequest({
      eventId: succEvtId,
      paymentCode: dualBooking.paymentTransaction.paymentCode,
      status: 'SUCCEEDED',
      amountVnd: dualBooking.totalPriceVnd,
    });
    const failSigned = signRequest({
      eventId: failEvtId,
      paymentCode: dualBooking.paymentTransaction.paymentCode,
      status: 'FAILED',
      amountVnd: dualBooking.totalPriceVnd,
    });

    const [succRes, failRes] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/webhooks/mock-payment')
        .set('Content-Type', 'application/json')
        .set('X-Webhook-Signature', succSigned.signature)
        .set('X-Webhook-Timestamp', succSigned.timestamp)
        .send(succSigned.raw),
      request(app.getHttpServer())
        .post('/api/webhooks/mock-payment')
        .set('Content-Type', 'application/json')
        .set('X-Webhook-Signature', failSigned.signature)
        .set('X-Webhook-Timestamp', failSigned.timestamp)
        .send(failSigned.raw),
    ]);

    expect(succRes.status).toBe(200);
    expect(failRes.status).toBe(200);
    // Neither concurrent webhook may ever observe a stale PENDING paymentStatus
    expect(succRes.body.paymentStatus).not.toBe(PaymentStatus.PENDING);
    expect(failRes.body.paymentStatus).not.toBe(PaymentStatus.PENDING);

    const dbDual = await prisma.booking.findUniqueOrThrow({
      where: { id: dualBooking.id },
      include: { paymentTransaction: true },
    });

    if (dbDual.status === BookingStatus.CONFIRMED) {
      expect(dbDual.paymentTransaction?.status).toBe(PaymentStatus.SUCCEEDED);
      expect(succRes.body.resultStatus).toBe('CONFIRMED');
      expect(failRes.body.resultStatus).toBe('IGNORED_TERMINAL_STATE');
      expect(failRes.body.paymentStatus).toBe(PaymentStatus.SUCCEEDED);
    } else {
      expect(dbDual.status).toBe(BookingStatus.CANCELLED);
      expect(dbDual.paymentTransaction?.status).toBe(
        PaymentStatus.LATE_PAYMENT_NEEDS_REFUND,
      );
      expect(failRes.body.resultStatus).toBe('CANCELLED_PAYMENT_FAILED');
      expect(succRes.body.resultStatus).toBe('LATE_PAYMENT_NEEDS_REFUND');
      expect(succRes.body.paymentStatus).toBe(
        PaymentStatus.LATE_PAYMENT_NEEDS_REFUND,
      );
    }
  });
});
