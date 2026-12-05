'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Broadcast,
  Clock,
  ClockCountdown,
  Fire,
  MapPin,
  Racquet,
  Tag,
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
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import { ApiError, apiFetch } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import {
  buildNextDays,
  formatPromotionTag,
  generateIdempotencyKey,
  getTodayDateInTimezone,
  mapBookingApiError,
  type CourtSlotUpdatedEvent,
  type CreatedBookingResponse,
  type PreviewPromotionResponse,
  type PublicVenueDetail,
  type VenueAvailabilityResponse,
} from '@/lib/booking-types';
import { connectRealtimeSocket } from '@/lib/socket-client';
import { cn } from '@/lib/cn';

const DEFAULT_TIMEZONE = 'Asia/Ho_Chi_Minh';

export default function VenueDetailBookingPage() {
  const params = useParams<{ slug: string }>();
  const slug = Array.isArray(params?.slug) ? params.slug[0] : params?.slug ?? '';
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { pushToast } = useToast();

  const [selectedDate, setSelectedDate] = React.useState<string>(() =>
    getTodayDateInTimezone(DEFAULT_TIMEZONE),
  );
  const [selection, setSelection] = React.useState<SelectedRange | null>(null);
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

  // Refs to avoid stale closures inside Socket.IO listener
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
    queryKey: ['venue-detail', slug],
    queryFn: () => apiFetch<PublicVenueDetail>(`/api/venues/${slug}`),
    enabled: slug.length > 0,
  });

  const availabilityQuery = useQuery({
    queryKey: ['venue-availability', slug, selectedDate],
    queryFn: () =>
      apiFetch<VenueAvailabilityResponse>(
        `/api/venues/${slug}/availability?date=${encodeURIComponent(selectedDate)}`,
      ),
    enabled: slug.length > 0 && selectedDate.length > 0,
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

  // Live Socket.IO room subscription for venue:{venueId}:date:{selectedDate}
  React.useEffect(() => {
    if (!venueId || !selectedDate || !slug) {
      return;
    }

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
      if (event.venueId !== venueId || event.date !== selectedDate) {
        return;
      }

      let updatedCourtSlots: SlotCell[] | null = null;
      let updatedIndices: number[] = [];

      queryClient.setQueryData<VenueAvailabilityResponse>(
        ['venue-availability', slug, selectedDate],
        (previous) => {
          if (!previous) {
            return previous;
          }

          const nextCourts = previous.courts.map((court) => {
            if (court.id !== event.courtId) {
              return court;
            }
            const applied = applySlotUpdateToCells(court.slots, {
              status: event.status,
              startTime: event.startTime,
              endTime: event.endTime,
            });
            updatedCourtSlots = applied.cells;
            updatedIndices = applied.updatedIndices;
            return {
              ...court,
              slots: applied.cells,
            };
          });

          return {
            ...previous,
            courts: nextCourts,
          };
        },
      );

      if (updatedIndices.length > 0) {
        const addedKeys = updatedIndices.map(
          (idx) => `${event.courtId}:${idx}`,
        );
        setHighlightedKeys((prev) => {
          const next = new Set(prev);
          for (const key of addedKeys) {
            next.add(key);
          }
          return next;
        });

        const timer = setTimeout(() => {
          setHighlightedKeys((prev) => {
            const next = new Set(prev);
            for (const key of addedKeys) {
              next.delete(key);
            }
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

      // If a booking expired or cancelled, softly revalidate against any court blocks
      if (event.status === 'EXPIRED' || event.status === 'CANCELLED') {
        void queryClient.invalidateQueries({
          queryKey: ['venue-availability', slug, selectedDate],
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
  }, [venueId, selectedDate, slug, queryClient, pushToast]);

  // Derived selection details
  const selectedCourt = React.useMemo(() => {
    if (!selection || !availabilityQuery.data) {
      return null;
    }
    return (
      availabilityQuery.data.courts.find(
        (court) => court.id === selection.courtId,
      ) ?? null
    );
  }, [selection, availabilityQuery.data]);

  const selectedCells = React.useMemo(() => {
    if (!selection || !selectedCourt) {
      return [];
    }
    return selectedCourt.slots.slice(
      selection.startIndex,
      selection.endIndex + 1,
    );
  }, [selection, selectedCourt]);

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
    if (nextDate === selectedDate) {
      return;
    }
    setSelectedDate(nextDate);
    setSelection(null);
    setAppliedVoucherCode(null);
    setVoucherError(null);
    setConflictAlert(null);
  }

  function handleTapSlot(
    courtId: string,
    slotIndex: number,
    courtSlots: SlotCell[],
  ): void {
    setConflictAlert(null);
    const result = toggleSlotSelection(selection, courtId, slotIndex, courtSlots);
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
    if (!venueId || !isValidSelection) {
      return;
    }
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

  function handleRemoveVoucher(): void {
    setAppliedVoucherCode(null);
    setVoucherError(null);
  }

  async function handleConfirmHold(): Promise<void> {
    if (!selection || !isValidSelection || selectedCells.length < 2) {
      return;
    }

    if (!user) {
      pushToast({
        type: 'info',
        title: 'Vui lòng đăng nhập để giữ chỗ sân',
        description: 'Bạn sẽ được chuyển về trang đăng nhập để tiếp tục.',
      });
      router.push(`/login?next=${encodeURIComponent(`/venues/${slug}`)}`);
      return;
    }

    const firstCell = selectedCells[0];
    const lastCell = selectedCells[selectedCells.length - 1];
    if (!firstCell || !lastCell) {
      return;
    }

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
        queryKey: ['venue-availability', slug, selectedDate],
      });

      if (booking.paymentTransaction?.paymentCode) {
        router.push(`/mock-pay/${booking.paymentTransaction.paymentCode}`);
        return;
      }

      pushToast({
        type: 'success',
        title: 'Đặt sân thành công!',
        description: `Đơn ${booking.code} đã được xác nhận ngay lập tức (0 ₫).`,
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

          if (
            error.code === 'PROMOTION_EXHAUSTED' ||
            error.code === 'PROMOTION_USER_LIMIT_REACHED'
          ) {
            setAppliedVoucherCode(null);
            setVoucherError(vietnameseMsg);
          } else {
            setSelection(null);
          }

          void availabilityQuery.refetch();
        } else {
          pushToast({
            type: 'error',
            title: 'Không thể tạo đơn giữ chỗ',
            description: vietnameseMsg,
          });
          void availabilityQuery.refetch();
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
  const availability = availabilityQuery.data;
  const hasActiveStickyBar = Boolean(selection && selectedCourt && selectedCells.length > 0);

  return (
    <AppShell>
      <div
        className={cn(
          'flex flex-col gap-5',
          hasActiveStickyBar ? 'pb-56 md:pb-36' : 'pb-6',
        )}
      >
        {/* Breadcrumb / Back */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border bg-card px-3.5 text-sm font-semibold text-foreground transition-colors hover:bg-muted"
          >
            <ArrowLeft size={17} weight="bold" aria-hidden="true" />
            <span>Quay lại khám phá sân</span>
          </Link>

          {venueId ? (
            <Badge
              variant={isRealtimeConnected ? 'available' : 'default'}
              className="gap-1.5"
            >
              <Broadcast
                size={14}
                weight="fill"
                aria-hidden="true"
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

        {/* Venue Header */}
        {venueQuery.isLoading ? (
          <Card className="p-5 sm:p-6">
            <div className="flex flex-col gap-3">
              <Skeleton className="h-8 w-2/3 rounded-xl" />
              <Skeleton className="h-4 w-full max-w-xl rounded-lg" />
              <div className="flex flex-wrap gap-2">
                <Skeleton className="h-9 w-36 rounded-xl" />
                <Skeleton className="h-9 w-36 rounded-xl" />
                <Skeleton className="h-9 w-36 rounded-xl" />
              </div>
            </div>
          </Card>
        ) : venueQuery.isError || !venue ? (
          <Card className="border-destructive/40 p-8 text-center">
            <div className="mx-auto flex max-w-md flex-col items-center gap-3">
              <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-destructive/15 text-destructive">
                <WarningCircle size={26} weight="fill" aria-hidden="true" />
              </span>
              <h1 className="font-heading text-2xl font-bold text-foreground">
                Không tìm thấy cụm sân này
              </h1>
              <p className="text-sm text-muted-foreground">
                Cụm sân có thể chưa được phê duyệt hoặc đường dẫn không còn tồn tại.
              </p>
              <Link
                href="/"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-primary-hover px-5 text-sm font-semibold text-primary-foreground dark:bg-primary dark:text-[#0B1220]"
              >
                Về trang chủ
              </Link>
            </div>
          </Card>
        ) : (
          <>
            <section className="rounded-3xl border border-border bg-card p-5 shadow-soft sm:p-6">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="primary">
                      <MapPin size={12} weight="fill" aria-hidden="true" />
                      <span>
                        {venue.district}, {venue.city}
                      </span>
                    </Badge>
                    {venue.activeAutoCampaigns.length > 0 ? (
                      <Badge variant="available">
                        <Tag size={12} weight="fill" aria-hidden="true" />
                        <span>
                          Đang giảm giá{' '}
                          {formatPromotionTag(
                            venue.activeAutoCampaigns[0].discountType,
                            venue.activeAutoCampaigns[0].discountValue,
                          )}
                        </span>
                      </Badge>
                    ) : null}
                  </div>

                  <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground sm:text-3xl lg:text-4xl">
                    {venue.name}
                  </h1>

                  <p className="text-sm text-muted-foreground">{venue.address}</p>

                  {venue.description ? (
                    <p className="max-w-3xl text-sm leading-relaxed text-foreground/90">
                      {venue.description}
                    </p>
                  ) : null}
                </div>

                <div className="flex flex-wrap gap-2 lg:max-w-sm lg:justify-end">
                  <div className="inline-flex items-center gap-2 rounded-xl border border-border bg-muted/60 px-3 py-2 text-xs font-semibold text-foreground">
                    <Clock
                      size={16}
                      weight="bold"
                      aria-hidden="true"
                      className="text-primary-hover dark:text-primary"
                    />
                    <span>
                      {venue.openTime} – {venue.closeTime}
                    </span>
                  </div>
                  <div className="inline-flex items-center gap-2 rounded-xl border border-border bg-muted/60 px-3 py-2 text-xs font-semibold text-foreground">
                    <Racquet
                      size={16}
                      weight="bold"
                      aria-hidden="true"
                      className="text-accent-hover dark:text-accent"
                    />
                    <span>{venue.activeCourtsCount} sân hoạt động</span>
                  </div>
                  <div className="inline-flex items-center gap-2 rounded-xl border border-border bg-muted/60 px-3 py-2 text-xs font-semibold text-foreground">
                    <ClockCountdown
                      size={16}
                      weight="bold"
                      aria-hidden="true"
                      className="text-[#92400E] dark:text-[#FBBF24]"
                    />
                    <span>Giữ chỗ {venue.holdMinutes} phút</span>
                  </div>
                </div>
              </div>

              {venue.activeAutoCampaigns.length > 0 ? (
                <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-4">
                  {venue.activeAutoCampaigns.map((campaign) => (
                    <div
                      key={campaign.id}
                      className="inline-flex items-center gap-2 rounded-xl border border-held/35 bg-held/10 px-3 py-2 text-xs font-semibold text-[#92400E] dark:text-[#FBBF24]"
                    >
                      <Fire size={15} weight="fill" aria-hidden="true" />
                      <span>
                        {campaign.name} (
                        {formatPromotionTag(
                          campaign.discountType,
                          campaign.discountValue,
                        )}
                        )
                        {campaign.minBookingAmountVnd > 0
                          ? ` • Đơn từ ${formatVnd(campaign.minBookingAmountVnd)}`
                          : ''}
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}
            </section>

            {/* Conflict Alert Banner */}
            {conflictAlert ? (
              <div
                role="alert"
                className="flex items-start justify-between gap-3 rounded-2xl border border-destructive/50 bg-destructive/10 p-4 text-sm font-semibold text-[#B91C1C] dark:text-[#FCA5A5]"
              >
                <div className="flex items-start gap-2.5">
                  <WarningCircle
                    size={20}
                    weight="fill"
                    aria-hidden="true"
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
                  className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg hover:bg-destructive/15"
                >
                  <X size={16} weight="bold" />
                </button>
              </div>
            ) : null}

            {/* 14-Day Horizontal Date Strip */}
            <section className="rounded-3xl border border-border bg-card p-4 shadow-soft sm:p-5">
              <DateStrip
                dates={dateOptions}
                selectedDate={selectedDate}
                onSelectDate={handleSelectDate}
              />
            </section>

            {/* Realtime Court Availability Calendar */}
            <section aria-label="Lịch khung giờ sân">
              {availabilityQuery.isLoading ? (
                <div className="flex flex-col gap-4">
                  <Skeleton className="h-16 w-full rounded-2xl" />
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
                    {Array.from({ length: 12 }).map((_, idx) => (
                      <Skeleton key={idx} className="h-20 rounded-2xl" />
                    ))}
                  </div>
                </div>
              ) : availabilityQuery.isError || !availability ? (
                <Card className="border-destructive/40 p-6 text-center">
                  <div className="mx-auto flex max-w-md flex-col items-center gap-3">
                    <WarningCircle
                      size={28}
                      weight="fill"
                      aria-hidden="true"
                      className="text-destructive"
                    />
                    <h2 className="font-heading text-xl font-bold text-foreground">
                      Không thể tải lịch sân trống
                    </h2>
                    <p className="text-sm text-muted-foreground">
                      Vui lòng kiểm tra kết nối mạng và thử tải lại.
                    </p>
                    <Button
                      variant="primary"
                      onClick={() => void availabilityQuery.refetch()}
                    >
                      Tải lại lịch sân
                    </Button>
                  </div>
                </Card>
              ) : (
                <CourtCalendarGrid
                  courts={availability.courts}
                  selection={selection}
                  highlightedKeys={highlightedKeys}
                  onTapSlot={handleTapSlot}
                />
              )}
            </section>
          </>
        )}
      </div>

      {/* Sticky Bottom Booking Bar */}
      {hasActiveStickyBar && selection && selectedCourt ? (
        <StickyBookingBar
          courtName={selectedCourt.name}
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
          onRemoveVoucher={handleRemoveVoucher}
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
