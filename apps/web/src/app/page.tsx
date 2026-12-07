'use client';

import * as React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  CalendarCheck,
  CheckCircle,
  Clock,
  Crown,
  Drop,
  Fire,
  Lightning,
  QrCode,
  Racquet,
  Sparkle,
  Tag,
  WarningCircle,
} from '@phosphor-icons/react';
import { formatVnd } from '@pickleslot/shared';
import { PosterCarousel } from '@/components/home/poster-carousel';
import {
  computeEndTimeLabel,
  TimeSelectorBar,
  type TimeSelectionState,
} from '@/components/home/time-selector-bar';
import { AppShell } from '@/components/layout/app-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { apiFetch } from '@/lib/api-client';
import {
  formatPromotionTag,
  getTodayDateInTimezone,
  type ActivePromotionItem,
  type AvailabilityCourtGrid,
  type PublicVenueDetail,
  type VenueAvailabilityResponse,
} from '@/lib/booking-types';
import { cn } from '@/lib/cn';
import {
  COURT_TIERS,
  inferCourtTier,
  type CourtTierKey,
} from '@/lib/court-tier';

const FLAGSHIP_SLUG = 'thao-dien-pickleball-club';

type TierFilter = 'ALL' | CourtTierKey;

interface CourtWindowEvaluation {
  status: 'AVAILABLE' | 'HELD' | 'BOOKED' | 'UNAVAILABLE';
  originalTotalVnd: number;
  effectiveTotalVnd: number;
  hasAutoDiscount: boolean;
}

function evaluateCourtForWindow(
  court: AvailabilityCourtGrid,
  startTime: string,
  durationHours: number,
): CourtWindowEvaluation {
  const slotsNeeded = Math.round(durationHours * 2);
  const startIndex = court.slots.findIndex(
    (s) => s.localStartTime === startTime,
  );
  if (startIndex < 0 || startIndex + slotsNeeded > court.slots.length) {
    return {
      status: 'UNAVAILABLE',
      originalTotalVnd: 0,
      effectiveTotalVnd: 0,
      hasAutoDiscount: false,
    };
  }

  const slice = court.slots.slice(startIndex, startIndex + slotsNeeded);
  let originalTotalVnd = 0;
  let effectiveTotalVnd = 0;
  let hasBooked = false;
  let hasHeld = false;
  let hasUnavailable = false;

  for (const cell of slice) {
    originalTotalVnd += cell.originalPriceVnd;
    effectiveTotalVnd += cell.discountedPriceVnd;
    if (cell.status === 'BOOKED') hasBooked = true;
    else if (cell.status === 'HELD') hasHeld = true;
    else if (cell.status !== 'AVAILABLE') hasUnavailable = true;
  }

  const status = hasBooked
    ? 'BOOKED'
    : hasHeld
      ? 'HELD'
      : hasUnavailable
        ? 'UNAVAILABLE'
        : 'AVAILABLE';

  return {
    status,
    originalTotalVnd,
    effectiveTotalVnd,
    hasAutoDiscount: effectiveTotalVnd < originalTotalVnd,
  };
}

const QUICK_STEPS = [
  { num: '1', label: 'Chọn giờ & thời lượng', icon: Clock },
  { num: '2', label: 'Chọn hạng sân', icon: Racquet },
  { num: '3', label: 'Giữ chỗ & VietQR', icon: QrCode },
  { num: '4', label: 'Check-in lên sân', icon: CheckCircle },
] as const;

export default function HomePage() {
  const [timeSelection, setTimeSelection] = React.useState<TimeSelectionState>(
    () => ({
      mode: 'hourly',
      date: getTodayDateInTimezone('Asia/Ho_Chi_Minh'),
      startTime: '10:00',
      durationHours: 2,
    }),
  );
  const [tierFilter, setTierFilter] = React.useState<TierFilter>('ALL');
  const courtsSectionRef = React.useRef<HTMLElement>(null);

  const venueQuery = useQuery({
    queryKey: ['venue-detail', FLAGSHIP_SLUG],
    queryFn: () => apiFetch<PublicVenueDetail>(`/api/venues/${FLAGSHIP_SLUG}`),
    staleTime: 60_000,
  });

  const availabilityQuery = useQuery({
    queryKey: ['venue-availability', FLAGSHIP_SLUG, timeSelection.date],
    queryFn: () =>
      apiFetch<VenueAvailabilityResponse>(
        `/api/venues/${FLAGSHIP_SLUG}/availability?date=${encodeURIComponent(timeSelection.date)}`,
      ),
    staleTime: 15_000,
  });

  const activePromosQuery = useQuery({
    queryKey: ['active-promotions'],
    queryFn: () => apiFetch<ActivePromotionItem[]>('/api/promotions/active'),
    staleTime: 30_000,
  });

  const courts = React.useMemo(
    () => availabilityQuery.data?.courts ?? [],
    [availabilityQuery.data],
  );

  const evaluatedCourts = React.useMemo(
    () =>
      courts.map((court) => ({
        court,
        tier: inferCourtTier(court),
        evalResult: evaluateCourtForWindow(
          court,
          timeSelection.startTime,
          timeSelection.durationHours,
        ),
      })),
    [courts, timeSelection.startTime, timeSelection.durationHours],
  );

  const availableCount = React.useMemo(
    () =>
      evaluatedCourts.filter((item) => item.evalResult.status === 'AVAILABLE')
        .length,
    [evaluatedCourts],
  );

  const groupedByTier = React.useMemo(() => {
    const groups: Record<CourtTierKey, typeof evaluatedCourts> = {
      STANDARD: [],
      VIP: [],
      LUXURY: [],
    };
    for (const item of evaluatedCourts) {
      groups[item.tier.key].push(item);
    }
    return groups;
  }, [evaluatedCourts]);

  const visibleTiers: CourtTierKey[] =
    tierFilter === 'ALL' ? ['STANDARD', 'VIP', 'LUXURY'] : [tierFilter];

  const activePromos = activePromosQuery.data ?? [];
  const endTimeLabel = computeEndTimeLabel(
    timeSelection.startTime,
    timeSelection.durationHours,
  );

  function handleScrollToCourts(): void {
    courtsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  return (
    <AppShell>
      <div className="flex flex-col gap-6 sm:gap-8">
        {/* 1. Top Quick Booking Guide Strip */}
        <section
          aria-label="Hướng dẫn đặt sân nhanh"
          className="rounded-2xl border border-border bg-card px-4 py-3 shadow-soft sm:px-5"
        >
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
              {QUICK_STEPS.map((step) => {
                const Icon = step.icon;
                return (
                  <div
                    key={step.num}
                    className="flex items-center gap-2 rounded-xl bg-muted/70 px-2.5 py-2"
                  >
                    <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary-hover text-xs font-bold text-white dark:bg-primary dark:text-[#052E16]">
                      {step.num}
                    </span>
                    <Icon
                      size={15}
                      weight="bold"
                      aria-hidden="true"
                      className="hidden shrink-0 text-primary-hover dark:text-primary sm:block"
                    />
                    <span className="truncate text-xs font-semibold text-foreground">
                      {step.label}
                    </span>
                  </div>
                );
              })}
            </div>
            <Link
              href="/huong-dan"
              className="inline-flex shrink-0 items-center gap-1.5 text-xs font-bold text-primary-hover transition-colors hover:underline dark:text-primary sm:text-sm"
            >
              <span>Xem hướng dẫn chi tiết</span>
              <ArrowRight size={15} weight="bold" aria-hidden="true" />
            </Link>
          </div>
        </section>

        {/* 2. Poster Carousel with Moving Car Effect */}
        <PosterCarousel />

        {/* 3. Active Flash Sale Strip */}
        {activePromos.length > 0 ? (
          <section
            aria-label="Ưu đãi đang diễn ra"
            className="flex flex-col gap-2.5 rounded-2xl border border-primary/35 bg-card p-4 shadow-soft sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-center gap-3">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary-hover dark:text-primary">
                <Fire size={22} weight="fill" aria-hidden="true" />
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="primary">
                    <Lightning size={12} weight="fill" aria-hidden="true" />
                    <span>Đang có ưu đãi</span>
                  </Badge>
                  <Badge variant="available">
                    <Tag size={12} weight="fill" aria-hidden="true" />
                    <span>Mã: PICKLE50</span>
                  </Badge>
                </div>
                <p className="mt-1 text-sm font-bold text-foreground">
                  {activePromos[0].name} (
                  {formatPromotionTag(
                    activePromos[0].discountType,
                    activePromos[0].discountValue,
                  )}
                  ) — Áp dụng tự động khi giữ chỗ &amp; nhập thêm mã PICKLE50!
                </p>
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={handleScrollToCourts}
              className="shrink-0"
            >
              <span>Chọn sân ngay</span>
              <ArrowRight size={15} weight="bold" />
            </Button>
          </section>
        ) : null}

        {/* 4. Booking Time Selector Bar */}
        <TimeSelectorBar
          value={timeSelection}
          onChange={setTimeSelection}
          onSearch={handleScrollToCourts}
          availableCount={courts.length > 0 ? availableCount : undefined}
          totalCount={courts.length > 0 ? courts.length : undefined}
        />

        {/* 5. 9 Courts Section (3 Thường + 3 VIP + 3 Luxury) */}
        <section
          ref={courtsSectionRef}
          aria-labelledby="courts-section-heading"
          className="flex flex-col gap-5 scroll-mt-20"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2
                id="courts-section-heading"
                className="font-heading text-2xl font-bold tracking-tight text-foreground sm:text-3xl"
              >
                Hệ thống 9 sân PickleSlot
                {venueQuery.data ? ` — ${venueQuery.data.name}` : ''}
              </h2>
              <p className="mt-0.5 text-sm text-muted-foreground">
                Hiển thị trạng thái trực tiếp cho khung giờ{' '}
                <strong className="text-foreground">
                  {timeSelection.startTime} – {endTimeLabel}
                </strong>{' '}
                ({timeSelection.durationHours} giờ).
              </p>
            </div>

            {/* Tier Filter Pills */}
            <div
              role="group"
              aria-label="Lọc theo hạng sân"
              className="flex flex-wrap gap-2"
            >
              {(
                [
                  { key: 'ALL', label: `Tất cả ${courts.length || 9} sân` },
                  {
                    key: 'STANDARD',
                    label: `Sân Thường (${groupedByTier.STANDARD.length || 3})`,
                  },
                  {
                    key: 'VIP',
                    label: `Sân VIP (${groupedByTier.VIP.length || 3})`,
                  },
                  {
                    key: 'LUXURY',
                    label: `Sân Luxury (${groupedByTier.LUXURY.length || 3})`,
                  },
                ] as { key: TierFilter; label: string }[]
              ).map((pill) => {
                const active = tierFilter === pill.key;
                return (
                  <button
                    key={pill.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setTierFilter(pill.key)}
                    className={cn(
                      'inline-flex min-h-[40px] items-center rounded-full border px-4 text-xs font-bold transition-colors',
                      active
                        ? 'border-primary-hover bg-primary-hover text-white shadow-soft dark:border-primary dark:bg-primary dark:text-[#052E16]'
                        : 'border-border bg-card text-foreground hover:border-primary/50 hover:bg-muted',
                    )}
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>
          </div>

          {availabilityQuery.isError ? (
            <Card className="border-destructive/40 p-6 text-center">
              <div className="mx-auto flex max-w-md flex-col items-center gap-3">
                <WarningCircle
                  size={28}
                  weight="fill"
                  className="text-destructive"
                />
                <h3 className="font-heading text-xl font-bold text-foreground">
                  Không thể tải trạng thái 9 sân
                </h3>
                <p className="text-sm text-muted-foreground">
                  Vui lòng kiểm tra kết nối máy chủ và thử lại.
                </p>
                <Button
                  variant="primary"
                  onClick={() => void availabilityQuery.refetch()}
                >
                  Thử lại
                </Button>
              </div>
            </Card>
          ) : availabilityQuery.isLoading ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-64 rounded-3xl" />
              ))}
            </div>
          ) : (
            <div className="flex flex-col gap-8">
              {visibleTiers.map((tierKey) => {
                const tierInfo = COURT_TIERS[tierKey];
                const items = groupedByTier[tierKey];
                if (items.length === 0) return null;

                return (
                  <div key={tierKey} className="flex flex-col gap-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
                      <div className="flex items-center gap-2.5">
                        <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-primary/15 text-primary-hover dark:text-primary">
                          {tierKey === 'LUXURY' ? (
                            <Crown size={20} weight="fill" />
                          ) : tierKey === 'VIP' ? (
                            <Drop size={20} weight="fill" />
                          ) : (
                            <Racquet size={20} weight="bold" />
                          )}
                        </span>
                        <div>
                          <h3 className="font-heading text-xl font-bold text-foreground">
                            {tierInfo.shortLabel} ({items.length} sân)
                          </h3>
                          <p className="text-xs font-medium text-muted-foreground">
                            {tierInfo.perkDescription}
                          </p>
                        </div>
                      </div>
                      <Badge variant="primary">{tierInfo.priceRangeLabel}</Badge>
                    </div>

                    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                      {items.map(({ court, evalResult }) => {
                        const isAvailable = evalResult.status === 'AVAILABLE';
                        const bookingUrl = `/san/${court.id}?date=${encodeURIComponent(timeSelection.date)}&start=${encodeURIComponent(timeSelection.startTime)}&hours=${timeSelection.durationHours}`;

                        return (
                          <Card
                            key={court.id}
                            className={cn(
                              'flex flex-col justify-between overflow-hidden transition-all duration-150 hover:shadow-soft-lg',
                              isAvailable
                                ? 'border-border hover:border-primary'
                                : 'opacity-90',
                            )}
                          >
                            <CardHeader className="gap-2 pb-3">
                              <div className="flex items-center justify-between gap-2">
                                <Badge
                                  variant={
                                    tierKey === 'LUXURY'
                                      ? 'available'
                                      : tierKey === 'VIP'
                                        ? 'primary'
                                        : 'default'
                                  }
                                >
                                  {tierInfo.label}
                                </Badge>

                                <Badge
                                  variant={
                                    evalResult.status === 'AVAILABLE'
                                      ? 'available'
                                      : evalResult.status === 'HELD'
                                        ? 'held'
                                        : 'booked'
                                  }
                                >
                                  {evalResult.status === 'AVAILABLE'
                                    ? 'Còn trống'
                                    : evalResult.status === 'HELD'
                                      ? 'Đang giữ chỗ'
                                      : evalResult.status === 'BOOKED'
                                        ? 'Đã có người đặt'
                                        : 'Ngoài khung giờ'}
                                </Badge>
                              </div>

                              <CardTitle className="text-xl sm:text-2xl">
                                {court.name}
                              </CardTitle>

                              <p className="text-xs text-muted-foreground">
                                {tierInfo.surfaceLabel}
                              </p>
                            </CardHeader>

                            <CardContent className="flex flex-col gap-3 pb-4">
                              {/* Tier Perk Highlight */}
                              <div className="flex items-center gap-2 rounded-xl border border-primary/25 bg-muted/70 px-3 py-2 text-xs font-semibold text-primary-hover dark:text-primary">
                                {tierKey === 'LUXURY' ? (
                                  <Sparkle
                                    size={15}
                                    weight="fill"
                                    className="shrink-0"
                                  />
                                ) : tierKey === 'VIP' ? (
                                  <Drop
                                    size={15}
                                    weight="fill"
                                    className="shrink-0"
                                  />
                                ) : (
                                  <Racquet
                                    size={15}
                                    weight="bold"
                                    className="shrink-0"
                                  />
                                )}
                                <span>{tierInfo.perkTitle}</span>
                              </div>

                              {/* Price Summary */}
                              <div className="flex items-baseline justify-between rounded-xl border border-border bg-background px-3.5 py-2.5">
                                <span className="text-xs font-medium text-muted-foreground">
                                  Ước tính ({timeSelection.durationHours} giờ)
                                </span>
                                <div className="text-right">
                                  {evalResult.hasAutoDiscount ? (
                                    <span className="mr-1.5 text-xs text-muted-foreground line-through">
                                      {formatVnd(evalResult.originalTotalVnd)}
                                    </span>
                                  ) : null}
                                  <span className="font-heading text-lg font-bold text-primary-hover dark:text-primary">
                                    {evalResult.effectiveTotalVnd > 0
                                      ? formatVnd(evalResult.effectiveTotalVnd)
                                      : 'Xem lịch'}
                                  </span>
                                </div>
                              </div>
                            </CardContent>

                            <CardFooter className="grid grid-cols-2 gap-2">
                              <Link
                                href={bookingUrl}
                                className={cn(
                                  'inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-bold transition-all sm:text-sm',
                                  isAvailable
                                    ? 'bg-primary-hover text-white shadow-soft hover:brightness-95 dark:bg-primary dark:text-[#052E16]'
                                    : 'border border-border bg-muted text-foreground hover:bg-border/60',
                                )}
                              >
                                <CalendarCheck size={16} weight="bold" />
                                <span>Đặt ngay</span>
                              </Link>
                              <Link
                                href={`/san/${court.id}`}
                                className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-border bg-card px-3 text-xs font-semibold text-foreground transition-colors hover:bg-muted sm:text-sm"
                              >
                                <span>Xem lịch sân</span>
                                <ArrowRight size={14} weight="bold" />
                              </Link>
                            </CardFooter>
                          </Card>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
