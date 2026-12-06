'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  CalendarBlank,
  CalendarCheck,
  CheckCircle,
  Clock,
  ClockCountdown,
  CreditCard,
  MapPin,
  Racquet,
  ShieldWarning,
  SignIn,
  Tag,
  WarningCircle,
  X,
  XCircle,
} from '@phosphor-icons/react';
import { BookingStatus, formatVnd } from '@pickleslot/shared';
import {
  CountdownTimer,
  computeRemainingSeconds,
} from '@/components/booking/countdown-timer';
import { AppShell } from '@/components/layout/app-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import { ApiError, apiFetch } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import {
  canCancelConfirmedBooking,
  formatBookingDateTimeRange,
  getSurfaceLabel,
  type BookingStatusValue,
  type CustomerBookingRecord,
} from '@/lib/booking-types';
import { cn } from '@/lib/cn';

type BookingFilterTab = 'ALL' | 'PENDING_PAYMENT' | 'CONFIRMED' | 'HISTORY';

const FILTER_TABS: Array<{ key: BookingFilterTab; label: string }> = [
  { key: 'ALL', label: 'Tất cả' },
  { key: 'PENDING_PAYMENT', label: 'Chờ thanh toán' },
  { key: 'CONFIRMED', label: 'Đã xác nhận' },
  { key: 'HISTORY', label: 'Lịch sử' },
];

function renderBookingStatusBadge(status: BookingStatusValue | BookingStatus) {
  switch (status) {
    case 'CONFIRMED':
      return (
        <Badge variant="available">
          <CheckCircle size={13} weight="fill" aria-hidden="true" />
          <span>Đã xác nhận</span>
        </Badge>
      );
    case 'PENDING_PAYMENT':
      return (
        <Badge variant="held">
          <ClockCountdown size={13} weight="fill" aria-hidden="true" />
          <span>Chờ thanh toán</span>
        </Badge>
      );
    case 'EXPIRED':
      return (
        <Badge variant="booked">
          <WarningCircle size={13} weight="fill" aria-hidden="true" />
          <span>Hết hạn giữ chỗ</span>
        </Badge>
      );
    case 'CANCELLED':
    default:
      return (
        <Badge variant="destructive">
          <XCircle size={13} weight="fill" aria-hidden="true" />
          <span>Đã hủy</span>
        </Badge>
      );
  }
}

function getCancelReasonText(reason: string | null): string | null {
  switch (reason) {
    case 'PAYMENT_FAILED':
      return 'Thanh toán thất bại';
    case 'PAYMENT_TIMEOUT':
      return 'Quá thời gian giữ chỗ';
    default:
      return reason;
  }
}

export default function MyBookingsPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user, isLoading: authLoading } = useAuth();
  const { pushToast } = useToast();

  const [activeTab, setActiveTab] = React.useState<BookingFilterTab>('ALL');
  const [nowMs, setNowMs] = React.useState<number>(() => Date.now());
  const [cancelTarget, setCancelTarget] =
    React.useState<CustomerBookingRecord | null>(null);
  const [isCancelling, setIsCancelling] = React.useState(false);
  const expiryRefreshTimersRef = React.useRef<
    Set<ReturnType<typeof setTimeout>>
  >(new Set());

  React.useEffect(() => {
    const timers = expiryRefreshTimersRef.current;
    return () => {
      timers.forEach((timerId) => clearTimeout(timerId));
      timers.clear();
    };
  }, []);

  const handleHoldExpired = React.useCallback(() => {
    setNowMs(Date.now());
    void queryClient.invalidateQueries({
      queryKey: ['my-bookings'],
    });
    const followUpTimer = setTimeout(() => {
      expiryRefreshTimersRef.current.delete(followUpTimer);
      void queryClient.invalidateQueries({
        queryKey: ['my-bookings'],
      });
    }, 1500);
    expiryRefreshTimersRef.current.add(followUpTimer);
  }, [queryClient]);

  React.useEffect(() => {
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 15_000);
    return () => clearInterval(timer);
  }, []);

  React.useEffect(() => {
    if (!authLoading && !user) {
      router.replace('/login?next=%2Fmy-bookings');
    }
  }, [authLoading, user, router]);

  React.useEffect(() => {
    if (!cancelTarget) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isCancelling) {
        setCancelTarget(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [cancelTarget, isCancelling]);

  const bookingsQuery = useQuery({
    queryKey: ['my-bookings'],
    queryFn: () => apiFetch<CustomerBookingRecord[]>('/api/bookings/me'),
    enabled: Boolean(user),
  });

  const allBookings = React.useMemo(
    () => bookingsQuery.data ?? [],
    [bookingsQuery.data],
  );

  const tabCounts = React.useMemo(() => {
    return {
      ALL: allBookings.length,
      PENDING_PAYMENT: allBookings.filter((b) => b.status === 'PENDING_PAYMENT')
        .length,
      CONFIRMED: allBookings.filter((b) => b.status === 'CONFIRMED').length,
      HISTORY: allBookings.filter(
        (b) => b.status === 'EXPIRED' || b.status === 'CANCELLED',
      ).length,
    };
  }, [allBookings]);

  const filteredBookings = React.useMemo(() => {
    switch (activeTab) {
      case 'PENDING_PAYMENT':
        return allBookings.filter((b) => b.status === 'PENDING_PAYMENT');
      case 'CONFIRMED':
        return allBookings.filter((b) => b.status === 'CONFIRMED');
      case 'HISTORY':
        return allBookings.filter(
          (b) => b.status === 'EXPIRED' || b.status === 'CANCELLED',
        );
      case 'ALL':
      default:
        return allBookings;
    }
  }, [allBookings, activeTab]);

  async function handleConfirmCancel(): Promise<void> {
    if (!cancelTarget) {
      return;
    }
    setIsCancelling(true);
    try {
      await apiFetch<CustomerBookingRecord>(
        `/api/bookings/${encodeURIComponent(cancelTarget.id)}/cancel`,
        {
          method: 'POST',
          body: {},
        },
      );

      const wasConfirmed = cancelTarget.status === 'CONFIRMED';
      pushToast({
        type: 'success',
        title: wasConfirmed ? 'Đã hủy lịch & hoàn tiền giả lập' : 'Đã hủy giữ chỗ',
        description: `Đơn ${cancelTarget.code} đã được hủy và giải phóng khung giờ.`,
      });

      setCancelTarget(null);
      await queryClient.invalidateQueries({ queryKey: ['my-bookings'] });
    } catch (error) {
      let message = 'Không thể hủy đơn lúc này. Vui lòng thử lại.';
      if (error instanceof ApiError) {
        if (error.code === 'CANCELLATION_WINDOW_PASSED') {
          message = 'Chỉ được hủy trước giờ chơi ít nhất 2 tiếng.';
        } else if (error.code === 'BOOKING_NOT_CANCELLABLE') {
          message = 'Đơn đặt sân này đã hết hạn hoặc đã được hủy trước đó.';
          await queryClient.invalidateQueries({ queryKey: ['my-bookings'] });
        } else {
          message = error.message;
        }
      }
      pushToast({
        type: 'error',
        title: 'Không thể hủy đặt chỗ',
        description: message,
      });
    } finally {
      setIsCancelling(false);
    }
  }

  return (
    <AppShell>
      <div className="flex flex-col gap-5 pb-8">
        <header className="flex flex-col gap-3 rounded-3xl border border-border bg-card p-5 shadow-soft sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-primary-hover text-primary-foreground dark:bg-primary">
                <CalendarCheck size={20} weight="bold" aria-hidden="true" />
              </span>
              <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                Đặt chỗ của tôi
              </h1>
            </div>
            <p className="mt-1.5 text-sm text-muted-foreground">
              Theo dõi giữ chỗ đang chờ thanh toán, lịch sân đã xác nhận và lịch sử đặt sân.
            </p>
          </div>

          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-primary-hover px-4 text-sm font-semibold text-primary-foreground shadow-soft transition-all hover:brightness-95 dark:bg-primary"
          >
            <Racquet size={18} weight="bold" aria-hidden="true" />
            <span>Đặt thêm sân mới</span>
          </Link>
        </header>

        {authLoading ? (
          <div className="flex flex-col gap-4">
            <Skeleton className="h-12 w-full max-w-xl rounded-2xl" />
            <Skeleton className="h-44 w-full rounded-2xl" />
            <Skeleton className="h-44 w-full rounded-2xl" />
          </div>
        ) : !user ? (
          <Card className="p-8 text-center">
            <div className="mx-auto flex max-w-md flex-col items-center gap-3">
              <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/15 text-primary-hover dark:text-primary">
                <SignIn size={24} weight="bold" aria-hidden="true" />
              </span>
              <h2 className="font-heading text-xl font-bold text-foreground">
                Vui lòng đăng nhập để xem đặt chỗ của bạn
              </h2>
              <p className="text-sm text-muted-foreground">
                Đang chuyển đến trang đăng nhập...
              </p>
              <Link
                href="/login?next=%2Fmy-bookings"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-primary-hover px-5 text-sm font-semibold text-primary-foreground dark:bg-primary"
              >
                <SignIn size={18} weight="bold" aria-hidden="true" />
                <span>Đăng nhập ngay</span>
              </Link>
            </div>
          </Card>
        ) : (
          <>
            {/* Filter Tabs */}
            <div
              role="tablist"
              aria-label="Lọc danh sách đặt chỗ"
              className="flex gap-2 overflow-x-auto pb-1"
            >
              {FILTER_TABS.map((tab) => {
                const isActive = activeTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setActiveTab(tab.key)}
                    className={cn(
                      'inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-xl border px-4 text-sm font-semibold transition-all',
                      isActive
                        ? 'border-primary bg-primary-hover text-primary-foreground shadow-soft dark:bg-primary'
                        : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground',
                    )}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={cn(
                        'inline-flex min-w-[22px] items-center justify-center rounded-full px-1.5 py-0.5 text-xs font-bold',
                        isActive
                          ? 'bg-white text-primary-hover dark:bg-[#0B1220] dark:text-primary'
                          : 'bg-muted text-foreground',
                      )}
                    >
                      {tabCounts[tab.key]}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Bookings List */}
            {bookingsQuery.isLoading ? (
              <div className="grid gap-4">
                <Skeleton className="h-48 w-full rounded-2xl" />
                <Skeleton className="h-48 w-full rounded-2xl" />
              </div>
            ) : bookingsQuery.isError ? (
              <Card className="border-destructive/40 p-6 text-center">
                <div className="mx-auto flex max-w-md flex-col items-center gap-3">
                  <WarningCircle
                    size={28}
                    weight="fill"
                    aria-hidden="true"
                    className="text-destructive"
                  />
                  <h2 className="font-heading text-xl font-bold text-foreground">
                    Không thể tải danh sách đặt chỗ
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    Vui lòng kiểm tra kết nối và thử tải lại.
                  </p>
                  <Button
                    type="button"
                    variant="primary"
                    onClick={() => void bookingsQuery.refetch()}
                  >
                    Tải lại danh sách
                  </Button>
                </div>
              </Card>
            ) : filteredBookings.length === 0 ? (
              <Card className="p-8 text-center">
                <div className="mx-auto flex max-w-md flex-col items-center gap-3">
                  <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
                    <CalendarBlank size={24} weight="bold" aria-hidden="true" />
                  </span>
                  <h2 className="font-heading text-xl font-bold text-foreground">
                    {activeTab === 'ALL'
                      ? 'Bạn chưa có đơn đặt sân nào'
                      : 'Không có đơn đặt sân trong mục này'}
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    Khám phá các cụm sân pickleball quanh bạn và chọn khung giờ phù hợp.
                  </p>
                  <Link
                    href="/"
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-primary-hover px-5 text-sm font-semibold text-primary-foreground dark:bg-primary"
                  >
                    <span>Khám phá sân ngay</span>
                    <ArrowRight size={16} weight="bold" aria-hidden="true" />
                  </Link>
                </div>
              </Card>
            ) : (
              <div className="grid gap-4">
                {filteredBookings.map((booking) => {
                  const timezone = booking.venue.timezone || 'Asia/Ho_Chi_Minh';
                  const { dateLabel, timeRangeLabel } =
                    formatBookingDateTimeRange(
                      booking.startTime,
                      booking.endTime,
                      timezone,
                    );

                  const isPendingHold = booking.status === 'PENDING_PAYMENT';
                  const isHoldStillActive =
                    isPendingHold &&
                    computeRemainingSeconds(booking.expiresAt, nowMs) > 0;
                  const displayedStatus =
                    isPendingHold && !isHoldStillActive
                      ? BookingStatus.EXPIRED
                      : booking.status;

                  const isConfirmed = booking.status === 'CONFIRMED';
                  const canCancelConfirmed =
                    isConfirmed &&
                    canCancelConfirmedBooking(booking.startTime, nowMs);

                  const isLatePayment =
                    booking.paymentTransaction?.status ===
                    'LATE_PAYMENT_NEEDS_REFUND';
                  const isRefunded =
                    booking.paymentTransaction?.status === 'REFUNDED';
                  const cancelReasonText = getCancelReasonText(
                    booking.cancelReason,
                  );

                  return (
                    <Card
                      key={booking.id}
                      className="overflow-hidden border-border/90"
                    >
                      <CardContent className="flex flex-col gap-4 p-5 sm:p-6">
                        {/* Card Top Header */}
                        <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-start sm:justify-between">
                          <div className="flex flex-col gap-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded-lg border border-border bg-muted px-2.5 py-0.5 font-mono text-xs font-bold text-foreground">
                                {booking.code}
                              </span>
                              {renderBookingStatusBadge(displayedStatus)}
                              {isRefunded ? (
                                <Badge variant="primary">
                                  <CheckCircle
                                    size={12}
                                    weight="fill"
                                    aria-hidden="true"
                                  />
                                  <span>Đã hoàn tiền giả lập</span>
                                </Badge>
                              ) : null}
                            </div>

                            <Link
                              href={`/venues/${booking.venue.slug}`}
                              className="font-heading text-xl font-bold text-foreground transition-colors hover:text-primary-hover dark:hover:text-primary"
                            >
                              {booking.venue.name}
                            </Link>

                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                              <span className="inline-flex items-center gap-1">
                                <Racquet
                                  size={14}
                                  weight="bold"
                                  aria-hidden="true"
                                />
                                <strong className="font-semibold text-foreground">
                                  {booking.court.name}
                                </strong>{' '}
                                ({getSurfaceLabel(booking.court.surfaceType)})
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <MapPin
                                  size={14}
                                  weight="bold"
                                  aria-hidden="true"
                                />
                                <span>
                                  {booking.venue.district}, {booking.venue.city}
                                </span>
                              </span>
                            </div>
                          </div>

                          <div className="flex flex-col items-start gap-2 sm:items-end">
                            <div className="inline-flex items-center gap-2 rounded-xl border border-border bg-muted/60 px-3 py-2 text-sm font-semibold text-foreground">
                              <Clock
                                size={16}
                                weight="bold"
                                aria-hidden="true"
                                className="text-primary-hover dark:text-primary"
                              />
                              <span>
                                {timeRangeLabel} • {dateLabel}
                              </span>
                            </div>

                            {isHoldStillActive ? (
                              <CountdownTimer
                                expiresAt={booking.expiresAt}
                                compact
                                onExpired={handleHoldExpired}
                              />
                            ) : null}
                          </div>
                        </div>

                        {/* Late Payment Notice */}
                        {isLatePayment ? (
                          <div
                            role="alert"
                            className="flex items-start gap-2.5 rounded-xl border border-held/50 bg-held/15 px-3.5 py-3 text-sm font-medium text-[#92400E] dark:text-[#FBBF24]"
                          >
                            <ShieldWarning
                              size={20}
                              weight="fill"
                              aria-hidden="true"
                              className="mt-0.5 shrink-0"
                            />
                            <span>
                              Thanh toán muộn sau khi hết giữ chỗ — đang chờ Admin hoàn tiền
                            </span>
                          </div>
                        ) : null}

                        {cancelReasonText && booking.status !== 'CONFIRMED' ? (
                          <p className="text-xs text-muted-foreground">
                            Ghi chú:{' '}
                            <span className="font-medium text-foreground">
                              {cancelReasonText}
                            </span>
                          </p>
                        ) : null}

                        {/* Price Breakdown + Actions Footer */}
                        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
                          <div className="flex flex-col gap-1.5 rounded-xl border border-border bg-muted/40 px-3.5 py-3 text-xs sm:min-w-[290px]">
                            <div className="flex items-center justify-between gap-4">
                              <span className="text-muted-foreground">
                                Tạm tính
                              </span>
                              <span className="font-semibold text-foreground">
                                {formatVnd(booking.subtotalPriceVnd)}
                              </span>
                            </div>

                            {booking.discountAmountVnd > 0 ? (
                              <div className="flex items-center justify-between gap-4">
                                <span className="inline-flex items-center gap-1 font-medium text-accent-hover dark:text-accent">
                                  <Tag size={13} weight="fill" aria-hidden="true" />
                                  <span>
                                    {booking.appliedPromotion?.code
                                      ? `Mã ${booking.appliedPromotion.code}`
                                      : booking.appliedPromotion?.name ??
                                        'Khuyến mãi'}
                                  </span>
                                </span>
                                <span className="font-semibold text-accent-hover dark:text-accent">
                                  -{formatVnd(booking.discountAmountVnd)}
                                </span>
                              </div>
                            ) : null}

                            <div className="flex items-center justify-between gap-4 border-t border-border pt-1.5 text-sm">
                              <span className="font-semibold text-foreground">
                                Tổng cộng
                              </span>
                              <span className="font-heading text-lg font-bold text-foreground">
                                {formatVnd(booking.totalPriceVnd)}
                              </span>
                            </div>
                          </div>

                          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end">
                            {isHoldStillActive &&
                            booking.paymentTransaction?.paymentCode ? (
                              <>
                                <Link
                                  href={`/mock-pay/${encodeURIComponent(booking.paymentTransaction.paymentCode)}`}
                                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-accent-hover px-4 text-sm font-semibold text-accent-foreground shadow-soft transition-all hover:brightness-95 dark:bg-accent"
                                >
                                  <CreditCard
                                    size={18}
                                    weight="bold"
                                    aria-hidden="true"
                                  />
                                  <span>Tiếp tục thanh toán</span>
                                </Link>
                                <Button
                                  type="button"
                                  variant="outline"
                                  onClick={() => setCancelTarget(booking)}
                                  className="border-destructive/50 text-[#B91C1C] hover:bg-destructive/10 dark:text-[#FCA5A5]"
                                >
                                  <XCircle
                                    size={18}
                                    weight="bold"
                                    aria-hidden="true"
                                  />
                                  <span>Hủy giữ chỗ</span>
                                </Button>
                              </>
                            ) : null}

                            {isConfirmed ? (
                              <div className="flex flex-col items-start gap-1.5 sm:items-end">
                                <Button
                                  type="button"
                                  variant="outline"
                                  disabled={!canCancelConfirmed}
                                  onClick={() => setCancelTarget(booking)}
                                  className={cn(
                                    canCancelConfirmed
                                      ? 'border-destructive/50 text-[#B91C1C] hover:bg-destructive/10 dark:text-[#FCA5A5]'
                                      : undefined,
                                  )}
                                >
                                  <XCircle
                                    size={18}
                                    weight="bold"
                                    aria-hidden="true"
                                  />
                                  <span>Hủy lịch (Hoàn tiền giả lập)</span>
                                </Button>
                                {!canCancelConfirmed ? (
                                  <p className="text-xs font-medium text-muted-foreground">
                                    Chỉ được hủy trước giờ chơi ít nhất 2 tiếng
                                  </p>
                                ) : null}
                              </div>
                            ) : null}

                            {(booking.status === 'EXPIRED' ||
                              booking.status === 'CANCELLED' ||
                              (isPendingHold && !isHoldStillActive)) ? (
                              <Link
                                href={`/venues/${booking.venue.slug}`}
                                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-semibold text-foreground transition-colors hover:bg-muted"
                              >
                                <span>Đặt lại tại cụm sân</span>
                                <ArrowRight
                                  size={16}
                                  weight="bold"
                                  aria-hidden="true"
                                />
                              </Link>
                            ) : null}
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      {/* Cancel Confirmation Dialog */}
      {cancelTarget ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1220]/60 p-4 backdrop-blur-sm"
          onClick={() => {
            if (!isCancelling) {
              setCancelTarget(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="cancel-dialog-title"
            className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-soft-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-destructive/15 text-[#B91C1C] dark:text-[#FCA5A5]">
                  <WarningCircle size={22} weight="fill" aria-hidden="true" />
                </span>
                <h2
                  id="cancel-dialog-title"
                  className="font-heading text-xl font-bold text-foreground"
                >
                  {cancelTarget.status === 'CONFIRMED'
                    ? 'Xác nhận hủy lịch đã đặt?'
                    : 'Xác nhận hủy giữ chỗ?'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                disabled={isCancelling}
                aria-label="Đóng hộp thoại"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X size={18} weight="bold" />
              </button>
            </div>

            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              {cancelTarget.status === 'CONFIRMED' ? (
                <>
                  Bạn sắp hủy đơn{' '}
                  <strong className="font-mono text-foreground">
                    {cancelTarget.code}
                  </strong>{' '}
                  tại <strong>{cancelTarget.venue.name}</strong> ({cancelTarget.court.name}).
                  Khung giờ sẽ được giải phóng ngay và hệ thống ghi nhận{' '}
                  <strong>hoàn tiền giả lập {formatVnd(cancelTarget.totalPriceVnd)}</strong>.
                </>
              ) : (
                <>
                  Bạn sắp hủy giữ chỗ đơn{' '}
                  <strong className="font-mono text-foreground">
                    {cancelTarget.code}
                  </strong>{' '}
                  tại <strong>{cancelTarget.venue.name}</strong>. Khung giờ sẽ được giải phóng
                  ngay cho người chơi khác.
                </>
              )}
            </p>

            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                disabled={isCancelling}
                onClick={() => setCancelTarget(null)}
              >
                Giữ lại đơn
              </Button>
              <Button
                type="button"
                variant="destructive"
                isLoading={isCancelling}
                onClick={() => void handleConfirmCancel()}
              >
                {cancelTarget.status === 'CONFIRMED'
                  ? 'Xác nhận hủy & hoàn tiền'
                  : 'Xác nhận hủy giữ chỗ'}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </AppShell>
  );
}
