import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  DiscountType as PrismaDiscountType,
  Prisma,
  Promotion,
  PromotionType as PrismaPromotionType,
  RedemptionStatus as PrismaRedemptionStatus,
  VenueStatus as PrismaVenueStatus,
} from '@prisma/client';
import {
  createPromotionSchema,
  DiscountType,
  PromotionType,
  UserRole,
} from '@pickleslot/shared';
import { z, type ZodIssue } from 'zod';
import { PrismaService } from '../../common/prisma.service';
import type { AuthUser } from '../auth/types/auth-user.type';
import {
  computeDiscountVnd,
  selectBestAutoCampaign,
} from './discount-calculator';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VOUCHER_CODE_REGEX = /^[A-Z0-9]+$/;

const previewPromotionSchema = z.object({
  venueId: z.string().uuid(),
  subtotalVnd: z.number().int().min(0),
  voucherCode: z.string().nullable().optional(),
});

const updatePromotionSchema = z.object({
  name: z.string().trim().min(1).optional(),
  description: z.string().trim().nullable().optional(),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(VOUCHER_CODE_REGEX, 'code must be uppercase alphanumeric')
    .nullable()
    .optional(),
  discountType: z.nativeEnum(DiscountType).optional(),
  discountValue: z.number().int().positive().optional(),
  maxDiscountVnd: z.number().int().positive().nullable().optional(),
  minBookingAmountVnd: z.number().int().min(0).optional(),
  maxUses: z.number().int().positive().nullable().optional(),
  perUserLimit: z.number().int().min(1).optional(),
  startsAt: z.string().datetime({ offset: true }).optional(),
  endsAt: z.string().datetime({ offset: true }).optional(),
  isActive: z.boolean().optional(),
});

export interface ReservePromotionParams {
  venueId: string;
  customerId: string;
  subtotalVnd: number;
  voucherCode?: string | null;
  now?: Date;
}

export interface ReservedPromotionResult {
  promotionId: string;
  name: string;
  code: string | null;
  type: PromotionType;
  discountAmountVnd: number;
}

export interface PreviewPromotionResult {
  appliedPromotion: {
    id: string;
    name: string;
    code: string | null;
    type: PromotionType;
    discountAmountVnd: number;
  } | null;
  subtotalVnd: number;
  discountAmountVnd: number;
  totalPriceVnd: number;
}

interface LockedPromotionRow {
  id: string;
  venue_id: string | null;
  type: PrismaPromotionType;
  code: string | null;
  name: string;
  discount_type: PrismaDiscountType;
  discount_value: number;
  max_discount_vnd: number | null;
  min_booking_amount_vnd: number;
  max_uses: number | null;
  used_count: number;
  per_user_limit: number;
  starts_at: Date;
  ends_at: Date;
  is_active: boolean;
}

function formatZodIssues(issues: ZodIssue[]): string[] {
  return issues.map((issue) => {
    const field = issue.path.length > 0 ? issue.path.join('.') : 'body';
    return `${field}: ${issue.message}`;
  });
}

function assertObjectBody(payload: unknown): Record<string, unknown> {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    throw new BadRequestException('Invalid request body');
  }
  return payload as Record<string, unknown>;
}

function assertValidUuid(value: string, field: string): string {
  const trimmed = value.trim();
  if (!UUID_REGEX.test(trimmed)) {
    throw new BadRequestException(`${field} must be a valid UUID`);
  }
  return trimmed;
}

function isDuplicateKeyError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const err = error as { code?: string; meta?: { code?: string } };
  return (
    err.code === 'P2002' ||
    err.code === '23505' ||
    (err.code === 'P2010' && err.meta?.code === '23505')
  );
}

@Injectable()
export class PromotionsService {
  constructor(private readonly prisma: PrismaService) {}

  async listActiveAutoCampaigns(venueId?: string) {
    const now = new Date();
    const where: Prisma.PromotionWhereInput = {
      type: PrismaPromotionType.AUTO_CAMPAIGN,
      isActive: true,
      startsAt: { lte: now },
      endsAt: { gt: now },
    };

    if (venueId && venueId.trim().length > 0) {
      const normalizedVenueId = assertValidUuid(venueId, 'venueId');
      where.OR = [
        { venueId: null },
        { venueId: normalizedVenueId, venue: { status: PrismaVenueStatus.APPROVED } },
      ];
    } else {
      where.OR = [
        { venueId: null },
        { venue: { status: PrismaVenueStatus.APPROVED } },
      ];
    }

    const promotions = await this.prisma.promotion.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        venue: {
          select: {
            id: true,
            name: true,
            slug: true,
          },
        },
      },
    });

    return promotions.filter(
      (promo) => promo.maxUses === null || promo.usedCount < promo.maxUses,
    );
  }

  async previewPromotion(
    payload: unknown,
    user?: AuthUser,
  ): Promise<PreviewPromotionResult> {
    const parsed = previewPromotionSchema.safeParse(payload);
    if (!parsed.success) {
      throw new BadRequestException(formatZodIssues(parsed.error.issues));
    }

    const { venueId, subtotalVnd } = parsed.data;
    const trimmedCode = parsed.data.voucherCode?.trim() || undefined;
    const now = new Date();

    if (trimmedCode) {
      const promo = await this.prisma.promotion.findFirst({
        where: {
          type: PrismaPromotionType.VOUCHER_CODE,
          code: { equals: trimmedCode, mode: 'insensitive' },
        },
      });

      if (
        !promo ||
        !promo.isActive ||
        now.getTime() < promo.startsAt.getTime() ||
        now.getTime() >= promo.endsAt.getTime() ||
        (promo.venueId !== null && promo.venueId !== venueId) ||
        subtotalVnd < promo.minBookingAmountVnd
      ) {
        throw new BadRequestException({
          code: 'PROMOTION_INVALID',
          message: 'Voucher code is invalid, expired, or ineligible for this booking',
        });
      }

      if (promo.maxUses !== null && promo.usedCount >= promo.maxUses) {
        throw new ConflictException({
          code: 'PROMOTION_EXHAUSTED',
          message: 'Voucher code has reached its maximum usage limit',
        });
      }

      if (user) {
        const userRedemptions = await this.prisma.promotionRedemption.count({
          where: {
            promotionId: promo.id,
            customerId: user.id,
            status: {
              in: [PrismaRedemptionStatus.RESERVED, PrismaRedemptionStatus.CONSUMED],
            },
          },
        });
        if (userRedemptions >= promo.perUserLimit) {
          throw new ConflictException({
            code: 'PROMOTION_USER_LIMIT_REACHED',
            message: 'You have reached the per-user usage limit for this voucher code',
          });
        }
      }

      const discountAmountVnd = computeDiscountVnd(subtotalVnd, promo);
      return {
        appliedPromotion: {
          id: promo.id,
          name: promo.name,
          code: promo.code,
          type: promo.type as unknown as PromotionType,
          discountAmountVnd,
        },
        subtotalVnd,
        discountAmountVnd,
        totalPriceVnd: subtotalVnd - discountAmountVnd,
      };
    }

    const candidates = await this.prisma.promotion.findMany({
      where: {
        type: PrismaPromotionType.AUTO_CAMPAIGN,
        isActive: true,
        startsAt: { lte: now },
        endsAt: { gt: now },
        minBookingAmountVnd: { lte: subtotalVnd },
        OR: [{ venueId: null }, { venueId }],
      },
    });

    let eligible = candidates.filter(
      (promo) => promo.maxUses === null || promo.usedCount < promo.maxUses,
    );

    if (user && eligible.length > 0) {
      const grouped = await this.prisma.promotionRedemption.groupBy({
        by: ['promotionId'],
        where: {
          customerId: user.id,
          promotionId: { in: eligible.map((p) => p.id) },
          status: {
            in: [PrismaRedemptionStatus.RESERVED, PrismaRedemptionStatus.CONSUMED],
          },
        },
        _count: { _all: true },
      });
      const countByPromoId = new Map<string, number>(
        grouped.map((g) => [g.promotionId, g._count._all]),
      );
      eligible = eligible.filter(
        (promo) => (countByPromoId.get(promo.id) ?? 0) < promo.perUserLimit,
      );
    }

    const best = selectBestAutoCampaign(subtotalVnd, eligible);
    if (!best) {
      return {
        appliedPromotion: null,
        subtotalVnd,
        discountAmountVnd: 0,
        totalPriceVnd: subtotalVnd,
      };
    }

    return {
      appliedPromotion: {
        id: best.campaign.id,
        name: best.campaign.name,
        code: best.campaign.code,
        type: best.campaign.type as unknown as PromotionType,
        discountAmountVnd: best.discountAmountVnd,
      },
      subtotalVnd,
      discountAmountVnd: best.discountAmountVnd,
      totalPriceVnd: subtotalVnd - best.discountAmountVnd,
    };
  }

  async reservePromotionInTx(
    tx: Prisma.TransactionClient,
    params: ReservePromotionParams,
  ): Promise<ReservedPromotionResult | null> {
    const now = params.now ?? new Date();
    const trimmedCode = params.voucherCode?.trim() || undefined;

    if (trimmedCode) {
      const rows = await tx.$queryRaw<LockedPromotionRow[]>`
        SELECT
          id,
          venue_id,
          type,
          code,
          name,
          discount_type,
          discount_value,
          max_discount_vnd,
          min_booking_amount_vnd,
          max_uses,
          used_count,
          per_user_limit,
          starts_at,
          ends_at,
          is_active
        FROM promotions
        WHERE type = 'VOUCHER_CODE'::"PromotionType"
          AND UPPER(code) = UPPER(${trimmedCode})
        FOR UPDATE
      `;

      const promo = rows[0];
      if (
        !promo ||
        !promo.is_active ||
        now.getTime() < promo.starts_at.getTime() ||
        now.getTime() >= promo.ends_at.getTime() ||
        (promo.venue_id !== null && promo.venue_id !== params.venueId) ||
        params.subtotalVnd < promo.min_booking_amount_vnd
      ) {
        throw new BadRequestException({
          code: 'PROMOTION_INVALID',
          message: 'Voucher code is invalid, expired, or ineligible for this booking',
        });
      }

      if (promo.max_uses !== null && promo.used_count >= promo.max_uses) {
        throw new ConflictException({
          code: 'PROMOTION_EXHAUSTED',
          message: 'Voucher code has reached its maximum usage limit',
        });
      }

      const activeUserRedemptions = await tx.promotionRedemption.count({
        where: {
          promotionId: promo.id,
          customerId: params.customerId,
          status: {
            in: [PrismaRedemptionStatus.RESERVED, PrismaRedemptionStatus.CONSUMED],
          },
        },
      });

      if (activeUserRedemptions >= promo.per_user_limit) {
        throw new ConflictException({
          code: 'PROMOTION_USER_LIMIT_REACHED',
          message: 'You have reached the per-user usage limit for this voucher code',
        });
      }

      const discountAmountVnd = computeDiscountVnd(params.subtotalVnd, {
        discountType: promo.discount_type,
        discountValue: promo.discount_value,
        maxDiscountVnd: promo.max_discount_vnd,
      });

      await tx.$executeRaw`
        UPDATE promotions
        SET used_count = used_count + 1, updated_at = NOW()
        WHERE id = ${promo.id}::uuid
      `;

      return {
        promotionId: promo.id,
        name: promo.name,
        code: promo.code,
        type: PromotionType.VOUCHER_CODE,
        discountAmountVnd,
      };
    }

    const candidates = await tx.promotion.findMany({
      where: {
        type: PrismaPromotionType.AUTO_CAMPAIGN,
        isActive: true,
        startsAt: { lte: now },
        endsAt: { gt: now },
        minBookingAmountVnd: { lte: params.subtotalVnd },
        OR: [{ venueId: null }, { venueId: params.venueId }],
      },
    });

    const remaining = candidates.filter(
      (promo) => promo.maxUses === null || promo.usedCount < promo.maxUses,
    );

    while (remaining.length > 0) {
      const best = selectBestAutoCampaign(params.subtotalVnd, remaining);
      if (!best) {
        return null;
      }

      const idx = remaining.findIndex((c) => c.id === best.campaign.id);
      if (idx !== -1) {
        remaining.splice(idx, 1);
      }

      const lockedRows = await tx.$queryRaw<LockedPromotionRow[]>`
        SELECT
          id,
          venue_id,
          type,
          code,
          name,
          discount_type,
          discount_value,
          max_discount_vnd,
          min_booking_amount_vnd,
          max_uses,
          used_count,
          per_user_limit,
          starts_at,
          ends_at,
          is_active
        FROM promotions
        WHERE id = ${best.campaign.id}::uuid
        FOR UPDATE
      `;

      const locked = lockedRows[0];
      if (
        !locked ||
        !locked.is_active ||
        now.getTime() < locked.starts_at.getTime() ||
        now.getTime() >= locked.ends_at.getTime() ||
        params.subtotalVnd < locked.min_booking_amount_vnd ||
        (locked.max_uses !== null && locked.used_count >= locked.max_uses)
      ) {
        continue;
      }

      const activeUserRedemptions = await tx.promotionRedemption.count({
        where: {
          promotionId: locked.id,
          customerId: params.customerId,
          status: {
            in: [PrismaRedemptionStatus.RESERVED, PrismaRedemptionStatus.CONSUMED],
          },
        },
      });

      if (activeUserRedemptions >= locked.per_user_limit) {
        continue;
      }

      const discountAmountVnd = computeDiscountVnd(params.subtotalVnd, {
        discountType: locked.discount_type,
        discountValue: locked.discount_value,
        maxDiscountVnd: locked.max_discount_vnd,
      });
      if (discountAmountVnd <= 0) {
        continue;
      }

      await tx.$executeRaw`
        UPDATE promotions
        SET used_count = used_count + 1, updated_at = NOW()
        WHERE id = ${locked.id}::uuid
      `;

      return {
        promotionId: locked.id,
        name: locked.name,
        code: null,
        type: PromotionType.AUTO_CAMPAIGN,
        discountAmountVnd,
      };
    }

    return null;
  }

  async consumePromotionInTx(
    tx: Prisma.TransactionClient,
    bookingId: string,
  ): Promise<void> {
    await tx.promotionRedemption.updateMany({
      where: {
        bookingId,
        status: PrismaRedemptionStatus.RESERVED,
      },
      data: {
        status: PrismaRedemptionStatus.CONSUMED,
      },
    });
  }

  async releasePromotionInTx(
    tx: Prisma.TransactionClient,
    bookingId: string,
  ): Promise<boolean> {
    const released = await tx.$queryRaw<Array<{ promotion_id: string }>>`
      UPDATE promotion_redemptions
      SET status = 'RELEASED'::"RedemptionStatus", released_at = NOW()
      WHERE booking_id = ${bookingId}::uuid
        AND status IN ('RESERVED'::"RedemptionStatus", 'CONSUMED'::"RedemptionStatus")
      RETURNING promotion_id
    `;

    if (released.length === 0) {
      return false;
    }

    await tx.$executeRaw`
      UPDATE promotions
      SET used_count = used_count - 1, updated_at = NOW()
      WHERE id = ${released[0].promotion_id}::uuid
    `;

    return true;
  }

  async listAdminPromotions(filters?: { venueId?: string; type?: string }) {
    const where: Prisma.PromotionWhereInput = {};

    if (filters?.venueId && filters.venueId.trim().length > 0) {
      where.venueId = assertValidUuid(filters.venueId, 'venueId');
    }

    if (filters?.type && filters.type.trim().length > 0) {
      const normalizedType = filters.type.trim().toUpperCase();
      if (!Object.values(PromotionType).includes(normalizedType as PromotionType)) {
        throw new BadRequestException('Invalid promotion type filter');
      }
      where.type = normalizedType as PrismaPromotionType;
    }

    return this.prisma.promotion.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        venue: {
          select: {
            id: true,
            name: true,
            slug: true,
          },
        },
      },
    });
  }

  async createAdminPromotion(user: AuthUser, payload: unknown) {
    const parsed = createPromotionSchema.safeParse(payload);
    if (!parsed.success) {
      throw new BadRequestException(formatZodIssues(parsed.error.issues));
    }

    const venueId = parsed.data.venueId ?? null;
    if (venueId !== null) {
      const venue = await this.prisma.venue.findUnique({
        where: { id: venueId },
        select: { id: true },
      });
      if (!venue) {
        throw new NotFoundException('Venue not found');
      }
    }

    return this.insertPromotion(user.id, venueId, parsed.data);
  }

  async updateAdminPromotion(promotionId: string, payload: unknown) {
    const existing = await this.prisma.promotion.findUnique({
      where: { id: promotionId },
    });

    if (!existing) {
      throw new NotFoundException('Promotion not found');
    }

    return this.applyPromotionUpdate(existing, payload);
  }

  async listOwnerPromotions(user: AuthUser, venueId?: string) {
    const where: Prisma.PromotionWhereInput =
      user.role === UserRole.ADMIN
        ? { venueId: { not: null } }
        : { venue: { ownerId: user.id } };

    if (venueId && venueId.trim().length > 0) {
      const normalizedVenueId = assertValidUuid(venueId, 'venueId');
      await this.requireOwnedVenue(normalizedVenueId, user);
      where.venueId = normalizedVenueId;
    }

    return this.prisma.promotion.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        venue: {
          select: {
            id: true,
            name: true,
            slug: true,
          },
        },
      },
    });
  }

  async createOwnerPromotion(user: AuthUser, payload: unknown) {
    const rawBody = assertObjectBody(payload);
    if (rawBody.venueId === null || rawBody.venueId === undefined) {
      throw new ForbiddenException('Owners must create venue-scoped promotions with a venueId');
    }

    const parsed = createPromotionSchema.safeParse(payload);
    if (!parsed.success) {
      throw new BadRequestException(formatZodIssues(parsed.error.issues));
    }

    if (!parsed.data.venueId) {
      throw new ForbiddenException('Owners must create venue-scoped promotions with a venueId');
    }

    await this.requireOwnedVenue(parsed.data.venueId, user);

    return this.insertPromotion(user.id, parsed.data.venueId, parsed.data);
  }

  async updateOwnerPromotion(
    promotionId: string,
    user: AuthUser,
    payload: unknown,
  ) {
    const existing = await this.prisma.promotion.findUnique({
      where: { id: promotionId },
      include: {
        venue: {
          select: {
            id: true,
            ownerId: true,
          },
        },
      },
    });

    if (!existing) {
      throw new NotFoundException('Promotion not found');
    }

    if (
      user.role !== UserRole.ADMIN &&
      (!existing.venue || existing.venue.ownerId !== user.id)
    ) {
      throw new ForbiddenException('You do not own this promotion');
    }

    const rawBody = assertObjectBody(payload);
    if (rawBody.venueId !== undefined && rawBody.venueId !== existing.venueId) {
      throw new ForbiddenException('Promotion venue scope cannot be modified');
    }

    return this.applyPromotionUpdate(existing, payload);
  }

  private async requireOwnedVenue(venueId: string, user: AuthUser) {
    const venue = await this.prisma.venue.findUnique({
      where: { id: venueId },
      select: { id: true, ownerId: true },
    });

    if (!venue) {
      throw new NotFoundException('Venue not found');
    }

    if (user.role !== UserRole.ADMIN && venue.ownerId !== user.id) {
      throw new ForbiddenException('You do not own this venue');
    }

    return venue;
  }

  private async insertPromotion(
    createdBy: string,
    venueId: string | null,
    data: z.infer<typeof createPromotionSchema>,
  ) {
    try {
      return await this.prisma.promotion.create({
        data: {
          venueId,
          createdBy,
          type: data.type as unknown as PrismaPromotionType,
          code: data.type === PromotionType.VOUCHER_CODE ? (data.code ?? null) : null,
          name: data.name,
          description: data.description ?? null,
          discountType: data.discountType as unknown as PrismaDiscountType,
          discountValue: data.discountValue,
          maxDiscountVnd: data.maxDiscountVnd ?? null,
          minBookingAmountVnd: data.minBookingAmountVnd,
          maxUses: data.maxUses ?? null,
          perUserLimit: data.perUserLimit,
          startsAt: new Date(data.startsAt),
          endsAt: new Date(data.endsAt),
          isActive: data.isActive,
        },
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictException({
          code: 'PROMOTION_CODE_EXISTS',
          message: 'A promotion with this voucher code already exists',
        });
      }
      throw error;
    }
  }

  private async applyPromotionUpdate(existing: Promotion, payload: unknown) {
    assertObjectBody(payload);
    const parsed = updatePromotionSchema.safeParse(payload);
    if (!parsed.success) {
      throw new BadRequestException(formatZodIssues(parsed.error.issues));
    }

    const input = parsed.data;
    if (Object.keys(input).length === 0) {
      throw new BadRequestException('At least one updatable field must be provided');
    }

    const nextStartsAt = input.startsAt ? new Date(input.startsAt) : existing.startsAt;
    const nextEndsAt = input.endsAt ? new Date(input.endsAt) : existing.endsAt;
    if (nextEndsAt.getTime() <= nextStartsAt.getTime()) {
      throw new BadRequestException('endsAt must be strictly after startsAt');
    }

    const nextDiscountType =
      (input.discountType as unknown as PrismaDiscountType | undefined) ??
      existing.discountType;
    const nextDiscountValue = input.discountValue ?? existing.discountValue;
    if (
      nextDiscountType === PrismaDiscountType.PERCENTAGE &&
      (nextDiscountValue < 1 || nextDiscountValue > 90)
    ) {
      throw new BadRequestException('PERCENTAGE discountValue must be between 1 and 90');
    }

    if (
      input.maxUses !== undefined &&
      input.maxUses !== null &&
      input.maxUses < existing.usedCount
    ) {
      throw new BadRequestException(
        `maxUses (${input.maxUses}) cannot be less than current usedCount (${existing.usedCount})`,
      );
    }

    if (input.code !== undefined) {
      if (existing.type === PrismaPromotionType.AUTO_CAMPAIGN && input.code !== null) {
        throw new BadRequestException('code must not be set when type is AUTO_CAMPAIGN');
      }
      if (existing.type === PrismaPromotionType.VOUCHER_CODE && !input.code) {
        throw new BadRequestException('code is required when type is VOUCHER_CODE');
      }
    }

    const updateData: Prisma.PromotionUpdateInput = {};
    if (input.name !== undefined) updateData.name = input.name;
    if (input.description !== undefined) updateData.description = input.description;
    if (input.code !== undefined) updateData.code = input.code;
    if (input.discountType !== undefined) {
      updateData.discountType = input.discountType as unknown as PrismaDiscountType;
    }
    if (input.discountValue !== undefined) updateData.discountValue = input.discountValue;
    if (input.maxDiscountVnd !== undefined) updateData.maxDiscountVnd = input.maxDiscountVnd;
    if (input.minBookingAmountVnd !== undefined) {
      updateData.minBookingAmountVnd = input.minBookingAmountVnd;
    }
    if (input.maxUses !== undefined) updateData.maxUses = input.maxUses;
    if (input.perUserLimit !== undefined) updateData.perUserLimit = input.perUserLimit;
    if (input.startsAt !== undefined) updateData.startsAt = nextStartsAt;
    if (input.endsAt !== undefined) updateData.endsAt = nextEndsAt;
    if (input.isActive !== undefined) updateData.isActive = input.isActive;

    try {
      return await this.prisma.promotion.update({
        where: { id: existing.id },
        data: updateData,
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictException({
          code: 'PROMOTION_CODE_EXISTS',
          message: 'A promotion with this voucher code already exists',
        });
      }
      throw error;
    }
  }
}
