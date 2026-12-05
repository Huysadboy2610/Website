'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarBlank,
  Clock,
  EnvelopeSimple,
  Phone,
  Racquet,
  ShieldWarning,
  Tag,
  User,
  WarningCircle,
  X,
  XCircle,
} from '@phosphor-icons/react';
import { formatVnd } from '@pickleslot/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import { ApiError, apiFetch } from '@/lib/api-client';
import {
  formatBookingDateTimeRange,
  type BookingStatusValue,
} from '@/lib/booking-types';
import { cn } from '@/lib/cn';
import {
  formatDateTimeVi,
  getBookingStatusMeta,
  type DashboardBookingRecord,
  type OwnerVenueRecord,
  type ReconciliationItem,
} from '@/lib/dashboard-types';

type OwnerBookingFilterStatus = 'ALL' | BookingStatusValue;

const STATUS_TABS: Array<{ key: OwnerBookingFilterStatus; label: string }> = [
  { key: 'ALL', label: 'Tất cả' },
  { key: 'CONFIRMED', label: 'Đã xác nhận' },
  { key: 'PENDING_PAYMENT', label: 'Chờ thanh toán' },
  { key: 'CANCELLED', label: 'Đã hủy' },
  { key: 'EXPIRED', label: 'Hết hạn' },
];

export default function OwnerBookingsPage() {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  const [selectedVenueId, setSelectedVenueId] = React.useState('');
  const [statusFilter, setStatusFilter] =
    React.useState<OwnerBookingFilterStatus>('ALL');
  const [cancelTarget, setCancelTarget] =
    React.useState<DashboardBookingRecord | null>(null);
  const [cancelReason, setCancelReason] = React.useState('');
  const [cancelError, setCancelError] = React.useState<string | null>(null);

  const venuesQuery = useQuery({
    queryKey: ['owner-venues'],
    queryFn: () => apiFetch<OwnerVenueRecord[]>('/api/owner/venues'),
  });

  const lateAlertsQuery = useQuery({
    queryKey: ['owner-late-payment-alerts'],
    queryFn: () =>
      apiFetch<ReconciliationItem[]>(
        '/api/owner/late-payment-alerts?status=LATE_PAYMENT_NEEDS_REFUND',
      ),
  });

  const bookingsQuery = useQuery({
    queryKey: ['owner-bookings', selectedVenueId, statusFilter],
    queryFn: () => {
      const params = new URLSearchParams();
      if (selectedVenueId) params.set('venueId', selectedVenueId);
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      const qs = params.toString();
      return apiFetch<DashboardBookingRecord[]>(
        `/api/owner/bookings${qs ? `?${qs}` : ''}`,
      );
    },
  });

  const cancelMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      apiFetch<DashboardBookingRecord>(
        `/api/bookings/${encodeURIComponent(id)}/cancel`,
        {
          method: 'POST',
          body: { reason },
        },
      ),
    onSuccess: (updated) => {
      pushToast({
        type: 'success',
        title: 'Đã hủy đơn đặt sân',
        description: `Đơn ${updated.code} đã được hủy và hoàn tiền giả lập nếu đã thanh toán.`,
      });
      setCancelTarget(null);
      setCancelReason('');
      setCancelError(null);
      void queryClient.invalidateQueries({ queryKey: ['owner-bookings'] });
      void queryClient.invalidateQueries({ queryKey: ['owner-analytics'] });
    },
    onError: (error) => {
      setCancelError(
        error instanceof ApiError
          ? error.code === 'CANCEL_REASON_REQUIRED'
            ? 'Vui lòng nhập lý do hủy đơn.'
            : error.message
          : 'Không thể hủy đơn lúc này.',
      );
    },
  });

  React.useEffect(() => {
    if (!cancelTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !cancelMutation.isPending) {
        setCancelTarget(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cancelTarget, cancelMutation.isPending]);

  function handleConfirmCancel(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!cancelTarget) return;
    const trimmed = cancelReason.trim();
    if (trimmed.length < 3) {
      setCancelError('Vui lòng nhập lý do hủy đơn (tối thiểu 3 ký tự).');
      return;
    }
    setCancelError(null);
    cancelMutation.mutate({ id: cancelTarget.id, reason: trimmed });
  }

  const lateAlerts = lateAlertsQuery.data ?? [];
  const bookings = bookingsQuery.data ?? [];

  return (
    <div className="flex flex-col gap-5">
      {/* Header */}
      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 shadow-soft sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-heading text-2xl font-bold text-foreground sm:text-3xl">
            Quản lý đơn đặt sân
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Theo dõi lịch đặt của người chơi, kiểm tra trạng thái thanh toán và hủy đơn có lý do khi cần thiết.
          </p>
        </div>

        <div className="flex flex-col gap-1 sm:min-w-[230px]">
          <label
            htmlFor="owner-bookings-venue"
            className="text-xs font-semibold text-muted-foreground"
          >
            Lọc theo cụm sân
          </label>
          <select
            id="owner-bookings-venue"
            value={selectedVenueId}
            onChange={(e) => setSelectedVenueId(e.target.value)}
            className="min-h-[44px] rounded-xl border border-border bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <option value="">Tất cả cụm sân của tôi</option>
            {(venuesQuery.data ?? []).map((venue) => (
              <option key={venue.id} value={venue.id}>
                {venue.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Read-only Amber Late-Payment Alerts Banner */}
      {lateAlerts.length > 0 ? (
        <div
          role="region"
          aria-label="Cảnh báo thanh toán muộn"
          className="flex flex-col gap-3 rounded-2xl border border-held/50 bg-held/15 p-4 text-sm text-[#92400E] dark:text-[#FBBF24]"
        >
          <div className="flex items-start gap-2.5">
            <ShieldWarning
              size={22}
              weight="fill"
              className="mt-0.5 shrink-0"
            />
            <div>
              <p className="font-bold">
                Có {lateAlerts.length} giao dịch thanh toán muộn sau khi hết giờ giữ chỗ tại cụm sân của bạn
              </p>
              <p className="mt-0.5 text-xs opacity-90">
                Thông báo chỉ xem — Quản trị viên PickleSlot sẽ đối soát và xác nhận hoàn tiền cho người chơi. Khung giờ đã được giải phóng để tránh trùng lịch.
              </p>
            </div>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            {lateAlerts.map((alert) => (
              <div
                key={alert.id}
                className="rounded-xl border border-held/40 bg-card/80 px-3.5 py-2.5 text-xs text-foreground"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-bold">
                    {alert.booking.code}
                  </span>
                  <span className="font-bold text-[#92400E] dark:text-[#FBBF24]">
                    {formatVnd(alert.amountVnd)}
                  </span>
                </div>
                <p className="mt-1 text-muted-foreground">
                  {alert.booking.venue.name} • {alert.booking.court.name} •{' '}
                  {alert.booking.customer.fullName}
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Mã GD: <span className="font-mono">{alert.paymentCode}</span>{' '}
                  • Thanh toán lúc {formatDateTimeVi(alert.paidAt)}
                </p>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* Status Filter Tabs */}
      <div
        role="tablist"
        aria-label="Lọc trạng thái đơn đặt"
        className="flex gap-2 overflow-x-auto pb-1"
      >
        {STATUS_TABS.map((tab) => {
          const active = statusFilter === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setStatusFilter(tab.key)}
              className={cn(
                'inline-flex min-h-[44px] shrink-0 items-center rounded-xl border px-4 text-sm font-semibold transition-colors',
                active
                  ? 'border-primary bg-primary-hover text-primary-foreground shadow-soft dark:bg-primary'
                  : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Bookings List */}
      {bookingsQuery.isLoading ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-32 w-full rounded-2xl" />
          <Skeleton className="h-32 w-full rounded-2xl" />
        </div>
      ) : bookingsQuery.isError ? (
        <Card className="border-destructive/40 p-6 text-center">
          <p className="text-sm font-semibold text-foreground">
            Không thể tải danh sách đơn đặt sân.
          </p>
          <Button
            variant="outline"
            className="mt-3"
            onClick={() => void bookingsQuery.refetch()}
          >
            Thử lại
          </Button>
        </Card>
      ) : bookings.length === 0 ? (
        <Card className="p-8 text-center">
          <div className="mx-auto flex max-w-md flex-col items-center gap-2">
            <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
              <CalendarBlank size={24} weight="bold" />
            </span>
            <p className="font-heading text-xl font-bold text-foreground">
              Chưa có đơn đặt sân nào phù hợp bộ lọc
            </p>
            <p className="text-sm text-muted-foreground">
              Thử đổi trạng thái hoặc chọn cụm sân khác để xem lịch đặt.
            </p>
          </div>
        </Card>
      ) : (
        <>
          {/* Desktop Table */}
          <Card className="hidden overflow-hidden md:block">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/60 text-xs uppercase tracking-wider text-muted-foreground">
                    <th className="px-4 py-3 font-semibold">Mã đơn</th>
                    <th className="px-4 py-3 font-semibold">Cụm sân & Sân</th>
                    <th className="px-4 py-3 font-semibold">Khách hàng</th>
                    <th className="px-4 py-3 font-semibold">Thời gian chơi</th>
                    <th className="px-4 py-3 font-semibold">Thanh toán</th>
                    <th className="px-4 py-3 font-semibold">Trạng thái</th>
                    <th className="px-4 py-3 text-right font-semibold">
                      Thao tác
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {bookings.map((booking) => {
                    const statusMeta = getBookingStatusMeta(booking.status);
                    const { dateLabel, timeRangeLabel } =
                      formatBookingDateTimeRange(
                        booking.startTime,
                        booking.endTime,
                        booking.venue.timezone || 'Asia/Ho_Chi_Minh',
                      );
                    const canCancel =
                      booking.status === 'CONFIRMED' ||
                      booking.status === 'PENDING_PAYMENT';

                    return (
                      <tr
                        key={booking.id}
                        className="transition-colors hover:bg-muted/30"
                      >
                        <td className="px-4 py-3.5 align-top">
                          <span className="rounded-lg border border-border bg-muted px-2 py-0.5 font-mono text-xs font-bold text-foreground">
                            {booking.code}
                          </span>
                          {booking.cancelReason ? (
                            <p className="mt-1 max-w-[160px] text-xs text-muted-foreground">
                              Lý do: {booking.cancelReason}
                            </p>
                          ) : null}
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <p className="font-semibold text-foreground">
                            {booking.venue.name}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {booking.court.name}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <p className="font-semibold text-foreground">
                            {booking.customer.fullName}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {booking.customer.email}
                          </p>
                          {booking.customer.phone ? (
                            <p className="text-xs text-muted-foreground">
                              {booking.customer.phone}
                            </p>
                          ) : null}
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <p className="font-mono font-semibold text-foreground">
                            {timeRangeLabel}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {dateLabel}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <p className="font-heading text-base font-bold text-foreground">
                            {formatVnd(booking.totalPriceVnd)}
                          </p>
                          {booking.discountAmountVnd > 0 ? (
                            <p className="inline-flex items-center gap-1 text-xs text-accent-hover dark:text-accent">
                              <Tag size={12} weight="fill" />
                              <span>-{formatVnd(booking.discountAmountVnd)}</span>
                            </p>
                          ) : null}
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <Badge variant={statusMeta.variant}>
                            {statusMeta.label}
                          </Badge>
                        </td>
                        <td className="px-4 py-3.5 align-top text-right">
                          {canCancel ? (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setCancelTarget(booking);
                                setCancelReason('');
                                setCancelError(null);
                              }}
                              className="border-destructive/50 text-[#B91C1C] hover:bg-destructive/10 dark:text-[#FCA5A5]"
                            >
                              <XCircle size={16} weight="bold" />
                              <span>Hủy đơn</span>
                            </Button>
                          ) : (
                            <span className="text-xs text-muted-foreground">
                              —
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Mobile Stacked Cards */}
          <div className="grid gap-3 md:hidden">
            {bookings.map((booking) => {
              const statusMeta = getBookingStatusMeta(booking.status);
              const { dateLabel, timeRangeLabel } = formatBookingDateTimeRange(
                booking.startTime,
                booking.endTime,
                booking.venue.timezone || 'Asia/Ho_Chi_Minh',
              );
              const canCancel =
                booking.status === 'CONFIRMED' ||
                booking.status === 'PENDING_PAYMENT';

              return (
                <Card key={booking.id}>
                  <CardContent className="flex flex-col gap-3 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-lg border border-border bg-muted px-2 py-0.5 font-mono text-xs font-bold text-foreground">
                          {booking.code}
                        </span>
                        <Badge variant={statusMeta.variant}>
                          {statusMeta.label}
                        </Badge>
                      </div>
                      <span className="font-heading text-lg font-bold text-foreground">
                        {formatVnd(booking.totalPriceVnd)}
                      </span>
                    </div>

                    <div className="flex flex-col gap-1 text-xs">
                      <p className="font-semibold text-foreground">
                        {booking.venue.name}
                      </p>
                      <div className="flex flex-wrap items-center gap-3 text-muted-foreground">
                        <span className="inline-flex items-center gap-1">
                          <Racquet size={13} weight="bold" />
                          <span>{booking.court.name}</span>
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono font-semibold text-foreground">
                          <Clock size={13} weight="bold" />
                          <span>
                            {timeRangeLabel} • {dateLabel}
                          </span>
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-col gap-1 rounded-xl border border-border bg-muted/40 p-2.5 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                        <User size={13} weight="bold" />
                        <span>{booking.customer.fullName}</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <EnvelopeSimple size={13} />
                        <span className="truncate">{booking.customer.email}</span>
                      </span>
                      {booking.customer.phone ? (
                        <span className="inline-flex items-center gap-1.5">
                          <Phone size={13} />
                          <span>{booking.customer.phone}</span>
                        </span>
                      ) : null}
                    </div>

                    {booking.cancelReason ? (
                      <p className="text-xs text-muted-foreground">
                        Lý do hủy:{' '}
                        <span className="font-medium text-foreground">
                          {booking.cancelReason}
                        </span>
                      </p>
                    ) : null}

                    {canCancel ? (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setCancelTarget(booking);
                          setCancelReason('');
                          setCancelError(null);
                        }}
                        className="w-full border-destructive/50 text-[#B91C1C] hover:bg-destructive/10 dark:text-[#FCA5A5]"
                      >
                        <XCircle size={16} weight="bold" />
                        <span>Hủy đơn có lý do</span>
                      </Button>
                    ) : null}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </>
      )}

      {/* Cancel-with-Reason Modal */}
      {cancelTarget ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1220]/60 p-4 backdrop-blur-sm"
          onClick={() => {
            if (!cancelMutation.isPending) {
              setCancelTarget(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="owner-cancel-modal-title"
            className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-soft-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-destructive/15 text-[#B91C1C] dark:text-[#FCA5A5]">
                  <WarningCircle size={22} weight="fill" />
                </span>
                <h2
                  id="owner-cancel-modal-title"
                  className="font-heading text-xl font-bold text-foreground"
                >
                  Hủy đơn đặt sân {cancelTarget.code}
                </h2>
              </div>
              <button
                type="button"
                disabled={cancelMutation.isPending}
                onClick={() => setCancelTarget(null)}
                aria-label="Đóng hộp thoại"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-muted-foreground hover:bg-muted"
              >
                <X size={18} weight="bold" />
              </button>
            </div>

            <p className="mt-3 text-sm text-muted-foreground">
              Khách hàng:{' '}
              <strong className="text-foreground">
                {cancelTarget.customer.fullName}
              </strong>{' '}
              ({cancelTarget.court.name} —{' '}
              {formatVnd(cancelTarget.totalPriceVnd)}).
              {cancelTarget.status === 'CONFIRMED'
                ? ' Hệ thống sẽ tự động ghi nhận hoàn tiền giả lập và giải phóng khung giờ.'
                : ' Khung giờ giữ chỗ sẽ được giải phóng ngay.'}
            </p>

            <form
              onSubmit={handleConfirmCancel}
              className="mt-4 flex flex-col gap-3"
              noValidate
            >
              {cancelError ? (
                <div
                  role="alert"
                  className="rounded-xl border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs font-semibold text-[#B91C1C] dark:text-[#FCA5A5]"
                >
                  {cancelError}
                </div>
              ) : null}

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="owner-cancel-reason"
                  className="text-sm font-semibold text-foreground"
                >
                  Lý do hủy đơn <span className="text-destructive">*</span>
                </label>
                <textarea
                  id="owner-cancel-reason"
                  rows={3}
                  required
                  placeholder="Ví dụ: Mưa lớn gây trơn trượt mặt sân ngoài trời, đã liên hệ khách đổi giờ..."
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  className="w-full rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                />
              </div>

              <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button
                  type="button"
                  variant="outline"
                  disabled={cancelMutation.isPending}
                  onClick={() => setCancelTarget(null)}
                >
                  Đóng
                </Button>
                <Button
                  type="submit"
                  variant="destructive"
                  isLoading={cancelMutation.isPending}
                >
                  Xác nhận hủy đơn
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
