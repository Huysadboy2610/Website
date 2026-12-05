import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  BlockReason,
  BookingStatus,
  DayType,
  PrismaClient,
  SurfaceType,
  VenueStatus,
} from '@prisma/client';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { loadRootEnvIfNeeded } from '../src/common/env.config';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';

loadRootEnvIfNeeded();

describe('VenuesModule (e2e)', () => {
  let app: INestApplication;
  const prisma = new PrismaClient();
  const runId = Date.now();
  const testStartedAt = new Date();
  const password = 'Password123!';

  const createdVenueIds: string[] = [];
  const createdBookingIds: string[] = [];

  let owner1Token: string;
  let owner2Token: string;
  let adminToken: string;
  let customerToken: string;
  let customerId: string;

  async function loginAs(email: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email, password })
      .expect(200);
    return res.body.accessToken as string;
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

    owner1Token = await loginAs('owner1@pickleslot.vn');
    owner2Token = await loginAs('owner2@pickleslot.vn');
    adminToken = await loginAs('admin@pickleslot.vn');
    customerToken = await loginAs('player1@pickleslot.vn');

    const customer = await prisma.user.findUniqueOrThrow({
      where: { email: 'player1@pickleslot.vn' },
      select: { id: true },
    });
    customerId = customer.id;
  });

  afterAll(async () => {
    if (createdBookingIds.length > 0) {
      await prisma.booking.deleteMany({
        where: { id: { in: createdBookingIds } },
      });
    }
    if (createdVenueIds.length > 0) {
      await prisma.venue.deleteMany({
        where: { id: { in: createdVenueIds } },
      });
    }
    await prisma.refreshToken.deleteMany({
      where: {
        user: {
          email: {
            in: [
              'owner1@pickleslot.vn',
              'owner2@pickleslot.vn',
              'admin@pickleslot.vn',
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

  describe('Public Venue Discovery', () => {
    it('lists only APPROVED venues with activeCourtsCount, lowestPricePerHourVnd, and activeAutoCampaigns, and supports filters', async () => {
      const res = await request(app.getHttpServer()).get('/api/venues').expect(200);

      expect(Array.isArray(res.body)).toBe(true);
      expect(res.body.length).toBeGreaterThanOrEqual(3);

      for (const venue of res.body) {
        expect(venue.status).toBe(VenueStatus.APPROVED);
        expect(typeof venue.activeCourtsCount).toBe('number');
        expect(typeof venue.lowestPricePerHourVnd).toBe('number');
        expect(Array.isArray(venue.activeAutoCampaigns)).toBe(true);
      }

      const filtered = await request(app.getHttpServer())
        .get('/api/venues')
        .query({ city: 'Hà Nội', search: 'Cầu Giấy' })
        .expect(200);

      expect(filtered.body.length).toBe(1);
      expect(filtered.body[0].slug).toBe('cau-giay-smash-club');
    });

    it('returns approved venue details by slug with ordered active courts, pricing rules, and active AUTO_CAMPAIGNs, and 404 otherwise', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/venues/thao-dien-pickleball-club')
        .expect(200);

      expect(res.body.slug).toBe('thao-dien-pickleball-club');
      expect(res.body.courts.length).toBe(4);
      expect(res.body.courts.map((c: { displayOrder: number }) => c.displayOrder)).toEqual([
        1, 2, 3, 4,
      ]);
      expect(res.body.pricingRules.length).toBeGreaterThanOrEqual(4);
      expect(res.body.activeAutoCampaigns.length).toBeGreaterThanOrEqual(1);

      await request(app.getHttpServer())
        .get('/api/venues/non-existent-venue-slug')
        .expect(404);
    });
  });

  describe('Owner Venue/Court/Pricing Workflow, Admin Approval Gates, Ownership & Conflict Checks', () => {
    const venueSlug = `e2e-venue-${runId}`;
    let venueId: string;
    let courtId: string;
    let blockId: string;
    let confirmedBookingId: string;

    it('creates a venue in PENDING_APPROVAL, enforces RBAC, and hides it from public endpoints until APPROVED', async () => {
      // CUSTOMER cannot create owner venue
      await request(app.getHttpServer())
        .post('/api/owner/venues')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          name: 'Unauthorized Venue',
          address: '123 Test',
          district: 'Quận 1',
          city: 'TP.HCM',
          openTime: '06:00',
          closeTime: '22:00',
        })
        .expect(403);

      const createRes = await request(app.getHttpServer())
        .post('/api/owner/venues')
        .set('Authorization', `Bearer ${owner1Token}`)
        .send({
          name: `E2E Test Club ${runId}`,
          slug: venueSlug,
          address: '99 Nguyễn Huệ',
          district: 'Quận 1',
          city: 'TP.HCM',
          description: 'Synthetic E2E venue',
          openTime: '06:00',
          closeTime: '22:00',
          holdMinutes: 12,
        })
        .expect(201);

      venueId = createRes.body.id;
      createdVenueIds.push(venueId);

      expect(createRes.body.status).toBe(VenueStatus.PENDING_APPROVAL);
      expect(createRes.body.slug).toBe(venueSlug);

      // Owner cannot self-approve
      await request(app.getHttpServer())
        .patch(`/api/owner/venues/${venueId}`)
        .set('Authorization', `Bearer ${owner1Token}`)
        .send({ status: VenueStatus.APPROVED })
        .expect(403);

      // Hidden from public listing and detail while PENDING_APPROVAL
      const publicList = await request(app.getHttpServer()).get('/api/venues').expect(200);
      expect(publicList.body.some((v: { id: string }) => v.id === venueId)).toBe(false);

      await request(app.getHttpServer()).get(`/api/venues/${venueSlug}`).expect(404);
    });

    it('blocks Admin from approving venue lacking active courts or full WEEKDAY+WEEKEND pricing coverage (400), then succeeds once met (200)', async () => {
      // 0 courts, 0 pricing -> 400
      await request(app.getHttpServer())
        .patch(`/api/admin/venues/${venueId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: VenueStatus.APPROVED })
        .expect(400);

      // Add 1 active court
      const courtRes = await request(app.getHttpServer())
        .post(`/api/owner/venues/${venueId}/courts`)
        .set('Authorization', `Bearer ${owner1Token}`)
        .send({
          name: 'Court E2E 1',
          surfaceType: SurfaceType.INDOOR,
          displayOrder: 1,
        })
        .expect(201);
      courtId = courtRes.body.id;

      // Reject incomplete/gapped venue-default schedule with 400
      await request(app.getHttpServer())
        .put(`/api/owner/venues/${venueId}/pricing-rules`)
        .set('Authorization', `Bearer ${owner1Token}`)
        .send({
          courtId: null,
          dayType: DayType.WEEKDAY,
          rules: [
            { startTime: '06:00', endTime: '17:00', pricePerHourVnd: 150000 },
            { startTime: '18:00', endTime: '22:00', pricePerHourVnd: 230000 },
          ],
        })
        .expect(400);

      // Save full WEEKDAY schedule
      await request(app.getHttpServer())
        .put(`/api/owner/venues/${venueId}/pricing-rules`)
        .set('Authorization', `Bearer ${owner1Token}`)
        .send({
          courtId: null,
          dayType: DayType.WEEKDAY,
          rules: [
            { startTime: '06:00', endTime: '17:00', pricePerHourVnd: 150000 },
            { startTime: '17:00', endTime: '22:00', pricePerHourVnd: 230000 },
          ],
        })
        .expect(200);

      // Still missing WEEKEND -> Admin approve returns 400
      await request(app.getHttpServer())
        .patch(`/api/admin/venues/${venueId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: VenueStatus.APPROVED })
        .expect(400);

      // Save full WEEKEND schedule
      await request(app.getHttpServer())
        .put(`/api/owner/venues/${venueId}/pricing-rules`)
        .set('Authorization', `Bearer ${owner1Token}`)
        .send({
          courtId: null,
          dayType: DayType.WEEKEND,
          rules: [
            { startTime: '06:00', endTime: '17:00', pricePerHourVnd: 190000 },
            { startTime: '17:00', endTime: '22:00', pricePerHourVnd: 270000 },
          ],
        })
        .expect(200);

      // Check admin readiness flags
      const adminList = await request(app.getHttpServer())
        .get('/api/admin/venues')
        .query({ status: VenueStatus.PENDING_APPROVAL })
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      const listed = adminList.body.find((v: { id: string }) => v.id === venueId);
      expect(listed).toBeDefined();
      expect(listed.activeCourtsCount).toBe(1);
      expect(listed.hasWeekdayPricingCoverage).toBe(true);
      expect(listed.hasWeekendPricingCoverage).toBe(true);

      // Now Admin approval succeeds (200)
      const approveRes = await request(app.getHttpServer())
        .patch(`/api/admin/venues/${venueId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: VenueStatus.APPROVED })
        .expect(200);

      expect(approveRes.body.venue.status).toBe(VenueStatus.APPROVED);

      // Now visible publicly
      await request(app.getHttpServer()).get(`/api/venues/${venueSlug}`).expect(200);
    });

    it('[Review Focus #5] rejects cross-owner access (owner2 mutating owner1 venue/court/pricing/block) with 403 Forbidden', async () => {
      await request(app.getHttpServer())
        .patch(`/api/owner/venues/${venueId}`)
        .set('Authorization', `Bearer ${owner2Token}`)
        .send({ name: 'Hijacked Name' })
        .expect(403);

      await request(app.getHttpServer())
        .post(`/api/owner/venues/${venueId}/courts`)
        .set('Authorization', `Bearer ${owner2Token}`)
        .send({ name: 'Hijacked Court', surfaceType: SurfaceType.OUTDOOR })
        .expect(403);

      await request(app.getHttpServer())
        .patch(`/api/owner/venues/${venueId}/courts/${courtId}`)
        .set('Authorization', `Bearer ${owner2Token}`)
        .send({ name: 'Hijacked Court' })
        .expect(403);

      await request(app.getHttpServer())
        .put(`/api/owner/venues/${venueId}/pricing-rules`)
        .set('Authorization', `Bearer ${owner2Token}`)
        .send({
          courtId: null,
          dayType: DayType.WEEKDAY,
          rules: [{ startTime: '06:00', endTime: '22:00', pricePerHourVnd: 100000 }],
        })
        .expect(403);

      await request(app.getHttpServer())
        .get(`/api/owner/venues/${venueId}/blocks`)
        .set('Authorization', `Bearer ${owner2Token}`)
        .expect(403);

      await request(app.getHttpServer())
        .post(`/api/owner/courts/${courtId}/blocks`)
        .set('Authorization', `Bearer ${owner2Token}`)
        .send({
          reason: BlockReason.MAINTENANCE,
          startTime: '2099-02-01T08:00:00+07:00',
          endTime: '2099-02-01T10:00:00+07:00',
        })
        .expect(403);
    });

    it('keeps APPROVED status when updating non-hour fields, and reverts to PENDING_APPROVAL when widening or narrowing operating hours breaks pricing coverage', async () => {
      // Updating non-hour field keeps APPROVED
      const metadataRes = await request(app.getHttpServer())
        .patch(`/api/owner/venues/${venueId}`)
        .set('Authorization', `Bearer ${owner1Token}`)
        .send({ description: 'Updated description while approved' })
        .expect(200);
      expect(metadataRes.body.status).toBe(VenueStatus.APPROVED);

      // Widening hours (06:00-22:00 -> 05:00-23:00) breaks full coverage -> reverts to PENDING_APPROVAL
      const widenRes = await request(app.getHttpServer())
        .patch(`/api/owner/venues/${venueId}`)
        .set('Authorization', `Bearer ${owner1Token}`)
        .send({ openTime: '05:00', closeTime: '23:00' })
        .expect(200);
      expect(widenRes.body.status).toBe(VenueStatus.PENDING_APPROVAL);

      await request(app.getHttpServer()).get(`/api/venues/${venueSlug}`).expect(404);

      // Restore 06:00-22:00 and re-approve so we can test narrowing hours too
      await request(app.getHttpServer())
        .patch(`/api/owner/venues/${venueId}`)
        .set('Authorization', `Bearer ${owner1Token}`)
        .send({ openTime: '06:00', closeTime: '22:00' })
        .expect(200);

      await request(app.getHttpServer())
        .patch(`/api/admin/venues/${venueId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: VenueStatus.APPROVED })
        .expect(200);

      // Narrowing hours (06:00-22:00 -> 07:00-21:00) leaves existing rules out-of-bounds -> reverts to PENDING_APPROVAL
      const narrowRes = await request(app.getHttpServer())
        .patch(`/api/owner/venues/${venueId}`)
        .set('Authorization', `Bearer ${owner1Token}`)
        .send({ openTime: '07:00', closeTime: '21:00' })
        .expect(200);
      expect(narrowRes.body.status).toBe(VenueStatus.PENDING_APPROVAL);

      // Restore 06:00-22:00 and re-approve for subsequent tests
      await request(app.getHttpServer())
        .patch(`/api/owner/venues/${venueId}`)
        .set('Authorization', `Bearer ${owner1Token}`)
        .send({ openTime: '06:00', closeTime: '22:00' })
        .expect(200);

      await request(app.getHttpServer())
        .patch(`/api/admin/venues/${venueId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: VenueStatus.APPROVED })
        .expect(200);
    });

    it('returns 409 Conflict when creating a CourtBlock overlapping an active booking, allows non-overlapping block, and supports list/delete', async () => {
      confirmedBookingId = randomUUID();
      await prisma.booking.create({
        data: {
          id: confirmedBookingId,
          code: `E2EBK-${confirmedBookingId.slice(0, 8)}`,
          courtId,
          venueId,
          customerId,
          startTime: new Date('2099-03-10T10:00:00+07:00'),
          endTime: new Date('2099-03-10T12:00:00+07:00'),
          subtotalPriceVnd: 300000,
          discountAmountVnd: 0,
          totalPriceVnd: 300000,
          priceBreakdown: [],
          status: BookingStatus.CONFIRMED,
          expiresAt: new Date(Date.now() + 10 * 60 * 1000),
          confirmedAt: new Date(),
        },
      });
      createdBookingIds.push(confirmedBookingId);

      // Overlapping block -> 409 Conflict
      await request(app.getHttpServer())
        .post(`/api/owner/courts/${courtId}/blocks`)
        .set('Authorization', `Bearer ${owner1Token}`)
        .send({
          reason: BlockReason.MAINTENANCE,
          note: 'Resurfacing',
          startTime: '2099-03-10T11:00:00+07:00',
          endTime: '2099-03-10T13:00:00+07:00',
        })
        .expect(409);

      // Non-overlapping adjacent block -> 201 Created
      const blockRes = await request(app.getHttpServer())
        .post(`/api/owner/courts/${courtId}/blocks`)
        .set('Authorization', `Bearer ${owner1Token}`)
        .send({
          reason: BlockReason.WALK_IN,
          note: 'Adjacent walk-in',
          startTime: '2099-03-10T12:00:00+07:00',
          endTime: '2099-03-10T14:00:00+07:00',
        })
        .expect(201);

      blockId = blockRes.body.id;

      // Cross-owner DELETE -> 403
      await request(app.getHttpServer())
        .delete(`/api/owner/courts/${courtId}/blocks/${blockId}`)
        .set('Authorization', `Bearer ${owner2Token}`)
        .expect(403);

      // List blocks
      const listBlocks = await request(app.getHttpServer())
        .get(`/api/owner/venues/${venueId}/blocks`)
        .set('Authorization', `Bearer ${owner1Token}`)
        .expect(200);
      expect(listBlocks.body.some((b: { id: string }) => b.id === blockId)).toBe(true);

      // Delete block
      await request(app.getHttpServer())
        .delete(`/api/owner/courts/${courtId}/blocks/${blockId}`)
        .set('Authorization', `Bearer ${owner1Token}`)
        .expect(200);
    });

    it('deactivates court and suspends venue without cancelling existing CONFIRMED booking and reports affectedActiveBookingsCount', async () => {
      const deactivateRes = await request(app.getHttpServer())
        .patch(`/api/owner/venues/${venueId}/courts/${courtId}`)
        .set('Authorization', `Bearer ${owner1Token}`)
        .send({ isActive: false })
        .expect(200);

      expect(deactivateRes.body.court.isActive).toBe(false);
      expect(deactivateRes.body.affectedActiveBookingsCount).toBeGreaterThanOrEqual(1);

      const bookingAfterDeactivate = await prisma.booking.findUniqueOrThrow({
        where: { id: confirmedBookingId },
      });
      expect(bookingAfterDeactivate.status).toBe(BookingStatus.CONFIRMED);

      const suspendRes = await request(app.getHttpServer())
        .patch(`/api/admin/venues/${venueId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: VenueStatus.SUSPENDED })
        .expect(200);

      expect(suspendRes.body.venue.status).toBe(VenueStatus.SUSPENDED);
      expect(suspendRes.body.affectedActiveBookingsCount).toBeGreaterThanOrEqual(1);

      const bookingAfterSuspend = await prisma.booking.findUniqueOrThrow({
        where: { id: confirmedBookingId },
      });
      expect(bookingAfterSuspend.status).toBe(BookingStatus.CONFIRMED);

      // Suspended venue is hidden from public detail
      await request(app.getHttpServer()).get(`/api/venues/${venueSlug}`).expect(404);
    });
  });
});
