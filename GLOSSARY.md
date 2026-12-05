# PickleSlot

A multi-venue Pickleball court booking domain covering venue operations, time-based pricing, reservations, promotions, and payment settlement.

## Language

**User**:
A registered person interacting with PickleSlot as a player, venue owner, or platform administrator.
_Avoid_: Account, Member, Client, Operator

**Venue**:
A physical Pickleball facility owned by a single owner, with its own operating hours, local timezone, and hold window.
_Avoid_: Club, Facility, Complex, Location

**Court**:
An individual playable Pickleball court belonging to a venue, with a specific surface type and active availability status.
_Avoid_: Pitch, Field, Lane, Slot

**PricingRule**:
An hourly rate defined for a specific local time window and day type (weekday or weekend), either as a venue default or a court-level override.
_Avoid_: Tariff, FeeSchedule, RateCard

**CourtBlock**:
A scheduled unavailability period placed on a court by a venue owner for maintenance, walk-in play, or tournaments.
_Avoid_: Blackout, Hold, Lock, Freeze

**Booking**:
A customer reservation for a continuous time range on a single court, moving from an unpaid hold to confirmed, expired, or cancelled.
_Avoid_: Order, Reservation, Ticket, Appointment

**Promotion**:
A time-bounded discount offer, either an automatic campaign applied to eligible bookings or a voucher code with optional usage caps.
_Avoid_: Coupon, Deal, DiscountRule

**PromotionRedemption**:
A single usage record linking a promotion to a booking, tracking whether the discount quota is currently reserved, consumed, or released.
_Avoid_: VoucherClaim, DiscountLog, UsageEntry

**PaymentTransaction**:
A payment attempt associated with a booking that tracks the charged amount, gateway reference, and settlement or refund state.
_Avoid_: Charge, Invoice, Receipt, Payout

**WebhookEvent**:
An inbound payment notification received from an external payment provider and retained to guarantee each provider event is processed at most once.
_Avoid_: Callback, Notification, Signal
