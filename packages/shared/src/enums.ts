export enum UserRole {
  CUSTOMER = 'CUSTOMER',
  OWNER = 'OWNER',
  ADMIN = 'ADMIN',
}

export enum VenueStatus {
  PENDING_APPROVAL = 'PENDING_APPROVAL',
  APPROVED = 'APPROVED',
  SUSPENDED = 'SUSPENDED',
}

export enum SurfaceType {
  INDOOR = 'INDOOR',
  OUTDOOR = 'OUTDOOR',
  COVERED = 'COVERED',
}

export enum DayType {
  WEEKDAY = 'WEEKDAY',
  WEEKEND = 'WEEKEND',
}

export enum BlockReason {
  MAINTENANCE = 'MAINTENANCE',
  WALK_IN = 'WALK_IN',
  TOURNAMENT = 'TOURNAMENT',
}

export enum BookingStatus {
  PENDING_PAYMENT = 'PENDING_PAYMENT',
  CONFIRMED = 'CONFIRMED',
  EXPIRED = 'EXPIRED',
  CANCELLED = 'CANCELLED',
}

export enum PaymentStatus {
  PENDING = 'PENDING',
  SUCCEEDED = 'SUCCEEDED',
  FAILED = 'FAILED',
  LATE_PAYMENT_NEEDS_REFUND = 'LATE_PAYMENT_NEEDS_REFUND',
  REFUNDED = 'REFUNDED',
}

export enum PromotionType {
  AUTO_CAMPAIGN = 'AUTO_CAMPAIGN',
  VOUCHER_CODE = 'VOUCHER_CODE',
}

export enum DiscountType {
  PERCENTAGE = 'PERCENTAGE',
  FIXED_VND = 'FIXED_VND',
}

export enum RedemptionStatus {
  RESERVED = 'RESERVED',
  CONSUMED = 'CONSUMED',
  RELEASED = 'RELEASED',
}
