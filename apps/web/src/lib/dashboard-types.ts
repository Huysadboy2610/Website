import type {
  BookingStatusValue,
  CustomerBookingRecord,
  DiscountTypeValue,
  PaymentStatusValue,
  PromotionTypeValue,
  SurfaceTypeValue,
} from './booking-types';

export type VenueStatusValue = 'PENDING_APPROVAL' | 'APPROVED' | 'SUSPENDED';
export type BlockReasonValue = 'MAINTENANCE' | 'WALK_IN' | 'TOURNAMENT';
export type DayTypeValue = 'WEEKDAY' | 'WEEKEND';
export type UserRoleValue = 'CUSTOMER' | 'OWNER' | 'ADMIN';

export interface OwnerCourtRecord {
  id: string;
  venueId: string;
  name: string;
  surfaceType: SurfaceTypeValue;
  displayOrder: number;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface OwnerPricingRuleRecord {
  id: string;
  venueId: string;
  courtId: string | null;
  dayType: DayTypeValue;
  startTime: string;
  endTime: string;
  pricePerHourVnd: number;
}

export interface OwnerVenueRecord {
  id: string;
  ownerId: string;
  name: string;
  slug: string;
  address: string;
  district: string;
  city: string;
  description: string | null;
  openTime: string;
  closeTime: string;
  timezone: string;
  status: VenueStatusValue;
  holdMinutes: number;
  createdAt: string;
  updatedAt: string;
  courts: OwnerCourtRecord[];
  pricingRules: OwnerPricingRuleRecord[];
  activeCourtsCount: number;
  hasWeekdayPricingCoverage: boolean;
  hasWeekendPricingCoverage: boolean;
}

export interface UpdateCourtResponse {
  court: OwnerCourtRecord;
  affectedActiveBookingsCount: number;
}

export interface CourtBlockRecord {
  id: string;
  courtId: string;
  createdBy: string;
  reason: BlockReasonValue;
  note: string | null;
  startTime: string;
  endTime: string;
  createdAt: string;
  court: {
    id: string;
    name: string;
  };
}

export interface PromotionManagementRecord {
  id: string;
  venueId: string | null;
  createdBy: string;
  type: PromotionTypeValue;
  code: string | null;
  name: string;
  description: string | null;
  discountType: DiscountTypeValue;
  discountValue: number;
  maxDiscountVnd: number | null;
  minBookingAmountVnd: number;
  maxUses: number | null;
  usedCount: number;
  perUserLimit: number;
  startsAt: string;
  endsAt: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  venue: {
    id: string;
    name: string;
    slug: string;
  } | null;
}

export interface DashboardBookingRecord extends CustomerBookingRecord {
  customer: {
    id: string;
    email: string;
    fullName: string;
    phone: string | null;
  };
}

export interface DailyRevenuePoint {
  date: string;
  revenueVnd: number;
  bookingsCount: number;
}

export interface OwnerAnalyticsResponse {
  from: string;
  to: string;
  venueId: string | null;
  totalRevenueVnd: number;
  totalDiscountVnd: number;
  confirmedCount: number;
  cancelledCount: number;
  expiredCount: number;
  pendingCount: number;
  utilizationPercent: number;
  dailyRevenue: DailyRevenuePoint[];
}

export interface TopVenueAnalyticsItem {
  venueId: string;
  name: string;
  slug: string;
  revenueVnd: number;
  confirmedCount: number;
}

export interface AdminAnalyticsResponse {
  from: string;
  to: string;
  platformGmvVnd: number;
  platformDiscountVnd: number;
  totalVenues: number;
  approvedVenuesCount: number;
  pendingVenuesCount: number;
  suspendedVenuesCount: number;
  totalUsers: number;
  unresolvedLatePaymentsCount: number;
  topVenues: TopVenueAnalyticsItem[];
}

export interface AdminVenueRecord {
  id: string;
  ownerId: string;
  name: string;
  slug: string;
  address: string;
  district: string;
  city: string;
  description: string | null;
  openTime: string;
  closeTime: string;
  timezone: string;
  status: VenueStatusValue;
  holdMinutes: number;
  createdAt: string;
  updatedAt: string;
  owner: {
    id: string;
    email: string;
    fullName: string;
  };
  activeCourtsCount: number;
  hasWeekdayPricingCoverage: boolean;
  hasWeekendPricingCoverage: boolean;
}

export interface UpdateVenueStatusResponse {
  venue: {
    id: string;
    status: VenueStatusValue;
  };
  affectedActiveBookingsCount: number;
}

export interface AdminUserRecord {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  role: UserRoleValue;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ReconciliationItem {
  id: string;
  bookingId: string;
  paymentCode: string;
  amountVnd: number;
  provider: string;
  status: Extract<PaymentStatusValue, 'LATE_PAYMENT_NEEDS_REFUND' | 'REFUNDED'>;
  paidAt: string | null;
  refundedAt: string | null;
  createdAt: string;
  updatedAt: string;
  booking: {
    id: string;
    code: string;
    status: BookingStatusValue;
    startTime: string;
    endTime: string;
    totalPriceVnd: number;
    expiresAt: string;
    cancelledAt: string | null;
    cancelReason: string | null;
    court: {
      id: string;
      name: string;
      surfaceType: string;
    };
    venue: {
      id: string;
      name: string;
      slug: string;
      ownerId: string;
      address: string;
      district: string;
      city: string;
    };
    customer: {
      id: string;
      email: string;
      fullName: string;
      phone: string | null;
    };
  };
}

export function getVenueStatusMeta(status: VenueStatusValue): {
  label: string;
  variant: 'available' | 'held' | 'destructive';
} {
  switch (status) {
    case 'APPROVED':
      return { label: 'Đã duyệt', variant: 'available' };
    case 'SUSPENDED':
      return { label: 'Tạm ngưng', variant: 'destructive' };
    case 'PENDING_APPROVAL':
    default:
      return { label: 'Chờ duyệt', variant: 'held' };
  }
}

export function getBlockReasonMeta(reason: BlockReasonValue): {
  label: string;
  variant: 'held' | 'primary' | 'available';
} {
  switch (reason) {
    case 'MAINTENANCE':
      return { label: 'Bảo trì sân', variant: 'held' };
    case 'TOURNAMENT':
      return { label: 'Giải đấu', variant: 'primary' };
    case 'WALK_IN':
    default:
      return { label: 'Khách vãng lai', variant: 'available' };
  }
}

export function getBookingStatusMeta(status: BookingStatusValue): {
  label: string;
  variant: 'available' | 'held' | 'booked' | 'destructive';
} {
  switch (status) {
    case 'CONFIRMED':
      return { label: 'Đã xác nhận', variant: 'available' };
    case 'PENDING_PAYMENT':
      return { label: 'Chờ thanh toán', variant: 'held' };
    case 'EXPIRED':
      return { label: 'Hết hạn giữ chỗ', variant: 'booked' };
    case 'CANCELLED':
    default:
      return { label: 'Đã hủy', variant: 'destructive' };
  }
}

export function getRoleMeta(role: UserRoleValue): {
  label: string;
  variant: 'primary' | 'available' | 'default';
} {
  switch (role) {
    case 'ADMIN':
      return { label: 'Quản trị viên', variant: 'primary' };
    case 'OWNER':
      return { label: 'Chủ cụm sân', variant: 'available' };
    case 'CUSTOMER':
    default:
      return { label: 'Người chơi', variant: 'default' };
  }
}

export function formatShortDateVi(isoDateOrTimestamp: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoDateOrTimestamp)) {
    const [, month, day] = isoDateOrTimestamp.split('-');
    return `${day}/${month}`;
  }
  const parsed = new Date(isoDateOrTimestamp);
  if (Number.isNaN(parsed.getTime())) {
    return isoDateOrTimestamp;
  }
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(parsed);
}

export function formatDateTimeVi(isoTimestamp: string | null): string {
  if (!isoTimestamp) {
    return '—';
  }
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) {
    return '—';
  }
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(parsed);
}

export function formatCompactVndAxis(value: number): string {
  if (value >= 1_000_000) {
    const millions = Math.round((value / 1_000_000) * 10) / 10;
    return `${millions}tr`;
  }
  if (value >= 1_000) {
    return `${Math.round(value / 1_000)}k`;
  }
  return `${value}đ`;
}

export function getDefaultDateRange(daysBack = 30): { from: string; to: string } {
  const now = new Date();
  const vnFormatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const to = vnFormatter.format(now);
  const from = vnFormatter.format(
    new Date(now.getTime() - daysBack * 24 * 60 * 60 * 1000),
  );
  return { from, to };
}

export function toVnIsoFromDateAndTime(dateStr: string, hhmm: string): string {
  if (hhmm === '24:00') {
    const [year, month, day] = dateStr.split('-').map((n) => Number.parseInt(n, 10));
    const nextUtc = new Date(Date.UTC(year, month - 1, day + 1));
    const y = nextUtc.getUTCFullYear();
    const m = String(nextUtc.getUTCMonth() + 1).padStart(2, '0');
    const d = String(nextUtc.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}T00:00:00+07:00`;
  }
  return `${dateStr}T${hhmm}:00+07:00`;
}

export function toVnIsoFromLocalDateTime(localDateTime: string): string {
  const trimmed = localDateTime.trim();
  if (!trimmed) {
    return '';
  }
  if (/[zZ]|[+-]\d{2}:\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  const withSeconds = trimmed.length === 16 ? `${trimmed}:00` : trimmed;
  return `${withSeconds}+07:00`;
}

export function getDefaultLocalDateTime(offsetDays = 0, time = '00:00'): string {
  const target = new Date(Date.now() + offsetDays * 24 * 60 * 60 * 1000);
  const vnDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(target);
  return `${vnDate}T${time}`;
}
