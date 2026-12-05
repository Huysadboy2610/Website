import { formatVnd, toVenueLocalParts } from '@pickleslot/shared';
import type { SlotCell } from '@/components/booking/slot-selection';

export type DiscountTypeValue = 'PERCENTAGE' | 'FIXED_VND';
export type PromotionTypeValue = 'AUTO_CAMPAIGN' | 'VOUCHER_CODE';
export type SurfaceTypeValue = 'INDOOR' | 'OUTDOOR' | 'COVERED';

export interface ActiveCampaignSummary {
  id: string;
  venueId: string | null;
  name: string;
  description: string | null;
  discountType: DiscountTypeValue;
  discountValue: number;
  maxDiscountVnd: number | null;
  minBookingAmountVnd: number;
  startsAt: string;
  endsAt: string;
}

export interface ActivePromotionItem extends ActiveCampaignSummary {
  type: PromotionTypeValue;
  code: string | null;
  maxUses: number | null;
  usedCount: number;
  perUserLimit: number;
  isActive: boolean;
  venue: {
    id: string;
    name: string;
    slug: string;
  } | null;
}

export interface PublicVenueSummary {
  id: string;
  name: string;
  slug: string;
  address: string;
  district: string;
  city: string;
  description: string | null;
  openTime: string;
  closeTime: string;
  timezone: string;
  status: 'APPROVED' | 'PENDING_APPROVAL' | 'SUSPENDED';
  holdMinutes: number;
  activeCourtsCount: number;
  lowestPricePerHourVnd: number | null;
  activeAutoCampaigns: ActiveCampaignSummary[];
}

export interface PublicVenueCourt {
  id: string;
  venueId: string;
  name: string;
  surfaceType: SurfaceTypeValue;
  displayOrder: number;
  isActive: boolean;
}

export interface PublicPricingRule {
  id: string;
  venueId: string;
  courtId: string | null;
  dayType: 'WEEKDAY' | 'WEEKEND';
  startTime: string;
  endTime: string;
  pricePerHourVnd: number;
}

export interface PublicVenueDetail extends PublicVenueSummary {
  createdAt: string;
  updatedAt: string;
  courts: PublicVenueCourt[];
  pricingRules: PublicPricingRule[];
}

export interface AvailabilityCourtGrid {
  id: string;
  name: string;
  surfaceType: string;
  displayOrder: number;
  slots: SlotCell[];
}

export interface VenueAvailabilityResponse {
  venue: {
    id: string;
    slug: string;
    name: string;
    openTime: string;
    closeTime: string;
    timezone: string;
    holdMinutes: number;
  };
  date: string;
  dayType: 'WEEKDAY' | 'WEEKEND';
  courts: AvailabilityCourtGrid[];
}

export interface PreviewPromotionResponse {
  appliedPromotion: {
    id: string;
    name: string;
    code: string | null;
    type: PromotionTypeValue;
    discountAmountVnd: number;
  } | null;
  subtotalVnd: number;
  discountAmountVnd: number;
  totalPriceVnd: number;
}

export interface CreatedBookingResponse {
  id: string;
  code: string;
  status: 'PENDING_PAYMENT' | 'CONFIRMED' | 'EXPIRED' | 'CANCELLED';
  subtotalPriceVnd: number;
  discountAmountVnd: number;
  totalPriceVnd: number;
  expiresAt: string;
  startTime: string;
  endTime: string;
  paymentTransaction: {
    id: string;
    paymentCode: string;
    amountVnd: number;
    provider: string;
    status: string;
  } | null;
}

export interface CourtSlotUpdatedEvent {
  venueId: string;
  courtId: string;
  date: string;
  bookingId: string;
  status: 'PENDING_PAYMENT' | 'CONFIRMED' | 'EXPIRED' | 'CANCELLED';
  startTime: string;
  endTime: string;
}

export interface DateOption {
  dateStr: string;
  weekdayLabel: string;
  dayMonthLabel: string;
  isToday: boolean;
  isWeekend: boolean;
}

const WEEKDAY_LABELS_VI = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'] as const;

export function getTodayDateInTimezone(timezone = 'Asia/Ho_Chi_Minh'): string {
  return toVenueLocalParts(new Date(), timezone).dateStr;
}

export function buildNextDays(
  count = 14,
  timezone = 'Asia/Ho_Chi_Minh',
): DateOption[] {
  const todayStr = getTodayDateInTimezone(timezone);
  const [year, month, day] = todayStr
    .split('-')
    .map((segment) => Number.parseInt(segment, 10));

  return Array.from({ length: count }, (_, offset) => {
    const utcDate = new Date(Date.UTC(year, month - 1, day + offset, 0, 0, 0));
    const y = utcDate.getUTCFullYear();
    const m = String(utcDate.getUTCMonth() + 1).padStart(2, '0');
    const d = String(utcDate.getUTCDate()).padStart(2, '0');
    const weekdayIdx = utcDate.getUTCDay();

    return {
      dateStr: `${y}-${m}-${d}`,
      weekdayLabel: offset === 0 ? 'Hôm nay' : WEEKDAY_LABELS_VI[weekdayIdx],
      dayMonthLabel: `${d}/${m}`,
      isToday: offset === 0,
      isWeekend: weekdayIdx === 0 || weekdayIdx === 6,
    };
  });
}

export function formatPromotionTag(
  discountType: DiscountTypeValue,
  discountValue: number,
): string {
  if (discountType === 'PERCENTAGE') {
    return `-${discountValue}%`;
  }
  return `-${formatVnd(discountValue)}`;
}

export function getSurfaceLabel(surfaceType: string): string {
  switch (surfaceType) {
    case 'INDOOR':
      return 'Trong nhà';
    case 'COVERED':
      return 'Có mái che';
    case 'OUTDOOR':
    default:
      return 'Ngoài trời';
  }
}

export function formatShortPriceK(amountVnd: number): string {
  if (amountVnd <= 0) {
    return '0đ';
  }
  if (amountVnd % 1000 === 0) {
    return `${amountVnd / 1000}k`;
  }
  return formatVnd(amountVnd);
}

export function mapBookingApiError(
  code: string | undefined,
  fallbackMessage: string,
): string {
  switch (code) {
    case 'SLOT_BEING_HELD':
      return 'Khung giờ vừa có người giữ chỗ, vui lòng chọn khung khác.';
    case 'SLOT_ALREADY_TAKEN':
      return 'Khung giờ này đã có người đặt. Lịch sân vừa được cập nhật.';
    case 'SLOT_BLOCKED':
      return 'Khung giờ này hiện đang bị khóa bảo trì hoặc tổ chức sự kiện.';
    case 'PROMOTION_EXHAUSTED':
      return 'Mã ưu đãi hoặc chương trình giảm giá đã hết lượt sử dụng.';
    case 'PROMOTION_USER_LIMIT_REACHED':
      return 'Bạn đã sử dụng hết số lượt áp dụng cho mã ưu đãi này.';
    case 'PROMOTION_INVALID':
      return 'Mã giảm giá không hợp lệ, đã hết hạn hoặc chưa đạt giá trị đơn tối thiểu.';
    case 'START_TIME_IN_PAST':
      return 'Khung giờ bạn chọn đã qua. Vui lòng chọn khung giờ trong tương lai.';
    case 'OUTSIDE_OPERATING_HOURS':
      return 'Khung giờ nằm ngoài thời gian hoạt động của cụm sân.';
    case 'COURT_INACTIVE':
      return 'Sân này hiện đang tạm ngưng hoạt động.';
    default:
      return fallbackMessage || 'Không thể giữ chỗ lúc này. Vui lòng thử lại.';
  }
}

export function generateIdempotencyKey(): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export type BookingStatusValue =
  | 'PENDING_PAYMENT'
  | 'CONFIRMED'
  | 'EXPIRED'
  | 'CANCELLED';

export type PaymentStatusValue =
  | 'PENDING'
  | 'SUCCEEDED'
  | 'FAILED'
  | 'LATE_PAYMENT_NEEDS_REFUND'
  | 'REFUNDED';

export interface MockPaymentDetail {
  id: string;
  paymentCode: string;
  amountVnd: number;
  provider: string;
  status: PaymentStatusValue;
  paidAt: string | null;
  refundedAt: string | null;
  expiresAt: string;
  now: string;
  booking: {
    id: string;
    code: string;
    status: BookingStatusValue;
    startTime: string;
    endTime: string;
    subtotalPriceVnd: number;
    discountAmountVnd: number;
    totalPriceVnd: number;
    expiresAt: string;
    confirmedAt: string | null;
    cancelledAt: string | null;
    cancelReason: string | null;
    priceBreakdown: unknown;
  };
  court: {
    id: string;
    name: string;
    surfaceType: string;
    venueId: string;
  };
  venue: {
    id: string;
    name: string;
    slug: string;
    address: string;
    district: string;
    city: string;
    timezone: string;
    holdMinutes: number;
  };
  promotion: {
    id: string;
    name: string;
    code: string | null;
    type: PromotionTypeValue;
    discountType: DiscountTypeValue;
    discountValue: number;
    discountAmountVnd: number;
    redemptionStatus: string | null;
  } | null;
}

export type SimulateOutcomeValue = 'SUCCEEDED' | 'FAILED' | 'DUPLICATE_X3';

export interface SimulateWebhookAttempt {
  ok: true;
  idempotent: boolean;
  eventId: string;
  resultStatus?: string;
  bookingStatus?: BookingStatusValue;
  paymentStatus?: PaymentStatusValue;
}

export interface SimulateDuplicateResponse {
  eventId: string;
  outcome: 'DUPLICATE_X3';
  attempts: SimulateWebhookAttempt[];
}

export interface CustomerBookingRecord {
  id: string;
  code: string;
  courtId: string;
  venueId: string;
  customerId: string;
  startTime: string;
  endTime: string;
  subtotalPriceVnd: number;
  discountAmountVnd: number;
  totalPriceVnd: number;
  appliedPromotionId: string | null;
  priceBreakdown: unknown;
  status: BookingStatusValue;
  expiresAt: string;
  confirmedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  createdAt: string;
  updatedAt: string;
  court: {
    id: string;
    name: string;
    surfaceType: string;
    venueId: string;
  };
  venue: {
    id: string;
    name: string;
    slug: string;
    address: string;
    district: string;
    city: string;
    timezone: string;
    ownerId: string;
    openTime: string;
    closeTime: string;
    holdMinutes: number;
  };
  appliedPromotion: {
    id: string;
    name: string;
    code: string | null;
    type: PromotionTypeValue;
    discountType: DiscountTypeValue;
    discountValue: number;
  } | null;
  promotionRedemption: {
    id: string;
    promotionId: string;
    bookingId: string;
    customerId: string;
    discountAmountVnd: number;
    status: 'RESERVED' | 'CONSUMED' | 'RELEASED';
  } | null;
  paymentTransaction: {
    id: string;
    bookingId: string;
    paymentCode: string;
    amountVnd: number;
    provider: string;
    status: PaymentStatusValue;
    paidAt: string | null;
    refundedAt: string | null;
  } | null;
}

const TWO_HOURS_MS = 2 * 60 * 60 * 1000;

function formatMinutesHHMM(minutesFromMidnight: number): string {
  const hrs = Math.floor(minutesFromMidnight / 60);
  const mins = minutesFromMidnight % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

export function formatBookingDateTimeRange(
  startTimeIso: string,
  endTimeIso: string,
  timezone = 'Asia/Ho_Chi_Minh',
): { dateLabel: string; timeRangeLabel: string } {
  const startDate = new Date(startTimeIso);
  const endDate = new Date(endTimeIso);

  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
    return { dateLabel: '--/--/----', timeRangeLabel: '--:-- – --:--' };
  }

  const startLocal = toVenueLocalParts(startDate, timezone);
  const endLocal = toVenueLocalParts(endDate, timezone);

  const [year, month, day] = startLocal.dateStr.split('-');
  const weekdayFormatter = new Intl.DateTimeFormat('vi-VN', {
    timeZone: timezone,
    weekday: 'short',
  });
  const weekdayText = weekdayFormatter.format(startDate);

  const startHHMM = formatMinutesHHMM(startLocal.minutesFromMidnight);
  const endHHMM =
    endLocal.minutesFromMidnight === 0 && endLocal.dateStr !== startLocal.dateStr
      ? '24:00'
      : formatMinutesHHMM(endLocal.minutesFromMidnight);

  return {
    dateLabel: `${weekdayText}, ${day}/${month}/${year}`,
    timeRangeLabel: `${startHHMM} – ${endHHMM}`,
  };
}

export function canCancelConfirmedBooking(
  startTimeIso: string,
  nowMs = Date.now(),
): boolean {
  const startMs = Date.parse(startTimeIso);
  if (!Number.isFinite(startMs) || !Number.isFinite(nowMs)) {
    return false;
  }
  return startMs - nowMs >= TWO_HOURS_MS;
}

export function getSafeNextPath(
  rawNext: string | null | undefined,
): string | null {
  if (!rawNext) {
    return null;
  }
  const trimmed = rawNext.trim();
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.startsWith('/\\') ||
    /[\r\n]/.test(trimmed)
  ) {
    return null;
  }
  try {
    const parsed = new URL(trimmed, 'http://localhost');
    if (parsed.origin !== 'http://localhost') {
      return null;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}
