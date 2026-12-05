'use client';

import * as React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  Buildings,
  CheckCircle,
  ClockCountdown,
  CurrencyCircleDollar,
  Scales,
  ShieldWarning,
  Users,
} from '@phosphor-icons/react';
import { formatVnd } from '@pickleslot/shared';
import {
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
import {
  formatCompactVndAxis,
  formatShortDateVi,
  getDefaultDateRange,
  type AdminAnalyticsResponse,
} from '@/lib/dashboard-types';

export default function AdminOverviewPage() {
  const defaultRange = React.useMemo(() => getDefaultDateRange(30), []);
  const [fromDate, setFromDate] = React.useState(defaultRange.from);
  const [toDate, setToDate] = React.useState(defaultRange.to);

  const analyticsQuery = useQuery({
    queryKey: ['admin-analytics', fromDate, toDate],
    queryFn: () => {
      const params = new URLSearchParams();
      if (fromDate) params.set('from', fromDate);
      if (toDate) params.set('to', toDate);
      return apiFetch<AdminAnalyticsResponse>(
        `/api/admin/analytics?${params.toString()}`,
      );
    },
    enabled: Boolean(fromDate && toDate && fromDate <= toDate),
  });

  const data = analyticsQuery.data;
  const isInvalidDateRange = Boolean(fromDate && toDate && fromDate > toDate);

  function applyQuickRange(days: number) {
    const next = getDefaultDateRange(days);
    setFromDate(next.from);
    setToDate(next.to);
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Header & Date Filter */}
      <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-soft">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-heading text-2xl font-bold text-foreground sm:text-3xl">
              Tổng quan nền tảng PickleSlot
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Theo dõi tổng GMV toàn sàn, cụm sân chờ phê duyệt, người dùng và cảnh báo thanh toán muộn cần hoàn tiền.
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

        <div className="grid gap-3 sm:grid-cols-2 lg:max-w-lg">
          <div className="flex flex-col gap-1">
            <label
              htmlFor="admin-analytics-from"
              className="text-xs font-semibold text-muted-foreground"
            >
              Từ ngày
            </label>
            <input
              id="admin-analytics-from"
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-border bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label
              htmlFor="admin-analytics-to"
              className="text-xs font-semibold text-muted-foreground"
            >
              Đến ngày
            </label>
            <input
              id="admin-analytics-to"
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-border bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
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
            Không thể tải số liệu tổng quan nền tảng.
          </p>
          <Button
            variant="outline"
            className="mt-3"
            onClick={() => void analyticsQuery.refetch()}
          >
            Thử lại
          </Button>
        </Card>
      ) : data ? (
        <>
          {/* Unresolved Late Payments Alert Card */}
          <Card
            className={
              data.unresolvedLatePaymentsCount > 0
                ? 'border-destructive/50 bg-destructive/5'
                : 'border-accent/40'
            }
          >
            <CardContent className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <span
                  className={
                    data.unresolvedLatePaymentsCount > 0
                      ? 'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-destructive/15 text-[#B91C1C] dark:text-[#FCA5A5]'
                      : 'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-accent-hover dark:text-accent'
                  }
                >
                  {data.unresolvedLatePaymentsCount > 0 ? (
                    <ShieldWarning size={24} weight="fill" />
                  ) : (
                    <CheckCircle size={24} weight="fill" />
                  )}
                </span>
                <div>
                  <p className="font-heading text-lg font-bold text-foreground">
                    {data.unresolvedLatePaymentsCount > 0
                      ? `Có ${data.unresolvedLatePaymentsCount} giao dịch thanh toán muộn chờ hoàn tiền`
                      : 'Không có giao dịch thanh toán muộn tồn đọng'}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {data.unresolvedLatePaymentsCount > 0
                      ? 'Khách đã chuyển khoản sau khi hết giờ giữ chỗ. Cần kiểm tra và xác nhận hoàn tiền tại bàn đối soát.'
                      : 'Tất cả giao dịch thanh toán muộn (nếu có) đã được đối soát và hoàn tiền đầy đủ.'}
                  </p>
                </div>
              </div>

              <Link
                href="/admin/reconciliation"
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-primary-hover px-4 text-sm font-semibold text-primary-foreground shadow-soft transition-all hover:brightness-95 dark:bg-primary"
              >
                <Scales size={18} weight="bold" />
                <span>Mở bàn đối soát</span>
                <ArrowRight size={16} weight="bold" />
              </Link>
            </CardContent>
          </Card>

          {/* 4 Platform KPI Cards */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Card className="p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Tổng GMV toàn sàn
                  </p>
                  <p className="mt-2 font-heading text-2xl font-bold text-foreground sm:text-3xl">
                    {formatVnd(data.platformGmvVnd)}
                  </p>
                </div>
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-accent-hover dark:text-accent">
                  <CurrencyCircleDollar size={22} weight="fill" />
                </span>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Tổng ưu đãi đã giảm: {formatVnd(data.platformDiscountVnd)}
              </p>
            </Card>

            <Card className="p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Tổng cụm sân
                  </p>
                  <p className="mt-2 font-heading text-2xl font-bold text-foreground sm:text-3xl">
                    {data.totalVenues}
                  </p>
                </div>
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary-hover dark:text-primary">
                  <Buildings size={22} weight="fill" />
                </span>
              </div>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                <Badge variant="available">
                  {data.approvedVenuesCount} đã duyệt
                </Badge>
                {data.suspendedVenuesCount > 0 ? (
                  <Badge variant="destructive">
                    {data.suspendedVenuesCount} tạm ngưng
                  </Badge>
                ) : null}
              </div>
            </Card>

            <Card className="p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Cụm sân chờ duyệt
                  </p>
                  <p className="mt-2 font-heading text-2xl font-bold text-foreground sm:text-3xl">
                    {data.pendingVenuesCount}
                  </p>
                </div>
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-held/15 text-[#92400E] dark:text-held">
                  <ClockCountdown size={22} weight="fill" />
                </span>
              </div>
              <Link
                href="/admin/venues"
                className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-primary-hover hover:underline dark:text-primary"
              >
                <span>Mở hàng đợi duyệt sân</span>
                <ArrowRight size={13} weight="bold" />
              </Link>
            </Card>

            <Card className="p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Tổng người dùng
                  </p>
                  <p className="mt-2 font-heading text-2xl font-bold text-foreground sm:text-3xl">
                    {data.totalUsers}
                  </p>
                </div>
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground">
                  <Users size={22} weight="fill" />
                </span>
              </div>
              <Link
                href="/admin/users"
                className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-primary-hover hover:underline dark:text-primary"
              >
                <span>Quản lý tài khoản</span>
                <ArrowRight size={13} weight="bold" />
              </Link>
            </Card>
          </div>

          {/* Top Venues Bar Chart */}
          <Card>
            <CardHeader>
              <CardTitle>Top cụm sân theo doanh thu</CardTitle>
              <CardDescription>
                Xếp hạng 5 cụm sân có doanh thu xác nhận cao nhất từ{' '}
                {formatShortDateVi(data.from)} đến {formatShortDateVi(data.to)}.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {data.topVenues.length === 0 ? (
                <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-border text-sm text-muted-foreground">
                  Chưa có đơn xác nhận nào trong khoảng thời gian đã chọn.
                </div>
              ) : (
                <div className="grid gap-6 lg:grid-cols-12 lg:items-center">
                  <div className="h-72 w-full lg:col-span-7">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={data.topVenues}
                        margin={{ top: 10, right: 16, left: 0, bottom: 8 }}
                      >
                        <CartesianGrid
                          strokeDasharray="3 3"
                          stroke="var(--color-border)"
                          vertical={false}
                        />
                        <XAxis
                          dataKey="name"
                          tick={{
                            fill: 'var(--color-muted-foreground)',
                            fontSize: 11,
                          }}
                          axisLine={false}
                          tickLine={false}
                          interval={0}
                          tickFormatter={(val: string) =>
                            val.length > 16 ? `${val.slice(0, 15)}…` : val
                          }
                        />
                        <YAxis
                          tickFormatter={formatCompactVndAxis}
                          tick={{
                            fill: 'var(--color-muted-foreground)',
                            fontSize: 12,
                          }}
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
                            'Doanh thu xác nhận',
                          ]}
                        />
                        <Bar
                          dataKey="revenueVnd"
                          fill="var(--color-primary)"
                          radius={[8, 8, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>

                  <div className="flex flex-col gap-2.5 lg:col-span-5">
                    {data.topVenues.map((venue, idx) => (
                      <div
                        key={venue.venueId}
                        className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/40 px-3.5 py-2.5"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/15 font-heading text-sm font-bold text-primary-hover dark:text-primary">
                            #{idx + 1}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-foreground">
                              {venue.name}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {venue.confirmedCount} đơn xác nhận
                            </p>
                          </div>
                        </div>
                        <span className="shrink-0 font-heading text-base font-bold text-accent-hover dark:text-accent">
                          {formatVnd(venue.revenueVnd)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  );
}
