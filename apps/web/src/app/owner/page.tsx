'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  CalendarCheck,
  ChartBar,
  ChartLineUp,
  CheckCircle,
  ClockCountdown,
  CurrencyCircleDollar,
  Gauge,
  Tag,
  WarningCircle,
  XCircle,
} from '@phosphor-icons/react';
import { formatVnd } from '@pickleslot/shared';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { apiFetch } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import {
  formatCompactVndAxis,
  formatShortDateVi,
  getDefaultDateRange,
  type OwnerAnalyticsResponse,
  type OwnerVenueRecord,
} from '@/lib/dashboard-types';

type ChartMode = 'area' | 'bar';

export default function OwnerOverviewPage() {
  const defaultRange = React.useMemo(() => getDefaultDateRange(30), []);
  const [fromDate, setFromDate] = React.useState(defaultRange.from);
  const [toDate, setToDate] = React.useState(defaultRange.to);
  const [selectedVenueId, setSelectedVenueId] = React.useState('');
  const [chartMode, setChartMode] = React.useState<ChartMode>('area');

  const venuesQuery = useQuery({
    queryKey: ['owner-venues'],
    queryFn: () => apiFetch<OwnerVenueRecord[]>('/api/owner/venues'),
  });

  const analyticsQuery = useQuery({
    queryKey: ['owner-analytics', fromDate, toDate, selectedVenueId],
    queryFn: () => {
      const params = new URLSearchParams();
      if (fromDate) params.set('from', fromDate);
      if (toDate) params.set('to', toDate);
      if (selectedVenueId) params.set('venueId', selectedVenueId);
      return apiFetch<OwnerAnalyticsResponse>(
        `/api/owner/analytics?${params.toString()}`,
      );
    },
    enabled: Boolean(fromDate && toDate && fromDate <= toDate),
  });

  const data = analyticsQuery.data;
  const isInvalidDateRange = Boolean(fromDate && toDate && fromDate > toDate);

  const chartData = React.useMemo(() => {
    if (!data) return [];
    return data.dailyRevenue.map((point) => ({
      ...point,
      dateLabel: formatShortDateVi(point.date),
    }));
  }, [data]);

  function applyQuickRange(days: number) {
    const next = getDefaultDateRange(days);
    setFromDate(next.from);
    setToDate(next.to);
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Header & Filters */}
      <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-soft">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-heading text-2xl font-bold text-foreground sm:text-3xl">
              Tổng quan doanh thu & vận hành
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Theo dõi doanh thu đã xác nhận, tổng mức ưu đãi, tỷ lệ lấp đầy và hiệu suất từng cụm sân.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[
              { label: '7 ngày', days: 6 },
              { label: '30 ngày', days: 30 },
              { label: '90 ngày', days: 90 },
            ].map((preset) => (
              <Button
                key={preset.label}
                variant="outline"
                size="sm"
                onClick={() => applyQuickRange(preset.days)}
              >
                {preset.label}
              </Button>
            ))}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="flex flex-col gap-1">
            <label
              htmlFor="owner-analytics-from"
              className="text-xs font-semibold text-muted-foreground"
            >
              Từ ngày
            </label>
            <input
              id="owner-analytics-from"
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-border bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label
              htmlFor="owner-analytics-to"
              className="text-xs font-semibold text-muted-foreground"
            >
              Đến ngày
            </label>
            <input
              id="owner-analytics-to"
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-border bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label
              htmlFor="owner-analytics-venue"
              className="text-xs font-semibold text-muted-foreground"
            >
              Cụm sân
            </label>
            <select
              id="owner-analytics-venue"
              value={selectedVenueId}
              onChange={(e) => setSelectedVenueId(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-border bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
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

        {isInvalidDateRange ? (
          <div
            role="alert"
            className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-sm font-medium text-[#B91C1C] dark:text-[#FCA5A5]"
          >
            Ngày bắt đầu phải nhỏ hơn hoặc bằng ngày kết thúc.
          </div>
        ) : null}
      </div>

      {/* KPI Cards */}
      {analyticsQuery.isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Skeleton className="h-32 rounded-2xl" />
          <Skeleton className="h-32 rounded-2xl" />
          <Skeleton className="h-32 rounded-2xl" />
          <Skeleton className="h-32 rounded-2xl" />
        </div>
      ) : analyticsQuery.isError ? (
        <Card className="border-destructive/40 p-6 text-center">
          <p className="text-sm font-semibold text-foreground">
            Không thể tải dữ liệu thống kê doanh thu.
          </p>
          <Button
            variant="outline"
            className="mt-3"
            onClick={() => void analyticsQuery.refetch()}
          >
            Tải lại
          </Button>
        </Card>
      ) : data ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Card className="p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Doanh thu xác nhận
                  </p>
                  <p className="mt-2 font-heading text-2xl font-bold text-foreground sm:text-3xl">
                    {formatVnd(data.totalRevenueVnd)}
                  </p>
                </div>
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-accent-hover dark:text-accent">
                  <CurrencyCircleDollar size={22} weight="fill" />
                </span>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Tính từ {data.confirmedCount} đơn đã thanh toán thành công
              </p>
            </Card>

            <Card className="p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Tổng giảm giá
                  </p>
                  <p className="mt-2 font-heading text-2xl font-bold text-foreground sm:text-3xl">
                    {formatVnd(data.totalDiscountVnd)}
                  </p>
                </div>
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary-hover dark:text-primary">
                  <Tag size={22} weight="fill" />
                </span>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Áp dụng qua chiến dịch tự động & mã voucher
              </p>
            </Card>

            <Card className="p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Tỷ lệ lấp đầy
                  </p>
                  <p className="mt-2 font-heading text-2xl font-bold text-foreground sm:text-3xl">
                    {data.utilizationPercent.toFixed(1)}%
                  </p>
                </div>
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-held/15 text-[#92400E] dark:text-held">
                  <Gauge size={22} weight="fill" />
                </span>
              </div>
              <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary-hover transition-all dark:bg-primary"
                  style={{ width: `${Math.min(100, data.utilizationPercent)}%` }}
                />
              </div>
            </Card>

            <Card className="p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Trạng thái đơn đặt
                  </p>
                  <p className="mt-2 font-heading text-2xl font-bold text-foreground sm:text-3xl">
                    {data.confirmedCount +
                      data.cancelledCount +
                      data.expiredCount +
                      data.pendingCount}{' '}
                    đơn
                  </p>
                </div>
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground">
                  <CalendarCheck size={22} weight="fill" />
                </span>
              </div>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                <Badge variant="available">
                  <CheckCircle size={12} weight="fill" />
                  <span>{data.confirmedCount} xác nhận</span>
                </Badge>
                <Badge variant="destructive">
                  <XCircle size={12} weight="fill" />
                  <span>{data.cancelledCount} hủy</span>
                </Badge>
                <Badge variant="booked">
                  <WarningCircle size={12} weight="fill" />
                  <span>{data.expiredCount} quá hạn</span>
                </Badge>
                {data.pendingCount > 0 ? (
                  <Badge variant="held">
                    <ClockCountdown size={12} weight="fill" />
                    <span>{data.pendingCount} chờ TT</span>
                  </Badge>
                ) : null}
              </div>
            </Card>
          </div>

          {/* Daily Revenue Chart */}
          <Card>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle>Biểu đồ doanh thu theo ngày</CardTitle>
                <CardDescription>
                  Từ {formatShortDateVi(data.from)} đến {formatShortDateVi(data.to)} (chỉ tính đơn đã xác nhận).
                </CardDescription>
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setChartMode('area')}
                  className={cn(
                    'inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors',
                    chartMode === 'area'
                      ? 'border-primary bg-primary/15 text-primary-hover dark:text-primary'
                      : 'border-border bg-card text-muted-foreground hover:bg-muted',
                  )}
                >
                  <ChartLineUp size={16} weight="bold" />
                  <span>Vùng</span>
                </button>
                <button
                  type="button"
                  onClick={() => setChartMode('bar')}
                  className={cn(
                    'inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors',
                    chartMode === 'bar'
                      ? 'border-primary bg-primary/15 text-primary-hover dark:text-primary'
                      : 'border-border bg-card text-muted-foreground hover:bg-muted',
                  )}
                >
                  <ChartBar size={16} weight="bold" />
                  <span>Cột</span>
                </button>
              </div>
            </CardHeader>

            <CardContent>
              {chartData.length === 0 ? (
                <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-border text-sm text-muted-foreground">
                  Chưa có dữ liệu doanh thu trong khoảng thời gian đã chọn.
                </div>
              ) : (
                <div className="h-72 w-full sm:h-80">
                  <ResponsiveContainer width="100%" height="100%">
                    {chartMode === 'area' ? (
                      <AreaChart
                        data={chartData}
                        margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
                      >
                        <defs>
                          <linearGradient
                            id="ownerRevenueGradient"
                            x1="0"
                            y1="0"
                            x2="0"
                            y2="1"
                          >
                            <stop
                              offset="5%"
                              stopColor="var(--color-primary)"
                              stopOpacity={0.35}
                            />
                            <stop
                              offset="95%"
                              stopColor="var(--color-primary)"
                              stopOpacity={0.02}
                            />
                          </linearGradient>
                        </defs>
                        <CartesianGrid
                          strokeDasharray="3 3"
                          stroke="var(--color-border)"
                          vertical={false}
                        />
                        <XAxis
                          dataKey="dateLabel"
                          tick={{ fill: 'var(--color-muted-foreground)', fontSize: 12 }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          tickFormatter={formatCompactVndAxis}
                          tick={{ fill: 'var(--color-muted-foreground)', fontSize: 12 }}
                          axisLine={false}
                          tickLine={false}
                          width={52}
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: 'var(--color-card)',
                            borderColor: 'var(--color-border)',
                            borderRadius: '12px',
                            color: 'var(--color-foreground)',
                          }}
                          formatter={(value: number | string) => [
                            formatVnd(Number(value)),
                            'Doanh thu',
                          ]}
                          labelFormatter={(label, payload) => {
                            const item = payload?.[0]?.payload as
                              | { bookingsCount?: number }
                              | undefined;
                            return `Ngày ${String(label)} • ${item?.bookingsCount ?? 0} đơn xác nhận`;
                          }}
                        />
                        <Area
                          type="monotone"
                          dataKey="revenueVnd"
                          stroke="var(--color-primary)"
                          strokeWidth={2.5}
                          fill="url(#ownerRevenueGradient)"
                        />
                      </AreaChart>
                    ) : (
                      <BarChart
                        data={chartData}
                        margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
                      >
                        <CartesianGrid
                          strokeDasharray="3 3"
                          stroke="var(--color-border)"
                          vertical={false}
                        />
                        <XAxis
                          dataKey="dateLabel"
                          tick={{ fill: 'var(--color-muted-foreground)', fontSize: 12 }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          tickFormatter={formatCompactVndAxis}
                          tick={{ fill: 'var(--color-muted-foreground)', fontSize: 12 }}
                          axisLine={false}
                          tickLine={false}
                          width={52}
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: 'var(--color-card)',
                            borderColor: 'var(--color-border)',
                            borderRadius: '12px',
                            color: 'var(--color-foreground)',
                          }}
                          formatter={(value: number | string) => [
                            formatVnd(Number(value)),
                            'Doanh thu',
                          ]}
                          labelFormatter={(label, payload) => {
                            const item = payload?.[0]?.payload as
                              | { bookingsCount?: number }
                              | undefined;
                            return `Ngày ${String(label)} • ${item?.bookingsCount ?? 0} đơn xác nhận`;
                          }}
                        />
                        <Bar
                          dataKey="revenueVnd"
                          fill="var(--color-accent)"
                          radius={[8, 8, 0, 0]}
                        />
                      </BarChart>
                    )}
                  </ResponsiveContainer>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  );
}
