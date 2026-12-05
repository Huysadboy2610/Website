import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  BookingStatus,
  DiscountType,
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
import { PromotionsService } from '../src/modules/promotions/promotions.service';

loadRootEnvIfNeeded();

describe('PromotionsModule (e2e)', () => {
  let app: INestApplication;
  let promotionsService: PromotionsService;
  const prisma = new PrismaClient();
  const runId = Date.now();
  const testStartedAt = new Date();
  const password = 'Password123!';

  const createdPromotionIds: string[] = [];
  const createdBookingIds: string[] = [];

  let adminToken: string;
  let owner1Token: string;
  let owner2Token: string;
  let player1Token: string;
  let player2Token: string;

  let owner1VenueId: string;
  let owner1CourtId: string;
  let owner2VenueId: string;
  let player1Id: string;
  let player2Id: string;

  async function loginAs(email: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email, password })
      .expect(200);
    return res.body.accessToken as string;
  }

  function isoOffset(offsetMs: number): string {
    return new Date(Date.now() + offsetMs).toISOString();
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

    promotionsService = app.get(PromotionsService);

    adminToken = await loginAs('admin@pickleslot.vn');
    owner1Token = await loginAs('owner1@pickleslot.vn');
    owner2Token = await loginAs('owner2@pickleslot.vn');
    player1Token = await loginAs('player1@pickleslot.vn');
    player2Token = await loginAs('player2@pickleslot.vn');

    const venue1 = await prisma.venue.findUniqueOrThrow({
      where: { slug: 'thao-dien-pickleball-club' },
      include: { courts: { take: 1, orderBy: { displayOrder: 'asc' } } },
    });
    owner1VenueId = venue1.id;
    owner1CourtId = venue1.courts[0].id;

    const venue2 = await prisma.venue.findUniqueOrThrow({
      where: { slug: 'cau-giay-smash-club' },
      select: { id: true },
    });
    owner2VenueId = venue2.id;

    const p1 = await prisma.user.findUniqueOrThrow({
      where: { email: 'player1@pickleslot.vn' },
      select: { id: true },
    });
    player1Id = p1.id;

    const p2 = await prisma.user.findUniqueOrThrow({
      where: { email: 'player2@pickleslot.vn' },
      select: { id: true },
    });
    player2Id = p2.id;
  });

  afterAll(async () => {
    if (createdBookingIds.length > 0) {
      await prisma.promotionRedemption.deleteMany({
        where: { bookingId: { in: createdBookingIds } },
      });
      await prisma.booking.deleteMany({
        where: { id: { in: createdBookingIds } },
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
      where: {
        user: {
          email: {
            in: [
              'admin@pickleslot.vn',
              'owner1@pickleslot.vn',
              'owner2@pickleslot.vn',
              'player1@pickleslot.vn',
              'player2@pickleslot.vn',
            ],
          },
        },
        createdAt: { gte: testStartedAt },
      },
    });
    await prisma.$disconnect();
    if (app) {
      await app.close();
    }
  });

  describe('Admin & Owner CRUD and Ownership Enforcement', () => {
    let adminCampaignId: string;
    let adminVoucherId: string;
    let owner1PromoId: string;

    const adminVoucherCode = `ADM${String(runId).slice(-6)}`;
    const ownerVoucherCode = `OWN${String(runId).slice(-6)}`;

    it('allows ADMIN to create platform-wide AUTO_CAMPAIGN and VOUCHER_CODE and rejects non-ADMIN', async () => {
      // Non-admin blocked from admin endpoints
      await request(app.getHttpServer())
        .get('/api/admin/promotions')
        .set('Authorization', `Bearer ${owner1Token}`)
        .expect(403);

      await request(app.getHttpServer())
        .post('/api/admin/promotions')
        .set('Authorization', `Bearer ${player1Token}`)
        .send({
          type: PromotionType.AUTO_CAMPAIGN,
          name: 'Blocked Campaign',
          discountType: DiscountType.FIXED_VND,
          discountValue: 10_000,
          startsAt: isoOffset(-60_000),
          endsAt: isoOffset(3_600_000),
        })
        .expect(403);

      // Admin creates platform-wide AUTO_CAMPAIGN (venueId defaults to null)
      const campRes = await request(app.getHttpServer())
        .post('/api/admin/promotions')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          type: PromotionType.AUTO_CAMPAIGN,
          name: `E2E Platform Flash ${runId}`,
          description: 'Synthetic platform campaign',
          discountType: DiscountType.FIXED_VND,
          discountValue: 15_000,
          minBookingAmountVnd: 100_000,
          startsAt: isoOffset(-60_000),
          endsAt: isoOffset(3_600_000),
          isActive: true,
        })
        .expect(201);

      adminCampaignId = campRes.body.id;
      createdPromotionIds.push(adminCampaignId);
      expect(campRes.body.venueId).toBeNull();
      expect(campRes.body.type).toBe(PromotionType.AUTO_CAMPAIGN);

      // Admin creates platform-wide VOUCHER_CODE
      const voucherRes = await request(app.getHttpServer())
        .post('/api/admin/promotions')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          venueId: null,
          type: PromotionType.VOUCHER_CODE,
          code: adminVoucherCode.toLowerCase(),
          name: `E2E Admin Voucher ${runId}`,
          discountType: DiscountType.FIXED_VND,
          discountValue: 35_000,
          minBookingAmountVnd: 150_000,
          maxUses: 5,
          perUserLimit: 1,
          startsAt: isoOffset(-60_000),
          endsAt: isoOffset(3_600_000),
        })
        .expect(201);

      adminVoucherId = voucherRes.body.id;
      createdPromotionIds.push(adminVoucherId);
      expect(voucherRes.body.venueId).toBeNull();
      expect(voucherRes.body.code).toBe(adminVoucherCode);

      // Admin can list and PATCH
      const listRes = await request(app.getHttpServer())
        .get('/api/admin/promotions')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(listRes.body.some((p: { id: string }) => p.id === adminCampaignId)).toBe(true);

      const patchRes = await request(app.getHttpServer())
        .patch(`/api/admin/promotions/${adminCampaignId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ isActive: false, name: `E2E Platform Flash Updated ${runId}` })
        .expect(200);
      expect(patchRes.body.isActive).toBe(false);
      expect(patchRes.body.name).toBe(`E2E Platform Flash Updated ${runId}`);
    });

    it('rejects duplicate case-insensitive voucher codes with 409 PROMOTION_CODE_EXISTS', async () => {
      // Conflicts with seeded PICKLE50
      const resSeeded = await request(app.getHttpServer())
        .post('/api/admin/promotions')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          type: PromotionType.VOUCHER_CODE,
          code: 'pickle50',
          name: 'Duplicate Seeded Voucher',
          discountType: DiscountType.FIXED_VND,
          discountValue: 20_000,
          startsAt: isoOffset(-60_000),
          endsAt: isoOffset(3_600_000),
        })
        .expect(409);

      expect(resSeeded.body.code).toBe('PROMOTION_CODE_EXISTS');

      // Conflicts with admin-created voucher
      const resCreated = await request(app.getHttpServer())
        .post('/api/owner/promotions')
        .set('Authorization', `Bearer ${owner1Token}`)
        .send({
          venueId: owner1VenueId,
          type: PromotionType.VOUCHER_CODE,
          code: adminVoucherCode.toLowerCase(),
          name: 'Duplicate Owner Voucher',
          discountType: DiscountType.FIXED_VND,
          discountValue: 20_000,
          startsAt: isoOffset(-60_000),
          endsAt: isoOffset(3_600_000),
        })
        .expect(409);

      expect(resCreated.body.code).toBe('PROMOTION_CODE_EXISTS');
    });

    it('allows OWNER to manage promotions for own venue and blocks cross-owner & platform-wide attempts with 403', async () => {
      // owner1 creates venue-scoped promotion on owner1VenueId
      const ownerCreateRes = await request(app.getHttpServer())
        .post('/api/owner/promotions')
        .set('Authorization', `Bearer ${owner1Token}`)
        .send({
          venueId: owner1VenueId,
          type: PromotionType.VOUCHER_CODE,
          code: ownerVoucherCode,
          name: `Owner1 Venue Voucher ${runId}`,
          discountType: DiscountType.FIXED_VND,
          discountValue: 30_000,
          minBookingAmountVnd: 100_000,
          maxUses: 10,
          perUserLimit: 1,
          startsAt: isoOffset(-60_000),
          endsAt: isoOffset(3_600_000),
        })
        .expect(201);

      owner1PromoId = ownerCreateRes.body.id;
      createdPromotionIds.push(owner1PromoId);
      expect(ownerCreateRes.body.venueId).toBe(owner1VenueId);

      // owner1 can list and PATCH own promotion
      const owner1List = await request(app.getHttpServer())
        .get('/api/owner/promotions')
        .set('Authorization', `Bearer ${owner1Token}`)
        .expect(200);
      expect(owner1List.body.some((p: { id: string }) => p.id === owner1PromoId)).toBe(true);

      const owner1Patch = await request(app.getHttpServer())
        .patch(`/api/owner/promotions/${owner1PromoId}`)
        .set('Authorization', `Bearer ${owner1Token}`)
        .send({ name: `Owner1 Venue Voucher Edited ${runId}` })
        .expect(200);
      expect(owner1Patch.body.name).toBe(`Owner1 Venue Voucher Edited ${runId}`);

      // [Review Focus #5] owner2 attempting to create a platform-wide (venueId = null) promotion -> 403
      await request(app.getHttpServer())
        .post('/api/owner/promotions')
        .set('Authorization', `Bearer ${owner2Token}`)
        .send({
          venueId: null,
          type: PromotionType.AUTO_CAMPAIGN,
          name: 'Illegal Platform Promo By Owner2',
          discountType: DiscountType.FIXED_VND,
          discountValue: 10_000,
          startsAt: isoOffset(-60_000),
          endsAt: isoOffset(3_600_000),
        })
        .expect(403);

      // owner2 omitting venueId -> 403
      await request(app.getHttpServer())
        .post('/api/owner/promotions')
        .set('Authorization', `Bearer ${owner2Token}`)
        .send({
          type: PromotionType.AUTO_CAMPAIGN,
          name: 'Illegal Missing Venue Promo By Owner2',
          discountType: DiscountType.FIXED_VND,
          discountValue: 10_000,
          startsAt: isoOffset(-60_000),
          endsAt: isoOffset(3_600_000),
        })
        .expect(403);

      // [Review Focus #5] owner2 attempting to create a promotion for owner1's venue -> 403
      await request(app.getHttpServer())
        .post('/api/owner/promotions')
        .set('Authorization', `Bearer ${owner2Token}`)
        .send({
          venueId: owner1VenueId,
          type: PromotionType.AUTO_CAMPAIGN,
          name: 'Illegal Cross-Owner Promo',
          discountType: DiscountType.FIXED_VND,
          discountValue: 10_000,
          startsAt: isoOffset(-60_000),
          endsAt: isoOffset(3_600_000),
        })
        .expect(403);

      // [Review Focus #5] owner2 attempting to PATCH owner1's promotion -> 403
      await request(app.getHttpServer())
        .patch(`/api/owner/promotions/${owner1PromoId}`)
        .set('Authorization', `Bearer ${owner2Token}`)
        .send({ isActive: false })
        .expect(403);

      // owner2 attempting to PATCH platform-wide admin promotion -> 403
      await request(app.getHttpServer())
        .patch(`/api/owner/promotions/${adminVoucherId}`)
        .set('Authorization', `Bearer ${owner2Token}`)
        .send({ isActive: false })
        .expect(403);

      // owner2 listing does not expose owner1's promotion
      const owner2List = await request(app.getHttpServer())
        .get('/api/owner/promotions')
        .set('Authorization', `Bearer ${owner2Token}`)
        .expect(200);
      expect(owner2List.body.some((p: { id: string }) => p.id === owner1PromoId)).toBe(false);
    });
  });

  describe('Public Active & Preview Endpoints', () => {
    let venueAutoCampaignId: string;
    let expiredVoucherCode: string;
    let minAmountVoucherCode: string;
    let exhaustedVoucherCode: string;
    let venueScopedVoucherCode: string;

    beforeAll(async () => {
      expiredVoucherCode = `EXP${String(runId).slice(-6)}`;
      minAmountVoucherCode = `MIN${String(runId).slice(-6)}`;
      exhaustedVoucherCode = `EXH${String(runId).slice(-6)}`;
      venueScopedVoucherCode = `VEN${String(runId).slice(-6)}`;

      // Create a venue-specific AUTO_CAMPAIGN for owner1VenueId that beats seeded 15% max 40k
      const campRes = await request(app.getHttpServer())
        .post('/api/owner/promotions')
        .set('Authorization', `Bearer ${owner1Token}`)
        .send({
          venueId: owner1VenueId,
          type: PromotionType.AUTO_CAMPAIGN,
          name: `Thao Dien Flash -60k ${runId}`,
          discountType: DiscountType.FIXED_VND,
          discountValue: 60_000,
          minBookingAmountVnd: 150_000,
          startsAt: isoOffset(-60_000),
          endsAt: isoOffset(3_600_000),
        })
        .expect(201);
      venueAutoCampaignId = campRes.body.id;
      createdPromotionIds.push(venueAutoCampaignId);

      // Expired voucher
      const expRes = await request(app.getHttpServer())
        .post('/api/admin/promotions')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          type: PromotionType.VOUCHER_CODE,
          code: expiredVoucherCode,
          name: 'Expired Voucher',
          discountType: DiscountType.FIXED_VND,
          discountValue: 25_000,
          startsAt: isoOffset(-7_200_000),
          endsAt: isoOffset(-3_600_000),
        })
        .expect(201);
      createdPromotionIds.push(expRes.body.id);

      // High minimum booking amount voucher
      const minRes = await request(app.getHttpServer())
        .post('/api/admin/promotions')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          type: PromotionType.VOUCHER_CODE,
          code: minAmountVoucherCode,
          name: 'High Min Voucher',
          discountType: DiscountType.FIXED_VND,
          discountValue: 50_000,
          minBookingAmountVnd: 500_000,
          startsAt: isoOffset(-60_000),
          endsAt: isoOffset(3_600_000),
        })
        .expect(201);
      createdPromotionIds.push(minRes.body.id);

      // Exhausted voucher (maxUses = 1, usedCount = 1)
      const exhRes = await request(app.getHttpServer())
        .post('/api/admin/promotions')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          type: PromotionType.VOUCHER_CODE,
          code: exhaustedVoucherCode,
          name: 'Exhausted Voucher',
          discountType: DiscountType.FIXED_VND,
          discountValue: 20_000,
          maxUses: 1,
          startsAt: isoOffset(-60_000),
          endsAt: isoOffset(3_600_000),
        })
        .expect(201);
      createdPromotionIds.push(exhRes.body.id);
      await prisma.promotion.update({
        where: { id: exhRes.body.id },
        data: { usedCount: 1 },
      });

      // Venue-scoped voucher only valid at owner1VenueId
      const venRes = await request(app.getHttpServer())
        .post('/api/owner/promotions')
        .set('Authorization', `Bearer ${owner1Token}`)
        .send({
          venueId: owner1VenueId,
          type: PromotionType.VOUCHER_CODE,
          code: venueScopedVoucherCode,
          name: 'Venue1 Only Voucher',
          discountType: DiscountType.FIXED_VND,
          discountValue: 25_000,
          startsAt: isoOffset(-60_000),
          endsAt: isoOffset(3_600_000),
        })
        .expect(201);
      createdPromotionIds.push(venRes.body.id);
    });

    it('lists active AUTO_CAMPAIGN promotions via GET /api/promotions/active with optional venueId filter', async () => {
      const resOwner1 = await request(app.getHttpServer())
        .get('/api/promotions/active')
        .query({ venueId: owner1VenueId })
        .expect(200);

      expect(Array.isArray(resOwner1.body)).toBe(true);
      expect(resOwner1.body.every((p: { type: string }) => p.type === PromotionType.AUTO_CAMPAIGN)).toBe(true);
      expect(resOwner1.body.some((p: { id: string }) => p.id === venueAutoCampaignId)).toBe(true);

      const resOwner2 = await request(app.getHttpServer())
        .get('/api/promotions/active')
        .query({ venueId: owner2VenueId })
        .expect(200);
      expect(resOwner2.body.some((p: { id: string }) => p.id === venueAutoCampaignId)).toBe(false);
    });

    it('previews valid voucher PICKLE50, treats empty voucherCode as absent, and selects best AUTO_CAMPAIGN', async () => {
      // Valid voucher PICKLE50 (case-insensitive): 20% of 300,000 = 60,000 -> capped at 50,000
      const voucherRes = await request(app.getHttpServer())
        .post('/api/promotions/preview')
        .send({
          venueId: owner1VenueId,
          subtotalVnd: 300_000,
          voucherCode: '  pickle50  ',
        })
        .expect(200);

      expect(voucherRes.body.subtotalVnd).toBe(300_000);
      expect(voucherRes.body.discountAmountVnd).toBe(50_000);
      expect(voucherRes.body.totalPriceVnd).toBe(250_000);
      expect(voucherRes.body.appliedPromotion).toMatchObject({
        code: 'PICKLE50',
        type: PromotionType.VOUCHER_CODE,
        discountAmountVnd: 50_000,
      });

      // Empty voucherCode "" treated as absent -> selects best AUTO_CAMPAIGN (60k venue campaign beats seeded 15% max 40k)
      const emptyCodeRes = await request(app.getHttpServer())
        .post('/api/promotions/preview')
        .send({
          venueId: owner1VenueId,
          subtotalVnd: 300_000,
          voucherCode: '   ',
        })
        .expect(200);

      expect(emptyCodeRes.body.discountAmountVnd).toBe(60_000);
      expect(emptyCodeRes.body.totalPriceVnd).toBe(240_000);
      expect(emptyCodeRes.body.appliedPromotion).toMatchObject({
        id: venueAutoCampaignId,
        code: null,
        type: PromotionType.AUTO_CAMPAIGN,
        discountAmountVnd: 60_000,
      });

      // On owner2VenueId with no voucherCode -> seeded platform-wide AUTO_CAMPAIGN (15% of 200k = 30k)
      const platformAutoRes = await request(app.getHttpServer())
        .post('/api/promotions/preview')
        .send({
          venueId: owner2VenueId,
          subtotalVnd: 200_000,
          voucherCode: '',
        })
        .expect(200);

      expect(platformAutoRes.body.discountAmountVnd).toBe(30_000);
      expect(platformAutoRes.body.totalPriceVnd).toBe(170_000);
      expect(platformAutoRes.body.appliedPromotion?.type).toBe(PromotionType.AUTO_CAMPAIGN);
    });

    it('rejects invalid, expired, wrong-venue, under-minimum, and exhausted voucher codes with exact error codes', async () => {
      // Unknown code
      const unknownRes = await request(app.getHttpServer())
        .post('/api/promotions/preview')
        .send({
          venueId: owner1VenueId,
          subtotalVnd: 200_000,
          voucherCode: 'DOESNOTEXIST99',
        })
        .expect(400);
      expect(unknownRes.body.code).toBe('PROMOTION_INVALID');

      // Expired code
      const expRes = await request(app.getHttpServer())
        .post('/api/promotions/preview')
        .send({
          venueId: owner1VenueId,
          subtotalVnd: 200_000,
          voucherCode: expiredVoucherCode,
        })
        .expect(400);
      expect(expRes.body.code).toBe('PROMOTION_INVALID');

      // Under minimum booking amount
      const minRes = await request(app.getHttpServer())
        .post('/api/promotions/preview')
        .send({
          venueId: owner1VenueId,
          subtotalVnd: 200_000,
          voucherCode: minAmountVoucherCode,
        })
        .expect(400);
      expect(minRes.body.code).toBe('PROMOTION_INVALID');

      // Wrong venue
      const wrongVenueRes = await request(app.getHttpServer())
        .post('/api/promotions/preview')
        .send({
          venueId: owner2VenueId,
          subtotalVnd: 200_000,
          voucherCode: venueScopedVoucherCode,
        })
        .expect(400);
      expect(wrongVenueRes.body.code).toBe('PROMOTION_INVALID');

      // Exhausted
      const exhRes = await request(app.getHttpServer())
        .post('/api/promotions/preview')
        .send({
          venueId: owner1VenueId,
          subtotalVnd: 200_000,
          voucherCode: exhaustedVoucherCode,
        })
        .expect(409);
      expect(exhRes.body.code).toBe('PROMOTION_EXHAUSTED');
    });
  });

  describe('Transactional Reserve, Consume, and Idempotent Release', () => {
    it('reserves, consumes, enforces perUserLimit, and releases strictly once when called twice', async () => {
      const txVoucherCode = `TXV${String(runId).slice(-6)}`;
      const createRes = await request(app.getHttpServer())
        .post('/api/admin/promotions')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          type: PromotionType.VOUCHER_CODE,
          code: txVoucherCode,
          name: `Transactional Voucher ${runId}`,
          discountType: DiscountType.FIXED_VND,
          discountValue: 40_000,
          minBookingAmountVnd: 100_000,
          maxUses: 2,
          perUserLimit: 1,
          startsAt: isoOffset(-60_000),
          endsAt: isoOffset(3_600_000),
        })
        .expect(201);

      const promoId: string = createRes.body.id;
      createdPromotionIds.push(promoId);

      // Reserve inside transaction and create booking + RESERVED redemption
      const startTime = new Date(Date.now() + 24 * 60 * 60 * 1000);
      const endTime = new Date(startTime.getTime() + 60 * 60 * 1000);

      const bookingId = await prisma.$transaction(async (tx) => {
        const reserved = await promotionsService.reservePromotionInTx(tx, {
          venueId: owner1VenueId,
          customerId: player1Id,
          subtotalVnd: 200_000,
          voucherCode: txVoucherCode.toLowerCase(),
        });

        expect(reserved).toMatchObject({
          promotionId: promoId,
          code: txVoucherCode,
          type: PromotionType.VOUCHER_CODE,
          discountAmountVnd: 40_000,
        });

        const booking = await tx.booking.create({
          data: {
            code: `E2E-PROMO-${runId}`,
            courtId: owner1CourtId,
            venueId: owner1VenueId,
            customerId: player1Id,
            startTime,
            endTime,
            subtotalPriceVnd: 200_000,
            discountAmountVnd: reserved!.discountAmountVnd,
            totalPriceVnd: 160_000,
            appliedPromotionId: reserved!.promotionId,
            priceBreakdown: [],
            status: BookingStatus.PENDING_PAYMENT,
            expiresAt: new Date(Date.now() + 600_000),
          },
        });

        await tx.promotionRedemption.create({
          data: {
            promotionId: reserved!.promotionId,
            bookingId: booking.id,
            customerId: player1Id,
            discountAmountVnd: reserved!.discountAmountVnd,
            status: RedemptionStatus.RESERVED,
          },
        });

        return booking.id;
      });
      createdBookingIds.push(bookingId);

      // Verify usedCount incremented to 1
      const afterReserve = await prisma.promotion.findUniqueOrThrow({
        where: { id: promoId },
      });
      expect(afterReserve.usedCount).toBe(1);

      // Preview as player1 should now fail with 409 PROMOTION_USER_LIMIT_REACHED
      const limitPreviewRes = await request(app.getHttpServer())
        .post('/api/promotions/preview')
        .set('Authorization', `Bearer ${player1Token}`)
        .send({
          venueId: owner1VenueId,
          subtotalVnd: 200_000,
          voucherCode: txVoucherCode,
        })
        .expect(409);
      expect(limitPreviewRes.body.code).toBe('PROMOTION_USER_LIMIT_REACHED');

      // Second reservation in tx for player1 should fail with PROMOTION_USER_LIMIT_REACHED
      await expect(
        prisma.$transaction((tx) =>
          promotionsService.reservePromotionInTx(tx, {
            venueId: owner1VenueId,
            customerId: player1Id,
            subtotalVnd: 200_000,
            voucherCode: txVoucherCode,
          }),
        ),
      ).rejects.toMatchObject({
        status: 409,
        response: { code: 'PROMOTION_USER_LIMIT_REACHED' },
      });

      // Preview as player2 should still succeed
      await request(app.getHttpServer())
        .post('/api/promotions/preview')
        .set('Authorization', `Bearer ${player2Token}`)
        .send({
          venueId: owner1VenueId,
          subtotalVnd: 200_000,
          voucherCode: txVoucherCode,
        })
        .expect(200);

      // Consume redemption
      await prisma.$transaction(async (tx) => {
        await promotionsService.consumePromotionInTx(tx, bookingId);
      });
      const consumedRedemption = await prisma.promotionRedemption.findUniqueOrThrow({
        where: { bookingId },
      });
      expect(consumedRedemption.status).toBe(RedemptionStatus.CONSUMED);

      // Release twice for the same bookingId -> decrements used_count strictly once!
      const firstRelease = await prisma.$transaction((tx) =>
        promotionsService.releasePromotionInTx(tx, bookingId),
      );
      expect(firstRelease).toBe(true);

      const secondRelease = await prisma.$transaction((tx) =>
        promotionsService.releasePromotionInTx(tx, bookingId),
      );
      expect(secondRelease).toBe(false);

      const afterDoubleRelease = await prisma.promotion.findUniqueOrThrow({
        where: { id: promoId },
      });
      expect(afterDoubleRelease.usedCount).toBe(0);

      const releasedRedemption = await prisma.promotionRedemption.findUniqueOrThrow({
        where: { bookingId },
      });
      expect(releasedRedemption.status).toBe(RedemptionStatus.RELEASED);
      expect(releasedRedemption.releasedAt).not.toBeNull();
    });

    it('reserves best AUTO_CAMPAIGN in Path B and skips exhausted/per-user-limited campaigns without blocking booking', async () => {
      // Create a high-discount AUTO_CAMPAIGN on owner1VenueId with maxUses = 1, perUserLimit = 1
      const autoCampRes = await request(app.getHttpServer())
        .post('/api/owner/promotions')
        .set('Authorization', `Bearer ${owner1Token}`)
        .send({
          venueId: owner1VenueId,
          type: PromotionType.AUTO_CAMPAIGN,
          name: `Tx Auto Flash -80k ${runId}`,
          discountType: DiscountType.FIXED_VND,
          discountValue: 80_000,
          minBookingAmountVnd: 100_000,
          maxUses: 1,
          perUserLimit: 1,
          startsAt: isoOffset(-60_000),
          endsAt: isoOffset(3_600_000),
        })
        .expect(201);

      const autoCampId: string = autoCampRes.body.id;
      createdPromotionIds.push(autoCampId);

      // First reservation with empty voucherCode "" picks the 80k auto campaign and increments used_count
      const reserved1 = await prisma.$transaction((tx) =>
        promotionsService.reservePromotionInTx(tx, {
          venueId: owner1VenueId,
          customerId: player1Id,
          subtotalVnd: 200_000,
          voucherCode: '',
        }),
      );

      expect(reserved1).toMatchObject({
        promotionId: autoCampId,
        code: null,
        type: PromotionType.AUTO_CAMPAIGN,
        discountAmountVnd: 80_000,
      });

      const afterFirst = await prisma.promotion.findUniqueOrThrow({
        where: { id: autoCampId },
      });
      expect(afterFirst.usedCount).toBe(1);

      // Second reservation now sees autoCampId exhausted (usedCount === maxUses === 1):
      // must NOT throw, instead falls back to next eligible AUTO_CAMPAIGN (or null).
      // Run inside a rolled-back transaction so we don't mutate seeded campaign usedCount!
      const fallbackResult = await prisma.$transaction(async (tx) => {
        const res = await promotionsService.reservePromotionInTx(tx, {
          venueId: owner1VenueId,
          customerId: player2Id,
          subtotalVnd: 200_000,
          voucherCode: null,
        });
        expect(res?.promotionId).not.toBe(autoCampId);
        // Roll back side effects on fallback campaign
        if (res) {
          await tx.promotion.update({
            where: { id: res.promotionId },
            data: { usedCount: { decrement: 1 } },
          });
        }
        return res;
      });
      expect(fallbackResult).not.toBeNull();

      // Also verify perUserLimit skipping for AUTO_CAMPAIGN when maxUses still has capacity
      const perUserAutoRes = await request(app.getHttpServer())
        .post('/api/owner/promotions')
        .set('Authorization', `Bearer ${owner1Token}`)
        .send({
          venueId: owner1VenueId,
          type: PromotionType.AUTO_CAMPAIGN,
          name: `Tx Auto PerUser -90k ${runId}`,
          discountType: DiscountType.FIXED_VND,
          discountValue: 90_000,
          minBookingAmountVnd: 100_000,
          maxUses: 5,
          perUserLimit: 1,
          startsAt: isoOffset(-60_000),
          endsAt: isoOffset(3_600_000),
        })
        .expect(201);

      const perUserAutoId: string = perUserAutoRes.body.id;
      createdPromotionIds.push(perUserAutoId);

      const autoStartTime = new Date(Date.now() + 48 * 60 * 60 * 1000);
      const autoEndTime = new Date(autoStartTime.getTime() + 60 * 60 * 1000);

      const autoBookingId = await prisma.$transaction(async (tx) => {
        const reserved = await promotionsService.reservePromotionInTx(tx, {
          venueId: owner1VenueId,
          customerId: player1Id,
          subtotalVnd: 200_000,
          voucherCode: undefined,
        });
        expect(reserved?.promotionId).toBe(perUserAutoId);

        const booking = await tx.booking.create({
          data: {
            code: `E2E-AUTO-${runId}`,
            courtId: owner1CourtId,
            venueId: owner1VenueId,
            customerId: player1Id,
            startTime: autoStartTime,
            endTime: autoEndTime,
            subtotalPriceVnd: 200_000,
            discountAmountVnd: reserved!.discountAmountVnd,
            totalPriceVnd: 110_000,
            appliedPromotionId: reserved!.promotionId,
            priceBreakdown: [],
            status: BookingStatus.PENDING_PAYMENT,
            expiresAt: new Date(Date.now() + 600_000),
          },
        });

        await tx.promotionRedemption.create({
          data: {
            promotionId: reserved!.promotionId,
            bookingId: booking.id,
            customerId: player1Id,
            discountAmountVnd: reserved!.discountAmountVnd,
            status: RedemptionStatus.RESERVED,
          },
        });

        return booking.id;
      });
      createdBookingIds.push(autoBookingId);

      // player1 has now reached perUserLimit=1 on perUserAutoId:
      // preview and reservePromotionInTx must skip perUserAutoId without throwing
      const previewSkipRes = await request(app.getHttpServer())
        .post('/api/promotions/preview')
        .set('Authorization', `Bearer ${player1Token}`)
        .send({
          venueId: owner1VenueId,
          subtotalVnd: 200_000,
        })
        .expect(200);
      expect(previewSkipRes.body.appliedPromotion?.id).not.toBe(perUserAutoId);

      await prisma.$transaction(async (tx) => {
        const res = await promotionsService.reservePromotionInTx(tx, {
          venueId: owner1VenueId,
          customerId: player1Id,
          subtotalVnd: 200_000,
        });
        expect(res?.promotionId).not.toBe(perUserAutoId);
        if (res) {
          await tx.promotion.update({
            where: { id: res.promotionId },
            data: { usedCount: { decrement: 1 } },
          });
        }
      });
    });
  });
});
