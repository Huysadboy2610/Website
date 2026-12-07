import * as argon2 from 'argon2';
import {
  DayType,
  DiscountType,
  PrismaClient,
  PromotionType,
  SurfaceType,
  UserRole,
  VenueStatus,
} from '@prisma/client';
import { loadRootEnvIfNeeded } from '../src/common/env.config';

loadRootEnvIfNeeded();

const prisma = new PrismaClient();

interface SeedCourtInput {
  name: string;
  surfaceType: SurfaceType;
  displayOrder: number;
  surchargeVnd?: number;
}

interface SeedVenueInput {
  ownerEmail: string;
  name: string;
  slug: string;
  address: string;
  district: string;
  city: string;
  description: string;
  weekdayOffPeakVnd: number;
  weekdayPeakVnd: number;
  weekendOffPeakVnd: number;
  weekendPeakVnd: number;
  courts: SeedCourtInput[];
}

const DEMO_PASSWORD = 'Password123!';

const SEED_USERS = [
  {
    email: 'admin@pickleslot.vn',
    fullName: 'PickleSlot Admin',
    phone: '0901000001',
    role: UserRole.ADMIN,
  },
  {
    email: 'owner1@pickleslot.vn',
    fullName: 'Nguyễn Minh Owner',
    phone: '0901000002',
    role: UserRole.OWNER,
  },
  {
    email: 'owner2@pickleslot.vn',
    fullName: 'Trần Tuấn Owner',
    phone: '0901000003',
    role: UserRole.OWNER,
  },
  {
    email: 'player1@pickleslot.vn',
    fullName: 'Lê Thảo Player',
    phone: '0901000004',
    role: UserRole.CUSTOMER,
  },
  {
    email: 'player2@pickleslot.vn',
    fullName: 'Phạm Hưng Player',
    phone: '0901000005',
    role: UserRole.CUSTOMER,
  },
] as const;

const SEED_VENUES: SeedVenueInput[] = [
  {
    ownerEmail: 'owner1@pickleslot.vn',
    name: 'Thảo Điền Pickleball Club',
    slug: 'thao-dien-pickleball-club',
    address: '28 Xuân Thủy, Phường Thảo Điền',
    district: 'Quận 2 / TP. Thủ Đức',
    city: 'TP.HCM',
    description: 'Cụm sân tiêu chuẩn thi đấu giữa lòng Thảo Điền với mái che và mặt sân USAPA.',
    weekdayOffPeakVnd: 160000,
    weekdayPeakVnd: 240000,
    weekendOffPeakVnd: 200000,
    weekendPeakVnd: 280000,
    courts: [
      { name: 'Sân Thường 1', surfaceType: SurfaceType.OUTDOOR, displayOrder: 1 },
      { name: 'Sân Thường 2', surfaceType: SurfaceType.OUTDOOR, displayOrder: 2 },
      { name: 'Sân Thường 3', surfaceType: SurfaceType.OUTDOOR, displayOrder: 3 },
      { name: 'Sân VIP 1', surfaceType: SurfaceType.COVERED, displayOrder: 4, surchargeVnd: 60000 },
      { name: 'Sân VIP 2', surfaceType: SurfaceType.COVERED, displayOrder: 5, surchargeVnd: 60000 },
      { name: 'Sân VIP 3', surfaceType: SurfaceType.COVERED, displayOrder: 6, surchargeVnd: 60000 },
      { name: 'Sân Luxury 1', surfaceType: SurfaceType.INDOOR, displayOrder: 7, surchargeVnd: 140000 },
      { name: 'Sân Luxury 2', surfaceType: SurfaceType.INDOOR, displayOrder: 8, surchargeVnd: 140000 },
      { name: 'Sân Luxury 3', surfaceType: SurfaceType.INDOOR, displayOrder: 9, surchargeVnd: 140000 },
    ],
  },
  {
    ownerEmail: 'owner1@pickleslot.vn',
    name: 'Quận 7 Pickleball Arena',
    slug: 'quan-7-pickleball-arena',
    address: '105 Nguyễn Văn Linh, Phường Tân Phong',
    district: 'Quận 7',
    city: 'TP.HCM',
    description: 'Tổ hợp Pickleball hiện đại khu Nam Sài Gòn với 4 sân thoáng rộng và bãi đỗ xe.',
    weekdayOffPeakVnd: 140000,
    weekdayPeakVnd: 220000,
    weekendOffPeakVnd: 180000,
    weekendPeakVnd: 260000,
    courts: [
      { name: 'Court A - Covered', surfaceType: SurfaceType.COVERED, displayOrder: 1 },
      { name: 'Court B - Covered', surfaceType: SurfaceType.COVERED, displayOrder: 2 },
      { name: 'Court C - Outdoor', surfaceType: SurfaceType.OUTDOOR, displayOrder: 3 },
      { name: 'Court D - Outdoor', surfaceType: SurfaceType.OUTDOOR, displayOrder: 4 },
    ],
  },
  {
    ownerEmail: 'owner2@pickleslot.vn',
    name: 'Cầu Giấy Smash Club',
    slug: 'cau-giay-smash-club',
    address: '68 Trần Thái Tông, Phường Dịch Vọng',
    district: 'Cầu Giấy',
    city: 'Hà Nội',
    description: 'Điểm hẹn Pickleball hàng đầu khu vực Cầu Giấy với hệ thống đèn chống chói.',
    weekdayOffPeakVnd: 150000,
    weekdayPeakVnd: 230000,
    weekendOffPeakVnd: 190000,
    weekendPeakVnd: 270000,
    courts: [
      { name: 'Sân 1 - Indoor', surfaceType: SurfaceType.INDOOR, displayOrder: 1 },
      { name: 'Sân 2 - Indoor', surfaceType: SurfaceType.INDOOR, displayOrder: 2 },
      { name: 'Sân 3 - Covered', surfaceType: SurfaceType.COVERED, displayOrder: 3 },
      { name: 'Sân 4 - Outdoor', surfaceType: SurfaceType.OUTDOOR, displayOrder: 4 },
    ],
  },
];

async function main(): Promise<void> {
  const passwordHash = await argon2.hash(DEMO_PASSWORD);
  const usersByEmail = new Map<string, { id: string; email: string }>();

  for (const userInput of SEED_USERS) {
    const user = await prisma.user.upsert({
      where: { email: userInput.email },
      update: {
        passwordHash,
        fullName: userInput.fullName,
        phone: userInput.phone,
        role: userInput.role,
        isActive: true,
      },
      create: {
        email: userInput.email,
        passwordHash,
        fullName: userInput.fullName,
        phone: userInput.phone,
        role: userInput.role,
        isActive: true,
      },
    });
    usersByEmail.set(user.email, { id: user.id, email: user.email });
  }

  for (const venueInput of SEED_VENUES) {
    const owner = usersByEmail.get(venueInput.ownerEmail);
    if (!owner) {
      throw new Error(`Missing seeded owner: ${venueInput.ownerEmail}`);
    }

    const venue = await prisma.venue.upsert({
      where: { slug: venueInput.slug },
      update: {
        ownerId: owner.id,
        name: venueInput.name,
        address: venueInput.address,
        district: venueInput.district,
        city: venueInput.city,
        description: venueInput.description,
        openTime: '06:00',
        closeTime: '22:00',
        timezone: 'Asia/Ho_Chi_Minh',
        status: VenueStatus.APPROVED,
        holdMinutes: 10,
      },
      create: {
        ownerId: owner.id,
        name: venueInput.name,
        slug: venueInput.slug,
        address: venueInput.address,
        district: venueInput.district,
        city: venueInput.city,
        description: venueInput.description,
        openTime: '06:00',
        closeTime: '22:00',
        timezone: 'Asia/Ho_Chi_Minh',
        status: VenueStatus.APPROVED,
        holdMinutes: 10,
      },
    });

    const seededCourtNames = venueInput.courts.map((c) => c.name);
    await prisma.court.updateMany({
      where: {
        venueId: venue.id,
        name: { notIn: seededCourtNames },
      },
      data: { isActive: false },
    });

    for (const courtInput of venueInput.courts) {
      const existingCourt = await prisma.court.findFirst({
        where: {
          venueId: venue.id,
          name: courtInput.name,
        },
      });

      let courtId: string;
      if (existingCourt) {
        await prisma.court.update({
          where: { id: existingCourt.id },
          data: {
            surfaceType: courtInput.surfaceType,
            displayOrder: courtInput.displayOrder,
            isActive: true,
          },
        });
        courtId = existingCourt.id;
      } else {
        const created = await prisma.court.create({
          data: {
            venueId: venue.id,
            name: courtInput.name,
            surfaceType: courtInput.surfaceType,
            displayOrder: courtInput.displayOrder,
            isActive: true,
          },
        });
        courtId = created.id;
      }

      const surcharge = 'surchargeVnd' in courtInput ? (courtInput.surchargeVnd ?? 0) : 0;
      if (surcharge > 0) {
        await prisma.$transaction(async (tx) => {
          await tx.pricingRule.deleteMany({
            where: { venueId: venue.id, courtId },
          });
          await tx.pricingRule.createMany({
            data: [
              {
                venueId: venue.id,
                courtId,
                dayType: DayType.WEEKDAY,
                startTime: '06:00',
                endTime: '17:00',
                pricePerHourVnd: venueInput.weekdayOffPeakVnd + surcharge,
              },
              {
                venueId: venue.id,
                courtId,
                dayType: DayType.WEEKDAY,
                startTime: '17:00',
                endTime: '22:00',
                pricePerHourVnd: venueInput.weekdayPeakVnd + surcharge,
              },
              {
                venueId: venue.id,
                courtId,
                dayType: DayType.WEEKEND,
                startTime: '06:00',
                endTime: '17:00',
                pricePerHourVnd: venueInput.weekendOffPeakVnd + surcharge,
              },
              {
                venueId: venue.id,
                courtId,
                dayType: DayType.WEEKEND,
                startTime: '17:00',
                endTime: '22:00',
                pricePerHourVnd: venueInput.weekendPeakVnd + surcharge,
              },
            ],
          });
        });
      }
    }

    await prisma.$transaction(async (tx) => {
      await tx.pricingRule.deleteMany({
        where: {
          venueId: venue.id,
          courtId: null,
        },
      });

      await tx.pricingRule.createMany({
        data: [
          {
            venueId: venue.id,
            courtId: null,
            dayType: DayType.WEEKDAY,
            startTime: '06:00',
            endTime: '17:00',
            pricePerHourVnd: venueInput.weekdayOffPeakVnd,
          },
          {
            venueId: venue.id,
            courtId: null,
            dayType: DayType.WEEKDAY,
            startTime: '17:00',
            endTime: '22:00',
            pricePerHourVnd: venueInput.weekdayPeakVnd,
          },
          {
            venueId: venue.id,
            courtId: null,
            dayType: DayType.WEEKEND,
            startTime: '06:00',
            endTime: '17:00',
            pricePerHourVnd: venueInput.weekendOffPeakVnd,
          },
          {
            venueId: venue.id,
            courtId: null,
            dayType: DayType.WEEKEND,
            startTime: '17:00',
            endTime: '22:00',
            pricePerHourVnd: venueInput.weekendPeakVnd,
          },
        ],
      });
    });
  }

  const admin = usersByEmail.get('admin@pickleslot.vn');
  if (!admin) {
    throw new Error('Missing seeded admin user');
  }

  const now = new Date();
  const startsAt = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const endsAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

  const existingCampaign = await prisma.promotion.findFirst({
    where: {
      venueId: null,
      type: PromotionType.AUTO_CAMPAIGN,
      name: 'Khai trương mùa giải -15%',
    },
  });

  if (existingCampaign) {
    await prisma.promotion.update({
      where: { id: existingCampaign.id },
      data: {
        description: 'Tự động giảm 15% (tối đa 40.000đ) cho mọi lượt đặt sân.',
        discountType: DiscountType.PERCENTAGE,
        discountValue: 15,
        maxDiscountVnd: 40000,
        minBookingAmountVnd: 0,
        startsAt,
        endsAt,
        isActive: true,
      },
    });
  } else {
    await prisma.promotion.create({
      data: {
        venueId: null,
        createdBy: admin.id,
        type: PromotionType.AUTO_CAMPAIGN,
        code: null,
        name: 'Khai trương mùa giải -15%',
        description: 'Tự động giảm 15% (tối đa 40.000đ) cho mọi lượt đặt sân.',
        discountType: DiscountType.PERCENTAGE,
        discountValue: 15,
        maxDiscountVnd: 40000,
        minBookingAmountVnd: 0,
        maxUses: null,
        usedCount: 0,
        perUserLimit: 1,
        startsAt,
        endsAt,
        isActive: true,
      },
    });
  }

  const existingVoucher = await prisma.promotion.findFirst({
    where: {
      code: 'PICKLE50',
    },
  });

  if (existingVoucher) {
    await prisma.promotion.update({
      where: { id: existingVoucher.id },
      data: {
        venueId: null,
        type: PromotionType.VOUCHER_CODE,
        name: 'Ưu đãi PICKLE50 -20%',
        description: 'Nhập mã PICKLE50 để giảm 20% tối đa 50.000đ.',
        discountType: DiscountType.PERCENTAGE,
        discountValue: 20,
        maxDiscountVnd: 50000,
        minBookingAmountVnd: 0,
        maxUses: 10,
        perUserLimit: 1,
        startsAt,
        endsAt,
        isActive: true,
      },
    });
  } else {
    await prisma.promotion.create({
      data: {
        venueId: null,
        createdBy: admin.id,
        type: PromotionType.VOUCHER_CODE,
        code: 'PICKLE50',
        name: 'Ưu đãi PICKLE50 -20%',
        description: 'Nhập mã PICKLE50 để giảm 20% tối đa 50.000đ.',
        discountType: DiscountType.PERCENTAGE,
        discountValue: 20,
        maxDiscountVnd: 50000,
        minBookingAmountVnd: 0,
        maxUses: 10,
        usedCount: 0,
        perUserLimit: 1,
        startsAt,
        endsAt,
        isActive: true,
      },
    });
  }

  console.log('Seed completed idempotently.');
}

main()
  .catch((error) => {
    console.error('Seed failed:', error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
