import { z } from 'zod';
import { DayType, DiscountType, PromotionType, UserRole } from './enums';

const HH_MM_START_REGEX = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const HH_MM_END_REGEX = /^(?:(?:[01]\d|2[0-3]):[0-5]\d|24:00)$/;
const VOUCHER_CODE_REGEX = /^[A-Z0-9]+$/;

export const registerSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(8),
  fullName: z.string().trim().min(2),
  phone: z.string().trim().optional(),
  role: z.enum([UserRole.CUSTOMER, UserRole.OWNER]).default(UserRole.CUSTOMER),
});

export const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

export const createBookingSchema = z.object({
  courtId: z.string().uuid(),
  startTime: z.string().datetime({ offset: true }),
  endTime: z.string().datetime({ offset: true }),
  voucherCode: z.string().trim().optional(),
});

export const pricingRuleInputSchema = z.object({
  startTime: z.string().regex(HH_MM_START_REGEX, 'startTime must be HH:MM'),
  endTime: z.string().regex(HH_MM_END_REGEX, 'endTime must be HH:MM or 24:00'),
  pricePerHourVnd: z.number().int().positive(),
});

export const upsertPricingScheduleSchema = z.object({
  courtId: z.string().uuid().nullable().optional(),
  dayType: z.nativeEnum(DayType),
  rules: z.array(pricingRuleInputSchema).min(1),
});

export const createPromotionSchema = z
  .object({
    venueId: z.string().uuid().nullable().optional(),
    type: z.nativeEnum(PromotionType),
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(VOUCHER_CODE_REGEX, 'code must be uppercase alphanumeric')
      .nullable()
      .optional(),
    name: z.string().trim().min(1),
    description: z.string().trim().optional(),
    discountType: z.nativeEnum(DiscountType),
    discountValue: z.number().int().positive(),
    maxDiscountVnd: z.number().int().positive().nullable().optional(),
    minBookingAmountVnd: z.number().int().min(0).default(0),
    maxUses: z.number().int().positive().nullable().optional(),
    perUserLimit: z.number().int().min(1).default(1),
    startsAt: z.string().datetime({ offset: true }),
    endsAt: z.string().datetime({ offset: true }),
    isActive: z.boolean().default(true),
  })
  .superRefine((data, ctx) => {
    if (Date.parse(data.endsAt) <= Date.parse(data.startsAt)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endsAt'],
        message: 'endsAt must be strictly after startsAt',
      });
    }

    if (data.type === PromotionType.VOUCHER_CODE && !data.code) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['code'],
        message: 'code is required when type is VOUCHER_CODE',
      });
    }

    if (data.type === PromotionType.AUTO_CAMPAIGN && data.code) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['code'],
        message: 'code must not be set when type is AUTO_CAMPAIGN',
      });
    }

    if (
      data.discountType === DiscountType.PERCENTAGE &&
      (data.discountValue < 1 || data.discountValue > 90)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['discountValue'],
        message: 'PERCENTAGE discountValue must be between 1 and 90',
      });
    }
  });

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type CreateBookingInput = z.infer<typeof createBookingSchema>;
export type UpsertPricingScheduleInput = z.infer<typeof upsertPricingScheduleSchema>;
export type CreatePromotionInput = z.infer<typeof createPromotionSchema>;
