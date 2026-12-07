'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Broadcast,
  Clock,
  ClockCountdown,
  Crown,
  Drop,
  MapPin,
  Racquet,
  Sparkle,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import { formatVnd } from '@pickleslot/shared';
import { CourtCalendarGrid } from '@/components/booking/court-calendar-grid';
import { DateStrip } from '@/components/booking/date-strip';
import {
  applySlotUpdateToCells,
  isSelectionValidDuration,
  reconcileSelectionAfterUpdate,
  toggleSlotSelection,
  type SelectedRange,
  type SlotCell,
} from '@/components/booking/slot-selection';
import { StickyBookingBar } from '@/components/booking/sticky-booking-bar';
import { AppShell } from '@/components/layout/app-shell';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import { ApiError, apiFetch } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import {
  buildNextDays,
  generateIdempotencyKey,
  getTodayDateInTimezone,
  mapBookingApiError,
  type CourtSlotUpdatedEvent,
  type CreatedBookingResponse,
  type PreviewPromotionResponse,
  type PublicVenueDetail,
  type VenueAvailabilityResponse,
} from '@/lib/booking-types';
import { cn } from '@/lib/cn';
import { inferCourtTier } from '@/lib/court-tier';
import { connectRealtimeSocket } from '@/lib/socket-client';

const FLAGSHIP_SLUG = 'thao-dien-pickleball-club';
const DEFAULT_TIMEZONE = 'Asia/Ho_Chi_Minh';

function SingleCourtBookingContent() {
  const params = useParams<{ id: string }>();
  const courtId = Array.isArray(params?.id) ? params.id[0] : params?.id ?? '';
  const searchParams = useSearchParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { pushToast } = useToast();

  const initialDate =
    searchParams.get('date') || getTodayDateInTimezone(DEFAULT_TIMEZONE);
  const initialStartParam = searchParams.get('start');
  const initialHoursParam = Number(searchParams.get('hours') || '0');

  const [selectedDate, setSelectedDate] = React.useState<string>(initialDate);
  const [selection, setSelection] = React.useState<SelectedRange | null>(null);
  const [hasAppliedInitialPrefill, setHasAppliedInitialPrefill] =
    React.useState(false);
  const [appliedVoucherCode, setAppliedVoucherCode] = React.useState<
    string | null
  >(null);
  const [voucherError, setVoucherError] = React.useState<string | null>(null);
  const [isApplyingVoucher, setIsApplyingVoucher] = React.useState(false);
  const [isSubmittingBooking, setIsSubmittingBooking] = React.useState(false);
  const [conflictAlert, setConflictAlert] = React.useState<string | null>(null);
  const [isRealtimeConnected, setIsRealtimeConnected] = React.useState(false);
  const [highlightedKeys, setHighlightedKeys] = React.useState<Set<string>>(
    () => new Set(),
  );

  const selectionRef = React.useRef<SelectedRange | null>(selection);
  React.useEffect(() => {
    selectionRef.current = selection;
  }, [selection]);

  const highlightTimersRef = React.useRef<ReturnType<typeof setTimeout>[]>([]);
  React.useEffect(() => {
    return () => {
      for (const timer of highlightTimersRef.current) {
        clearTimeout(timer);
      }
      highlightTimersRef.current = [];
    };
  }, []);

  const venueQuery = useQuery({
    queryKey: ['venue-detail', FLAGSHIP_SLUG],
    queryFn: () => apiFetch<PublicVenueDetail>(`/api/venues/${FLAGSHIP_SLUG}`),
  });

  const availabilityQuery = useQuery({
    queryKey: ['venue-availability', FLAGSHIP_SLUG, selectedDate],
    queryFn: () =>
      apiFetch<VenueAvailabilityResponse>(
        `/api/venues/${FLAGSHIP_SLUG}/availability?date=${encodeURIComponent(selectedDate)}`,
      ),
    enabled: selectedDate.length > 0,
    staleTime: 10_000,
  });

  const venueTimezone =
    venueQuery.data?.timezone ??
    availabilityQuery.data?.venue.timezone ??
    DEFAULT_TIMEZONE;

  const dateOptions = React.useMemo(
    () => buildNextDays(14, venueTimezone),
    [venueTimezone],
  );

  const selectedDateOption = React.useMemo(
    () =>
      dateOptions.find((item) => item.dateStr === selectedDate) ??
      dateOptions[0],
    [dateOptions, selectedDate],
  );

  const venueId =
    venueQuery.data?.id ?? availabilityQuery.data?.venue.id ?? null;

  const targetCourt = React.useMemo(() => {
    if (!availabilityQuery.data) return null;
    return (
      availabilityQuery.data.courts.find((c) => c.id === courtId) ?? null
    );
  }, [availabilityQuery.data, courtId]);

  // Pre-select slots if navigated from Home with ?date=...&start=...&hours=...
  React.useEffect(() => {
    if (
      hasAppliedInitialPrefill ||
      !targetCourt ||
      !initialStartParam ||
      !(initialHoursParam >= 1 && initialHoursParam <= 4)
    ) {
      return;
    }
    const slotsNeeded = Math.round(initialHoursParam * 2);
    const startIdx = targetCourt.slots.findIndex(
      (s) => s.localStartTime === initialStartParam,
    );
    if (startIdx >= 0 && startIdx + slotsNeeded <= targetCourt.slots.length) {
      const allAvailable = targetCourt.slots
        .slice(startIdx, startIdx + slotsNeeded)
        .every((s) => s.status === 'AVAILABLE');
      if (allAvailable) {
        setSelection({
          courtId: targetCourt.id,
          startIndex: startIdx,
          endIndex: startIdx + slotsNeeded - 1,
        });
      }
    }
    setHasAppliedInitialPrefill(true);
  }, [
    hasAppliedInitialPrefill,
    targetCourt,
    initialStartParam,
    initialHoursParam,
  ]);

  // Live Socket.IO room subscription
  React.useEffect(() => {
    if (!venueId || !selectedDate) return;

    const socket = connectRealtimeSocket();
    const roomPayload = { venueId, date: selectedDate };

    const handleConnect = () => {
      setIsRealtimeConnected(true);
      socket.emit('venue:join', roomPayload);
    };

    const handleDisconnect = () => {
      setIsRealtimeConnected(false);
    };

    const handleSlotUpdated = (event: CourtSlotUpdatedEvent) => {
      if (event.venueId !== venueId || event.date !== selectedDate) return;

      let updatedCourtSlots: SlotCell[] | null = null;
      let updatedIndices: number[] = [];

      queryClient.setQueryData<VenueAvailabilityResponse>(
        ['venue-availability', FLAGSHIP_SLUG, selectedDate],
        (previous) => {
          if (!previous) return previous;
          const nextCourts = previous.courts.map((court) => {
            if (court.id !== event.courtId) return court;
            const applied = applySlotUpdateToCells(court.slots, {
              status: event.status,
              startTime: event.startTime,
              endTime: event.endTime,
            });
            updatedCourtSlots = applied.cells;
            updatedIndices = applied.updatedIndices;
            return { ...court, slots: applied.cells };
          });
          return { ...previous, courts: nextCourts };
        },
      );

      if (updatedIndices.length > 0 && event.courtId === courtId) {
        const addedKeys = updatedIndices.map(
          (idx) => `${event.courtId}:${idx}`,
        );
        setHighlightedKeys((prev) => {
          const next = new Set(prev);
          for (const key of addedKeys) next.add(key);
          return next;
        });
        const timer = setTimeout(() => {
          setHighlightedKeys((prev) => {
            const next = new Set(prev);
            for (const key of addedKeys) next.delete(key);
            return next;
          });
        }, 2200);
        highlightTimersRef.current.push(timer);
      }

      if (updatedCourtSlots) {
        const reconciled = reconcileSelectionAfterUpdate(
          selectionRef.current,
          event.courtId,
          updatedCourtSlots,
        );
        if (reconciled.invalidated) {
          setSelection(null);
          setAppliedVoucherCode(null);
          setVoucherError(null);
          pushToast({
            type: 'warning',
            title: 'Khung giờ bạn chọn vừa được đặt',
            description:
              'Người chơi khác vừa giữ chỗ khung giờ này. Vui lòng chọn khung giờ trống khác.',
          });
        }
      }

      if (event.status === 'EXPIRED' || event.status === 'CANCELLED') {
        void queryClient.invalidateQueries({
          queryKey: ['venue-availability', FLAGSHIP_SLUG, selectedDate],
        });
      }
    };

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('court.slot.updated', handleSlotUpdated);

    if (socket.connected) {
      handleConnect();
    } else {
      socket.emit('venue:join', roomPayload);
    }

    return () => {
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('court.slot.updated', handleSlotUpdated);
      socket.emit('venue:leave', roomPayload);
    };
  }, [venueId, selectedDate, courtId, queryClient, pushToast]);

  const selectedCells = React.useMemo(() => {
    if (!selection || !targetCourt || selection.courtId !== targetCourt.id) {
      return [];
    }
    return targetCourt.slots.slice(
      selection.startIndex,
      selection.endIndex + 1,
    );
  }, [selection, targetCourt]);

  const subtotalVnd = React.useMemo(
    () => selectedCells.reduce((sum, cell) => sum + cell.originalPriceVnd, 0),
    [selectedCells],
  );

  const isValidSelection =
    isSelectionValidDuration(selection) && selectedCells.length >= 2;

  const previewQuery = useQuery({
    queryKey: [
      'promotion-preview',
      venueId,
      subtotalVnd,
      appliedVoucherCode ?? '',
    ],
    queryFn: async () => {
      try {
        return await apiFetch<PreviewPromotionResponse>(
          '/api/promotions/preview',
          {
            method: 'POST',
            body: {
              venueId,
              subtotalVnd,
              ...(appliedVoucherCode ? { voucherCode: appliedVoucherCode } : {}),
            },
          },
        );
      } catch (err) {
        if (appliedVoucherCode && err instanceof ApiError) {
          const msg = mapBookingApiError(err.code, err.message);
          setAppliedVoucherCode(null);
          setVoucherError(msg);
        }
        throw err;
      }
    },
    enabled: Boolean(venueId && isValidSelection && subtotalVnd >= 0),
    retry: false,
  });

  function handleSelectDate(nextDate: string): void {
    if (nextDate === selectedDate) return;
    setSelectedDate(nextDate);
    setSelection(null);
    setAppliedVoucherCode(null);
    setVoucherError(null);
    setConflictAlert(null);
  }

  function handleTapSlot(
    cId: string,
    slotIndex: number,
    courtSlots: SlotCell[],
  ): void {
    setConflictAlert(null);
    const result = toggleSlotSelection(selection, cId, slotIndex, courtSlots);
    if (result.error) {
      pushToast({
        type: 'warning',
        title: 'Không thể chọn khung giờ này',
        description: result.error,
      });
      return;
    }
    setSelection(result.selection);
    if (!result.selection) {
      setAppliedVoucherCode(null);
      setVoucherError(null);
    }
  }

  async function handleApplyVoucher(code: string): Promise<void> {
    if (!venueId || !isValidSelection) return;
    setVoucherError(null);
    setIsApplyingVoucher(true);
    try {
      const preview = await apiFetch<PreviewPromotionResponse>(
        '/api/promotions/preview',
        {
          method: 'POST',
          body: {
            venueId,
            subtotalVnd,
            voucherCode: code,
          },
        },
      );
      setAppliedVoucherCode(code);
      queryClient.setQueryData(
        ['promotion-preview', venueId, subtotalVnd, code],
        preview,
      );
      pushToast({
        type: 'success',
        title: `Đã áp dụng mã ${code}`,
        description: `Giảm ${formatVnd(preview.discountAmountVnd)} cho đơn đặt sân này.`,
      });
    } catch (error) {
      const message =
        error instanceof ApiError
          ? mapBookingApiError(error.code, error.message)
          : 'Không thể kiểm tra mã ưu đãi lúc này. Vui lòng thử lại.';
      setVoucherError(message);
    } finally {
      setIsApplyingVoucher(false);
    }
  }

  async function handleConfirmHold(): Promise<void> {
    if (!selection || !isValidSelection || selectedCells.length < 2) return;

    if (!user) {
      pushToast({
        type: 'info',
        title: 'Vui lòng đăng nhập để giữ chỗ sân',
        description: 'Bạn sẽ được chuyển về trang đăng nhập để tiếp tục.',
      });
      router.push(`/login?next=${encodeURIComponent(`/san/${courtId}`)}`);
      return;
    }

    const firstCell = selectedCells[0];
    const lastCell = selectedCells[selectedCells.length - 1];
    if (!firstCell || !lastCell) return;

    setConflictAlert(null);
    setIsSubmittingBooking(true);
    try {
      const idempotencyKey = generateIdempotencyKey();
      const booking = await apiFetch<CreatedBookingResponse>('/api/bookings', {
        method: 'POST',
        idempotencyKey,
        body: {
          courtId: selection.courtId,
          startTime: firstCell.startTime,
          endTime: lastCell.endTime,
          ...(appliedVoucherCode ? { voucherCode: appliedVoucherCode } : {}),
        },
      });

      void queryClient.invalidateQueries({
        queryKey: ['venue-availability', FLAGSHIP_SLUG, selectedDate],
      });

      if (booking.paymentTransaction?.paymentCode) {
        router.push(`/mock-pay/${booking.paymentTransaction.paymentCode}`);
        return;
      }

      pushToast({
        type: 'success',
        title: 'Đặt sân thành công!',
        description: `Đơn ${booking.code} đã được xác nhận ngay lập tức.`,
      });
      router.push('/my-bookings');
    } catch (error) {
      if (error instanceof ApiError) {
        const vietnameseMsg = mapBookingApiError(error.code, error.message);
        if (error.status === 409) {
          setConflictAlert(vietnameseMsg);
          pushToast({
            type: 'error',
            title: 'Xung đột giữ chỗ',
            description: vietnameseMsg,
          });
          setSelection(null);
          void availabilityQuery.refetch();
        } else {
          pushToast({
            type: 'error',
            title: 'Không thể tạo đơn giữ chỗ',
            description: vietnameseMsg,
          });
        }
      } else {
        pushToast({
          type: 'error',
          title: 'Lỗi kết nối',
          description: 'Không thể kết nối máy chủ. Vui lòng thử lại.',
        });
      }
    } finally {
      setIsSubmittingBooking(false);
    }
  }

  const venue = venueQuery.data;
  const tierInfo = targetCourt ? inferCourtTier(targetCourt) : null;
  const hasActiveStickyBar = Boolean(
    selection && targetCourt && selectedCells.length > 0,
  );

  return (
    <AppShell>
      <div
        className={cn(
          'flex flex-col gap-5',
          hasActiveStickyBar ? 'pb-56 md:pb-36' : 'pb-6',
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border bg-card px-3.5 text-sm font-semibold text-foreground transition-colors hover:bg-muted"
          >
            <ArrowLeft size={17} weight="bold" />
            <span>Quay lại danh sách 9 sân</span>
          </Link>

          {venueId ? (
            <Badge
              variant={isRealtimeConnected ? 'available' : 'default'}
              className="gap-1.5"
            >
              <Broadcast
                size={14}
                weight="fill"
                className={
                  isRealtimeConnected ? 'motion-safe:animate-pulse' : undefined
                }
              />
              <span>
                {isRealtimeConnected
                  ? 'Lịch trực tuyến'
                  : 'Đang đồng bộ thời gian thực'}
              </span>
            </Badge>
          ) : null}
        </div>

        {availabilityQuery.isLoading || venueQuery.isLoading ? (
          <Card className="p-6">
            <Skeleton className="h-8 w-1/2 rounded-xl" />
            <Skeleton className="mt-3 h-4 w-2/3 rounded-lg" />
          </Card>
        ) : !targetCourt || !tierInfo ? (
          <Card className="border-destructive/40 p-8 text-center">
            <div className="mx-auto flex max-w-md flex-col items-center gap-3">
              <WarningCircle
                size={28}
                weight="fill"
                className="text-destructive"
              />
              <h1 className="font-heading text-2xl font-bold text-foreground">
                Không tìm thấy sân này
              </h1>
              <p className="text-sm text-muted-foreground">
                Đường dẫn sân không tồn tại hoặc sân đang tạm ngừng hoạt động.
              </p>
              <Link
                href="/"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-primary-hover px-5 text-sm font-bold text-white dark:bg-primary dark:text-[#052E16]"
              >
                Về trang chủ chọn sân
              </Link>
            </div>
          </Card>
        ) : (
          <>
            {/* Court Header Card */}
            <section className="rounded-3xl border border-border bg-card p-5 shadow-soft sm:p-6">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="primary">
                      {tierInfo.key === 'LUXURY' ? (
                        <Crown size={13} weight="fill" />
                      ) : tierInfo.key === 'VIP' ? (
                        <Drop size={13} weight="fill" />
                      ) : (
                        <Racquet size={13} weight="bold" />
                      )}
                      <span>{tierInfo.label}</span>
                    </Badge>
                    <Badge variant="available">
                      <Sparkle size={12} weight="fill" />
                      <span>{tierInfo.perkTitle}</span>
                    </Badge>
                  </div>

                  <h1 className="font-heading text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
                    {targetCourt.name}
                  </h1>

                  <p className="text-sm text-muted-foreground">
                    {tierInfo.perkDescription}
                  </p>

                  {venue ? (
                    <p className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                      <MapPin
                        size={15}
                        weight="fill"
                        className="text-primary-hover dark:text-primary"
                      />
                      <span>
                        {venue.name} — {venue.address}
                      </span>
                    </p>
                  ) : null}
                </div>

                <div className="flex flex-wrap gap-2">
                  {venue ? (
                    <>
                      <div className="inline-flex items-center gap-2 rounded-xl border border-border bg-muted/60 px-3 py-2 text-xs font-semibold text-foreground">
                        <Clock
                          size={16}
                          weight="bold"
                          className="text-primary-hover dark:text-primary"
                        />
                        <span>
                          {venue.openTime} – {venue.closeTime}
                        </span>
                      </div>
                      <div className="inline-flex items-center gap-2 rounded-xl border border-border bg-muted/60 px-3 py-2 text-xs font-semibold text-foreground">
                        <ClockCountdown
                          size={16}
                          weight="bold"
                          className="text-[#92400E] dark:text-[#FBBF24]"
                        />
                        <span>Giữ chỗ {venue.holdMinutes} phút</span>
                      </div>
                    </>
                  ) : null}
                </div>
              </div>
            </section>

            {/* Conflict Alert */}
            {conflictAlert ? (
              <div
                role="alert"
                className="flex items-start justify-between gap-3 rounded-2xl border border-destructive/50 bg-destructive/10 p-4 text-sm font-semibold text-[#B91C1C] dark:text-[#FCA5A5]"
              >
                <div className="flex items-start gap-2.5">
                  <WarningCircle
                    size={20}
                    weight="fill"
                    className="mt-0.5 shrink-0"
                  />
                  <div>
                    <p className="font-bold">Không thể giữ khung giờ vừa chọn</p>
                    <p className="mt-0.5 text-xs font-medium opacity-95">
                      {conflictAlert}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setConflictAlert(null)}
                  aria-label="Đóng cảnh báo"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg hover:bg-destructive/15"
                >
                  <X size={16} weight="bold" />
                </button>
              </div>
            ) : null}

            {/* 14-Day Date Strip */}
            <section className="rounded-3xl border border-border bg-card p-4 shadow-soft sm:p-5">
              <DateStrip
                dates={dateOptions}
                selectedDate={selectedDate}
                onSelectDate={handleSelectDate}
              />
            </section>

            {/* Single-Court Slot Grid */}
            <section aria-label={`Lịch khung giờ ${targetCourt.name}`}>
              <CourtCalendarGrid
                courts={[targetCourt]}
                selection={selection}
                highlightedKeys={highlightedKeys}
                onTapSlot={handleTapSlot}
              />
            </section>
          </>
        )}
      </div>

      {hasActiveStickyBar && selection && targetCourt ? (
        <StickyBookingBar
          courtName={targetCourt.name}
          selectedDateLabel={
            selectedDateOption
              ? `${selectedDateOption.weekdayLabel} ${selectedDateOption.dayMonthLabel}`
              : selectedDate
          }
          selection={selection}
          localStartTime={selectedCells[0].localStartTime}
          localEndTime={selectedCells[selectedCells.length - 1].localEndTime}
          subtotalVnd={subtotalVnd}
          preview={previewQuery.data ?? null}
          isPreviewLoading={previewQuery.isFetching}
          appliedVoucherCode={appliedVoucherCode}
          voucherError={voucherError}
          isApplyingVoucher={isApplyingVoucher}
          isSubmitting={isSubmittingBooking}
          isAuthenticated={Boolean(user)}
          onApplyVoucher={(code) => void handleApplyVoucher(code)}
          onRemoveVoucher={() => {
            setAppliedVoucherCode(null);
            setVoucherError(null);
          }}
          onClearSelection={() => {
            setSelection(null);
            setAppliedVoucherCode(null);
            setVoucherError(null);
          }}
          onConfirmHold={() => void handleConfirmHold()}
        />
      ) : null}
    </AppShell>
  );
}

export default function SingleCourtBookingPage() {
  return (
    <React.Suspense
      fallback={
        <AppShell>
          <div className="flex flex-col gap-4">
            <Skeleton className="h-32 w-full rounded-3xl" />
            <Skeleton className="h-64 w-full rounded-3xl" />
          </div>
        </AppShell>
      }
    >
      <SingleCourtBookingContent />
    </React.Suspense>
  );
}
