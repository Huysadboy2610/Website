'use client';

import * as React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  Clock,
  Compass,
  Fire,
  FunnelSimple,
  Lightning,
  MagnifyingGlass,
  MapPin,
  Racquet,
  Tag,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import { formatVnd } from '@pickleslot/shared';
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
  type ActivePromotionItem,
  type PublicVenueSummary,
} from '@/lib/booking-types';
import { cn } from '@/lib/cn';

function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = React.useState(value);

  React.useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);

  return debounced;
}

function VenueCardSkeleton() {
  return (
    <Card className="flex flex-col justify-between overflow-hidden">
      <CardHeader className="gap-3">
        <div className="flex items-center justify-between gap-2">
          <Skeleton className="h-6 w-24 rounded-full" />
          <Skeleton className="h-6 w-20 rounded-full" />
        </div>
        <Skeleton className="h-7 w-3/4 rounded-lg" />
        <Skeleton className="h-4 w-full rounded-lg" />
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-2">
          <Skeleton className="h-12 rounded-xl" />
          <Skeleton className="h-12 rounded-xl" />
        </div>
        <Skeleton className="h-14 rounded-xl" />
      </CardContent>
      <CardFooter>
        <Skeleton className="h-11 w-full rounded-xl" />
      </CardFooter>
    </Card>
  );
}

export default function HomePage() {
  const [searchText, setSearchText] = React.useState('');
  const [selectedDistrict, setSelectedDistrict] = React.useState<string>('');
  const debouncedSearch = useDebouncedValue(searchText.trim(), 250);

  // Fetch unfiltered approved venues once to populate available district chips
  const allVenuesQuery = useQuery({
    queryKey: ['public-venues', 'all-districts'],
    queryFn: () => apiFetch<PublicVenueSummary[]>('/api/venues'),
    staleTime: 60_000,
  });

  const filteredVenuesQuery = useQuery({
    queryKey: ['public-venues', debouncedSearch, selectedDistrict],
    queryFn: () => {
      const params = new URLSearchParams();
      if (debouncedSearch) {
        params.set('search', debouncedSearch);
      }
      if (selectedDistrict) {
        params.set('district', selectedDistrict);
      }
      const query = params.toString();
      return apiFetch<PublicVenueSummary[]>(
        query ? `/api/venues?${query}` : '/api/venues',
      );
    },
  });

  const activePromosQuery = useQuery({
    queryKey: ['active-promotions'],
    queryFn: () => apiFetch<ActivePromotionItem[]>('/api/promotions/active'),
    staleTime: 30_000,
  });

  const districtChips = React.useMemo(() => {
    const source = allVenuesQuery.data ?? filteredVenuesQuery.data ?? [];
    const unique = new Set<string>();
    for (const venue of source) {
      if (venue.district && venue.district.trim().length > 0) {
        unique.add(venue.district.trim());
      }
    }
    return Array.from(unique).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [allVenuesQuery.data, filteredVenuesQuery.data]);

  const venues = filteredVenuesQuery.data ?? [];
  const activePromos = activePromosQuery.data ?? [];
  const hasFilters = debouncedSearch.length > 0 || selectedDistrict.length > 0;

  function handleResetFilters(): void {
    setSearchText('');
    setSelectedDistrict('');
  }

  return (
    <AppShell>
      <div className="flex flex-col gap-6 sm:gap-8">
        {/* Hero Section */}
        <section className="relative overflow-hidden rounded-3xl border border-border bg-card p-5 shadow-soft sm:p-8">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-primary/10 blur-3xl dark:bg-primary/15"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-24 left-1/3 h-56 w-56 rounded-full bg-accent/10 blur-3xl dark:bg-accent/15"
          />

          <div className="relative flex flex-col gap-5">
            <div className="flex flex-col gap-3">
              <Badge variant="primary" className="w-fit">
                <Lightning size={14} weight="fill" aria-hidden="true" />
                <span>Lịch sân trống cập nhật theo thời gian thực</span>
              </Badge>

              <h1 className="max-w-3xl font-heading text-3xl font-bold leading-tight tracking-tight text-foreground sm:text-4xl lg:text-5xl">
                Tìm cụm sân Pickleball gần bạn, giữ chỗ tức thì không trùng lịch
              </h1>

              <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
                Xem lưới khung giờ trực tiếp từng sân, so sánh giá theo giờ vàng và
                áp dụng ưu đãi tự động ngay khi đặt.
              </p>
            </div>

            {/* Quick Search Bar */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <MagnifyingGlass
                  size={20}
                  weight="bold"
                  aria-hidden="true"
                  className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground"
                />
                <input
                  type="search"
                  value={searchText}
                  onChange={(event) => setSearchText(event.target.value)}
                  placeholder="Tìm theo tên cụm sân, địa chỉ hoặc quận/huyện..."
                  aria-label="Tìm kiếm cụm sân Pickleball"
                  className="min-h-[50px] w-full rounded-2xl border border-border bg-background pl-11 pr-11 text-sm font-medium text-foreground placeholder:text-muted-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                />
                {searchText ? (
                  <button
                    type="button"
                    onClick={() => setSearchText('')}
                    aria-label="Xóa từ khóa tìm kiếm"
                    className="absolute right-1 top-1/2 inline-flex min-h-[44px] min-w-[44px] -translate-y-1/2 items-center justify-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <X size={16} weight="bold" />
                  </button>
                ) : null}
              </div>

              {hasFilters ? (
                <Button
                  variant="outline"
                  size="lg"
                  onClick={handleResetFilters}
                  className="shrink-0"
                >
                  <X size={16} weight="bold" aria-hidden="true" />
                  <span>Xóa bộ lọc</span>
                </Button>
              ) : null}
            </div>

            {/* District Filter Chips */}
            {districtChips.length > 0 ? (
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                  <FunnelSimple size={14} weight="bold" aria-hidden="true" />
                  <span>Lọc nhanh theo khu vực:</span>
                </div>
                <div
                  role="group"
                  aria-label="Lọc cụm sân theo quận hoặc huyện"
                  className="-mx-1 flex flex-wrap gap-2 px-1"
                >
                  <button
                    type="button"
                    aria-pressed={selectedDistrict === ''}
                    onClick={() => setSelectedDistrict('')}
                    className={cn(
                      'inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-4 text-xs font-semibold transition-colors',
                      selectedDistrict === ''
                        ? 'border-primary-hover bg-primary-hover text-primary-foreground shadow-soft dark:border-primary dark:bg-primary dark:text-[#0B1220]'
                        : 'border-border bg-background text-foreground hover:border-primary/50 hover:bg-muted',
                    )}
                  >
                    <Compass size={15} weight="bold" aria-hidden="true" />
                    <span>Tất cả khu vực</span>
                  </button>

                  {districtChips.map((district) => {
                    const active = selectedDistrict === district;
                    return (
                      <button
                        key={district}
                        type="button"
                        aria-pressed={active}
                        onClick={() =>
                          setSelectedDistrict(active ? '' : district)
                        }
                        className={cn(
                          'inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-4 text-xs font-semibold transition-colors',
                          active
                            ? 'border-primary-hover bg-primary-hover text-primary-foreground shadow-soft dark:border-primary dark:bg-primary dark:text-[#0B1220]'
                            : 'border-border bg-background text-foreground hover:border-primary/50 hover:bg-muted',
                        )}
                      >
                        <MapPin size={14} weight="fill" aria-hidden="true" />
                        <span>{district}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>
        </section>

        {/* Active Flash Sale Strip */}
        {activePromosQuery.isLoading ? (
          <section aria-label="Đang tải ưu đãi" className="flex flex-col gap-3">
            <Skeleton className="h-6 w-52 rounded-lg" />
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              <Skeleton className="h-24 rounded-2xl" />
              <Skeleton className="h-24 rounded-2xl" />
            </div>
          </section>
        ) : activePromos.length > 0 ? (
          <section
            aria-labelledby="flash-sale-heading"
            className="flex flex-col gap-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-held/15 text-[#92400E] dark:text-[#FBBF24]">
                  <Fire size={18} weight="fill" aria-hidden="true" />
                </span>
                <h2
                  id="flash-sale-heading"
                  className="font-heading text-xl font-bold tracking-tight text-foreground sm:text-2xl"
                >
                  Đang có đợt Sale tự động
                </h2>
              </div>
              <Badge variant="held">
                <Lightning size={12} weight="fill" aria-hidden="true" />
                <span>{activePromos.length} ưu đãi</span>
              </Badge>
            </div>

            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {activePromos.map((promo) => {
                const discountBadge = formatPromotionTag(
                  promo.discountType,
                  promo.discountValue,
                );
                const cardBody = (
                  <div className="flex h-full items-center justify-between gap-3 rounded-2xl border border-held/35 bg-card p-4 shadow-soft transition-all hover:border-held hover:shadow-soft-lg">
                    <div className="flex min-w-0 items-start gap-3">
                      <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-accent-hover dark:text-accent">
                        <Tag size={22} weight="fill" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="available">{discountBadge}</Badge>
                          <span className="text-[11px] font-semibold uppercase tracking-wide text-[#92400E] dark:text-[#FBBF24]">
                            {promo.venue ? promo.venue.name : 'Toàn hệ thống'}
                          </span>
                        </div>
                        <p className="mt-1 truncate font-heading text-base font-bold text-foreground">
                          Đang có đợt Sale — {promo.name} {discountBadge}
                        </p>
                        {promo.minBookingAmountVnd > 0 ? (
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            Đơn từ {formatVnd(promo.minBookingAmountVnd)}
                            {promo.maxDiscountVnd
                              ? ` • Giảm tối đa ${formatVnd(promo.maxDiscountVnd)}`
                              : ''}
                          </p>
                        ) : promo.description ? (
                          <p className="mt-0.5 truncate text-xs text-muted-foreground">
                            {promo.description}
                          </p>
                        ) : (
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            Tự động áp dụng khi giữ chỗ
                          </p>
                        )}
                      </div>
                    </div>

                    {promo.venue ? (
                      <ArrowRight
                        size={18}
                        weight="bold"
                        aria-hidden="true"
                        className="shrink-0 text-primary-hover dark:text-primary"
                      />
                    ) : null}
                  </div>
                );

                return promo.venue ? (
                  <Link
                    key={promo.id}
                    href={`/venues/${promo.venue.slug}`}
                    className="block rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    {cardBody}
                  </Link>
                ) : (
                  <div key={promo.id}>{cardBody}</div>
                );
              })}
            </div>
          </section>
        ) : null}

        {/* Venue Cards Grid */}
        <section
          aria-labelledby="venues-list-heading"
          className="flex flex-col gap-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2
                id="venues-list-heading"
                className="font-heading text-2xl font-bold tracking-tight text-foreground sm:text-3xl"
              >
                Cụm sân đang mở đặt
              </h2>
              <p className="text-sm text-muted-foreground">
                {filteredVenuesQuery.isLoading
                  ? 'Đang tải danh sách cụm sân...'
                  : `Tìm thấy ${venues.length} cụm sân chuẩn Pickleball`}
              </p>
            </div>
          </div>

          {filteredVenuesQuery.isError ? (
            <Card className="border-destructive/40 p-6 text-center">
              <div className="mx-auto flex max-w-md flex-col items-center gap-3">
                <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-destructive/15 text-destructive">
                  <WarningCircle size={26} weight="fill" aria-hidden="true" />
                </span>
                <h3 className="font-heading text-xl font-bold text-foreground">
                  Không thể tải danh sách cụm sân
                </h3>
                <p className="text-sm text-muted-foreground">
                  Đã xảy ra lỗi kết nối máy chủ. Vui lòng thử tải lại.
                </p>
                <Button
                  variant="primary"
                  onClick={() => void filteredVenuesQuery.refetch()}
                >
                  Thử lại
                </Button>
              </div>
            </Card>
          ) : filteredVenuesQuery.isLoading ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              <VenueCardSkeleton />
              <VenueCardSkeleton />
              <VenueCardSkeleton />
            </div>
          ) : venues.length === 0 ? (
            <Card className="p-8 text-center sm:p-10">
              <div className="mx-auto flex max-w-md flex-col items-center gap-3">
                <span className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-muted text-primary-hover dark:text-primary">
                  <Racquet size={28} weight="bold" aria-hidden="true" />
                </span>
                <h3 className="font-heading text-xl font-bold text-foreground">
                  Không tìm thấy cụm sân phù hợp
                </h3>
                <p className="text-sm text-muted-foreground">
                  {hasFilters
                    ? 'Hãy thử đổi từ khóa tìm kiếm hoặc chọn khu vực khác.'
                    : 'Hiện chưa có cụm sân nào được mở đặt công khai. Vui lòng quay lại sau.'}
                </p>
                {hasFilters ? (
                  <Button
                    variant="outline"
                    onClick={handleResetFilters}
                    className="mt-1"
                  >
                    Hiển thị tất cả cụm sân
                  </Button>
                ) : null}
              </div>
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {venues.map((venue) => {
                const topCampaign = venue.activeAutoCampaigns[0] ?? null;

                return (
                  <Card
                    key={venue.id}
                    className="flex flex-col justify-between overflow-hidden transition-all duration-150 hover:border-primary/60 hover:shadow-soft-lg"
                  >
                    <CardHeader className="gap-2.5 pb-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Badge variant="primary">
                          <MapPin size={12} weight="fill" aria-hidden="true" />
                          <span>
                            {venue.district}, {venue.city}
                          </span>
                        </Badge>

                        {topCampaign ? (
                          <Badge variant="available">
                            <Tag size={12} weight="fill" aria-hidden="true" />
                            <span>
                              SALE{' '}
                              {formatPromotionTag(
                                topCampaign.discountType,
                                topCampaign.discountValue,
                              )}
                            </span>
                          </Badge>
                        ) : null}
                      </div>

                      <CardTitle className="line-clamp-2 text-xl sm:text-2xl">
                        {venue.name}
                      </CardTitle>

                      <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground sm:text-sm">
                        {venue.address}
                      </p>
                    </CardHeader>

                    <CardContent className="flex flex-col gap-3 pb-4">
                      <div className="grid grid-cols-2 gap-2">
                        <div className="flex items-center gap-2 rounded-xl border border-border bg-muted/60 px-3 py-2.5">
                          <Clock
                            size={18}
                            weight="bold"
                            aria-hidden="true"
                            className="shrink-0 text-primary-hover dark:text-primary"
                          />
                          <div className="min-w-0">
                            <p className="text-[11px] text-muted-foreground">
                              Giờ mở cửa
                            </p>
                            <p className="truncate text-xs font-bold text-foreground">
                              {venue.openTime} – {venue.closeTime}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 rounded-xl border border-border bg-muted/60 px-3 py-2.5">
                          <Racquet
                            size={18}
                            weight="bold"
                            aria-hidden="true"
                            className="shrink-0 text-accent-hover dark:text-accent"
                          />
                          <div className="min-w-0">
                            <p className="text-[11px] text-muted-foreground">
                              Quy mô sân
                            </p>
                            <p className="truncate text-xs font-bold text-foreground">
                              {venue.activeCourtsCount} sân hoạt động
                            </p>
                          </div>
                        </div>
                      </div>

                      {topCampaign ? (
                        <div className="flex items-center gap-2 rounded-xl border border-held/35 bg-held/10 px-3 py-2 text-xs font-semibold text-[#92400E] dark:text-[#FBBF24]">
                          <Fire
                            size={15}
                            weight="fill"
                            aria-hidden="true"
                            className="shrink-0"
                          />
                          <span className="truncate">{topCampaign.name}</span>
                        </div>
                      ) : null}

                      <div className="flex items-baseline justify-between rounded-xl border border-border bg-background/80 px-3.5 py-2.5">
                        <span className="text-xs font-medium text-muted-foreground">
                          Giá chỉ từ
                        </span>
                        <span className="font-heading text-xl font-bold text-foreground">
                          {venue.lowestPricePerHourVnd !== null
                            ? `${formatVnd(venue.lowestPricePerHourVnd)}/giờ`
                            : 'Xem bảng giá'}
                        </span>
                      </div>
                    </CardContent>

                    <CardFooter>
                      <Link
                        href={`/venues/${venue.slug}`}
                        className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-primary-hover px-4 text-sm font-semibold text-primary-foreground shadow-soft transition-all hover:brightness-95 dark:bg-primary dark:text-[#0B1220] dark:hover:bg-primary-hover"
                      >
                        <span>Xem lịch &amp; Đặt sân</span>
                        <ArrowRight size={17} weight="bold" aria-hidden="true" />
                      </Link>
                    </CardFooter>
                  </Card>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
