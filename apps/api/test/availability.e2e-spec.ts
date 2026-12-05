import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { BlockReason, BookingStatus, PrismaClient } from '@prisma/client';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { loadRootEnvIfNeeded } from '../src/common/env.config';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';

loadRootEnvIfNeeded();

interface AvailabilitySlotResponse {
  startTime: string;
  endTime: string;
  localStartTime: string;
  localEndTime: string;
  status: 'AVAILABLE' | 'HELD' | 'BOOKED' | 'BLOCKED' | 'PAST';
  originalPriceVnd: number;
  discountedPriceVnd: number;
  activeCampaignName: string | null;
}

interface AvailabilityCourtResponse {
  id: string;
  name: string;
  surfaceType: string;
  displayOrder: number;
  slots: AvailabilitySlotResponse[];
}

describe('AvailabilityModule (e2e)', () => {
  let app: INestApplication;
  const prisma = new PrismaClient();

  const createdBookingIds: string[] = [];
  const createdBlockIds: string[] = [];

  // Far-future Wednesday in Asia/Ho_Chi_Minh (WEEKDAY)
  const testDate = '2099-05-06';

  let venueId: string;
  let court1Id: string;
  let court2Id: string;
  let customerId: string;
  let ownerId: string;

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

    const venue = await prisma.venue.findUniqueOrThrow({
      where: { slug: 'thao-dien-pickleball-club' },
      include: {
        courts: {
          where: { isActive: true },
          orderBy: { displayOrder: 'asc' },
        },
      },
    });
    const customer = await prisma.user.findUniqueOrThrow({
      where: { email: 'player1@pickleslot.vn' },
      select: { id: true },
    });
    const owner = await prisma.user.findUniqueOrThrow({
      where: { email: 'owner1@pickleslot.vn' },
      select: { id: true },
    });

    venueId = venue.id;
    court1Id = venue.courts[0].id;
    court2Id = venue.courts[1].id;
    customerId = customer.id;
    ownerId = owner.id;

    const futureExpiry = new Date(Date.now() + 30 * 60 * 1000);
    const pastExpiry = new Date(Date.now() - 5 * 60 * 1000);

    // 1. Court 1: 08:00-09:00 +07:00 -> PENDING_PAYMENT (active hold -> HELD)
    const heldId = randomUUID();
    await prisma.booking.create({
      data: {
        id: heldId,
        code: `AVAIL-HELD-${heldId.slice(0, 8)}`,
        courtId: court1Id,
        venueId,
        customerId,
        startTime: new Date(`${testDate}T08:00:00+07:00`),
        endTime: new Date(`${testDate}T09:00:00+07:00`),
        subtotalPriceVnd: 160000,
        discountAmountVnd: 0,
        totalPriceVnd: 160000,
        priceBreakdown: [],
        status: BookingStatus.PENDING_PAYMENT,
        expiresAt: futureExpiry,
      },
    });
    createdBookingIds.push(heldId);

    // 2. Court 1: 10:00-11:00 +07:00 -> CONFIRMED (-> BOOKED)
    const confirmedId = randomUUID();
    await prisma.booking.create({
      data: {
        id: confirmedId,
        code: `AVAIL-CONF-${confirmedId.slice(0, 8)}`,
        courtId: court1Id,
        venueId,
        customerId,
        startTime: new Date(`${testDate}T10:00:00+07:00`),
        endTime: new Date(`${testDate}T11:00:00+07:00`),
        subtotalPriceVnd: 160000,
        discountAmountVnd: 0,
        totalPriceVnd: 160000,
        priceBreakdown: [],
        status: BookingStatus.CONFIRMED,
        expiresAt: futureExpiry,
        confirmedAt: new Date(),
      },
    });
    createdBookingIds.push(confirmedId);

    // 3. Court 1: 12:00-13:00 +07:00 -> CourtBlock (-> BLOCKED)
    const block = await prisma.courtBlock.create({
      data: {
        courtId: court1Id,
        createdBy: ownerId,
        reason: BlockReason.MAINTENANCE,
        note: 'Net replacement',
        startTime: new Date(`${testDate}T12:00:00+07:00`),
        endTime: new Date(`${testDate}T13:00:00+07:00`),
      },
    });
    createdBlockIds.push(block.id);

    // 4. Court 1: 14:00-15:00 +07:00 -> EXPIRED (-> AVAILABLE)
    const expiredId = randomUUID();
    await prisma.booking.create({
      data: {
        id: expiredId,
        code: `AVAIL-EXP-${expiredId.slice(0, 8)}`,
        courtId: court1Id,
        venueId,
        customerId,
        startTime: new Date(`${testDate}T14:00:00+07:00`),
        endTime: new Date(`${testDate}T15:00:00+07:00`),
        subtotalPriceVnd: 160000,
        discountAmountVnd: 0,
        totalPriceVnd: 160000,
        priceBreakdown: [],
        status: BookingStatus.EXPIRED,
        expiresAt: pastExpiry,
      },
    });
    createdBookingIds.push(expiredId);

    // 5. Court 1: 15:00-16:00 +07:00 -> CANCELLED (-> AVAILABLE)
    const cancelledId = randomUUID();
    await prisma.booking.create({
      data: {
        id: cancelledId,
        code: `AVAIL-CAN-${cancelledId.slice(0, 8)}`,
        courtId: court1Id,
        venueId,
        customerId,
        startTime: new Date(`${testDate}T15:00:00+07:00`),
        endTime: new Date(`${testDate}T16:00:00+07:00`),
        subtotalPriceVnd: 160000,
        discountAmountVnd: 0,
        totalPriceVnd: 160000,
        priceBreakdown: [],
        status: BookingStatus.CANCELLED,
        expiresAt: pastExpiry,
        cancelledAt: new Date(),
      },
    });
    createdBookingIds.push(cancelledId);

    // 6. Court 2: 18:00-19:00 +07:00 -> PENDING_PAYMENT with expiresAt <= now (-> AVAILABLE)
    const staleHoldId = randomUUID();
    await prisma.booking.create({
      data: {
        id: staleHoldId,
        code: `AVAIL-STALE-${staleHoldId.slice(0, 8)}`,
        courtId: court2Id,
        venueId,
        customerId,
        startTime: new Date(`${testDate}T18:00:00+07:00`),
        endTime: new Date(`${testDate}T19:00:00+07:00`),
        subtotalPriceVnd: 240000,
        discountAmountVnd: 0,
        totalPriceVnd: 240000,
        priceBreakdown: [],
        status: BookingStatus.PENDING_PAYMENT,
        expiresAt: pastExpiry,
      },
    });
    createdBookingIds.push(staleHoldId);
  });

  afterAll(async () => {
    if (createdBlockIds.length > 0) {
      await prisma.courtBlock.deleteMany({
        where: { id: { in: createdBlockIds } },
      });
    }
    if (createdBookingIds.length > 0) {
      await prisma.booking.deleteMany({
        where: { id: { in: createdBookingIds } },
      });
    }
    await prisma.$disconnect();
    if (app) {
      await app.close();
    }
  });

  it('returns 30-min cells across [06:00, 22:00) in Asia/Ho_Chi_Minh with statuses and AUTO_CAMPAIGN discounted prices', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/venues/thao-dien-pickleball-club/availability')
      .query({ date: testDate })
      .expect(200);

    expect(res.body.date).toBe(testDate);
    expect(res.body.venue.slug).toBe('thao-dien-pickleball-club');
    expect(res.body.venue.timezone).toBe('Asia/Ho_Chi_Minh');

    const courts = res.body.courts as AvailabilityCourtResponse[];
    expect(courts).toHaveLength(4);
    expect(courts.map((c) => c.displayOrder)).toEqual([1, 2, 3, 4]);

    const court1 = courts[0];
    expect(court1.id).toBe(court1Id);
    // [06:00, 22:00) -> 16 hours * 2 = 32 cells
    expect(court1.slots).toHaveLength(32);

    const firstCell = court1.slots[0];
    expect(firstCell.localStartTime).toBe('06:00');
    expect(firstCell.localEndTime).toBe('06:30');
    expect(firstCell.startTime).toBe('2099-05-05T23:00:00.000Z');
    expect(firstCell.endTime).toBe('2099-05-05T23:30:00.000Z');

    const lastCell = court1.slots[court1.slots.length - 1];
    expect(lastCell.localStartTime).toBe('21:30');
    expect(lastCell.localEndTime).toBe('22:00');
    expect(lastCell.startTime).toBe('2099-05-06T14:30:00.000Z');
    expect(lastCell.endTime).toBe('2099-05-06T15:00:00.000Z');

    const byLocalStart = (court: AvailabilityCourtResponse, localStart: string) => {
      const slot = court.slots.find((s) => s.localStartTime === localStart);
      if (!slot) {
        throw new Error(`Missing slot for ${localStart}`);
      }
      return slot;
    };

    // Active PENDING_PAYMENT -> HELD
    expect(byLocalStart(court1, '08:00').status).toBe('HELD');
    expect(byLocalStart(court1, '08:30').status).toBe('HELD');
    expect(byLocalStart(court1, '09:00').status).toBe('AVAILABLE');

    // CONFIRMED -> BOOKED
    expect(byLocalStart(court1, '10:00').status).toBe('BOOKED');
    expect(byLocalStart(court1, '10:30').status).toBe('BOOKED');

    // CourtBlock -> BLOCKED
    expect(byLocalStart(court1, '12:00').status).toBe('BLOCKED');
    expect(byLocalStart(court1, '12:30').status).toBe('BLOCKED');

    // EXPIRED & CANCELLED -> AVAILABLE
    expect(byLocalStart(court1, '14:00').status).toBe('AVAILABLE');
    expect(byLocalStart(court1, '14:30').status).toBe('AVAILABLE');
    expect(byLocalStart(court1, '15:00').status).toBe('AVAILABLE');
    expect(byLocalStart(court1, '15:30').status).toBe('AVAILABLE');

    // Stale PENDING_PAYMENT (expiresAt <= now) -> AVAILABLE on court 2
    const court2 = courts[1];
    expect(byLocalStart(court2, '18:00').status).toBe('AVAILABLE');
    expect(byLocalStart(court2, '18:30').status).toBe('AVAILABLE');

    // Pricing & seeded AUTO_CAMPAIGN ('Khai trương mùa giải -15%')
    const offPeakSlot = byLocalStart(court1, '06:00');
    expect(offPeakSlot.originalPriceVnd).toBe(80000);
    expect(offPeakSlot.discountedPriceVnd).toBeLessThan(offPeakSlot.originalPriceVnd);
    expect(offPeakSlot.discountedPriceVnd).toBe(68000);
    expect(offPeakSlot.activeCampaignName).toBe('Khai trương mùa giải -15%');

    const peakSlot = byLocalStart(court1, '18:00');
    expect(peakSlot.originalPriceVnd).toBe(120000);
    expect(peakSlot.discountedPriceVnd).toBeLessThan(peakSlot.originalPriceVnd);
    expect(peakSlot.discountedPriceVnd).toBe(102000);
    expect(peakSlot.activeCampaignName).toBe('Khai trương mùa giải -15%');
  });

  it('marks past slots as PAST, defaults date when omitted, validates malformed date (400), and returns 404 for unknown venue', async () => {
    const pastRes = await request(app.getHttpServer())
      .get('/api/venues/thao-dien-pickleball-club/availability')
      .query({ date: '2020-01-15' })
      .expect(200);

    const pastSlots = (pastRes.body.courts as AvailabilityCourtResponse[])[0].slots;
    expect(pastSlots.length).toBe(32);
    expect(pastSlots.every((s) => s.status === 'PAST')).toBe(true);

    // Omitted date defaults to today in venue.timezone
    const todayRes = await request(app.getHttpServer())
      .get('/api/venues/thao-dien-pickleball-club/availability')
      .expect(200);
    expect(todayRes.body.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(todayRes.body.courts).toHaveLength(4);

    // Malformed dates -> 400
    await request(app.getHttpServer())
      .get('/api/venues/thao-dien-pickleball-club/availability')
      .query({ date: 'not-a-date' })
      .expect(400);

    await request(app.getHttpServer())
      .get('/api/venues/thao-dien-pickleball-club/availability')
      .query({ date: '2099-02-30' })
      .expect(400);

    // Unknown venue slug -> 404
    await request(app.getHttpServer())
      .get('/api/venues/non-existent-club/availability')
      .query({ date: testDate })
      .expect(404);
  });
});
