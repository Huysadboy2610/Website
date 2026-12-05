'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle,
  Clock,
  CurrencyCircleDollar,
  EnvelopeSimple,
  Phone,
  Racquet,
  Scales,
  ShieldWarning,
  Storefront,
  User,
} from '@phosphor-icons/react';
import { formatVnd } from '@pickleslot/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import { ApiError, apiFetch } from '@/lib/api-client';
import { formatBookingDateTimeRange } from '@/lib/booking-types';
import { cn } from '@/lib/cn';
import {
  formatDateTimeVi,
  type AdminAnalyticsResponse,
  type ReconciliationItem,
} from '@/lib/dashboard-types';

type ReconciliationFilter = 'ALL' | 'LATE_PAYMENT_NEEDS_REFUND' | 'REFUNDED';

const FILTER_TABS: Array<{ key: ReconciliationFilter; label: string }> = [
  { key: 'ALL', label: 'Tất cả' },
  { key: 'LATE_PAYMENT_NEEDS_REFUND', label: 'Cần hoàn tiền' },
  { key: 'REFUNDED', label: 'Đã hoàn tiền' },
];

export default function AdminReconciliationPage() {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  const [statusFilter, setStatusFilter] =
    React.useState<ReconciliationFilter>('ALL');

  const reconciliationQuery = useQuery({
    queryKey: ['admin-reconciliation', statusFilter],
    queryFn: () => {
      const qs =
        statusFilter !== 'ALL'
          ? `?status=${encodeURIComponent(statusFilter)}`
          : '';
      return apiFetch<ReconciliationItem[]>(`/api/admin/reconciliation${qs}`);
    },
  });

  const refundMutation = useMutation({
    mutationFn: (txId: string) =>
      apiFetch<ReconciliationItem>(
        `/api/admin/reconciliation/${encodeURIComponent(txId)}/refund`,
        {
          method: 'POST',
        },
      ),
    onSuccess: (updated) => {
      pushToast({
        type: 'success',
        title: 'Đã xác nhận hoàn tiền',
        description: `Giao dịch ${updated.paymentCode} (${formatVnd(updated.amountVnd)}) đã chuyển sang trạng thái Đã hoàn tiền.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['admin-reconciliation'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-analytics'] });
      void queryClient.invalidateQueries({
        queryKey: ['admin-analytics-badges'],
      });
    },
    onError: (error) => {
      pushToast({
        type: 'error',
        title: 'Không thể xác nhận hoàn tiền',
        description:
          error instanceof ApiError ? error.message : 'Vui lòng thử lại.',
      });
    },
  });

  const summaryQuery = useQuery({
    queryKey: ['admin-analytics-badges'],
    queryFn: () => apiFetch<AdminAnalyticsResponse>('/api/admin/analytics'),
  });

  const items = reconciliationQuery.data ?? [];
  const unresolvedCount =
    summaryQuery.data?.unresolvedLatePaymentsCount ??
    items.filter((item) => item.status === 'LATE_PAYMENT_NEEDS_REFUND').length;

  return (
    <div className="flex flex-col gap-5">
      {/* Header */}
      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 shadow-soft sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-heading text-2xl font-bold text-foreground sm:text-3xl">
            Bàn đối soát thanh toán muộn
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Xử lý các giao dịch chuyển khoản đến sau khi đơn đã hết hạn giữ chỗ (LATE_PAYMENT_NEEDS_REFUND) và đánh dấu đã hoàn tiền.
          </p>
        </div>

        <Badge
          variant={unresolvedCount > 0 ? 'destructive' : 'available'}
          className="self-start px-3 py-1 text-sm sm:self-center"
        >
          {unresolvedCount > 0 ? (
            <>
              <ShieldWarning size={15} weight="fill" />
              <span>{unresolvedCount} giao dịch chờ hoàn</span>
            </>
          ) : (
            <>
              <CheckCircle size={15} weight="fill" />
              <span>Sạch tồn đọng</span>
            </>
          )}
        </Badge>
      </div>

      {/* Filter Tabs */}
      <div
        role="tablist"
        aria-label="Lọc trạng thái đối soát"
        className="flex gap-2 overflow-x-auto pb-1"
      >
        {FILTER_TABS.map((tab) => {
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

      {/* Transactions List */}
      {reconciliationQuery.isLoading ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-36 w-full rounded-2xl" />
          <Skeleton className="h-36 w-full rounded-2xl" />
        </div>
      ) : reconciliationQuery.isError ? (
        <Card className="border-destructive/40 p-6 text-center">
          <p className="text-sm font-semibold text-foreground">
            Không thể tải danh sách giao dịch đối soát.
          </p>
          <Button
            variant="outline"
            className="mt-3"
            onClick={() => void reconciliationQuery.refetch()}
          >
            Thử lại
          </Button>
        </Card>
      ) : items.length === 0 ? (
        <Card className="p-8 text-center">
          <div className="mx-auto flex max-w-md flex-col items-center gap-2">
            <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
              <Scales size={24} weight="bold" />
            </span>
            <p className="font-heading text-xl font-bold text-foreground">
              Không có giao dịch đối soát nào
            </p>
            <p className="text-sm text-muted-foreground">
              Khi xảy ra trường hợp thanh toán muộn sau hết hạn giữ chỗ, giao dịch sẽ xuất hiện tại đây để bạn xác nhận hoàn tiền.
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
                    <th className="px-4 py-3 font-semibold">Giao dịch & Đơn</th>
                    <th className="px-4 py-3 font-semibold">Khách hàng</th>
                    <th className="px-4 py-3 font-semibold">Cụm sân & Khung giờ</th>
                    <th className="px-4 py-3 font-semibold">Số tiền</th>
                    <th className="px-4 py-3 font-semibold">Trạng thái</th>
                    <th className="px-4 py-3 text-right font-semibold">
                      Thao tác
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {items.map((item) => {
                    const needsRefund =
                      item.status === 'LATE_PAYMENT_NEEDS_REFUND';
                    const { dateLabel, timeRangeLabel } =
                      formatBookingDateTimeRange(
                        item.booking.startTime,
                        item.booking.endTime,
                      );
                    const isRefunding =
                      refundMutation.isPending &&
                      refundMutation.variables === item.id;

                    return (
                      <tr
                        key={item.id}
                        className="transition-colors hover:bg-muted/30"
                      >
                        <td className="px-4 py-3.5 align-top">
                          <p className="font-mono text-xs font-bold text-foreground">
                            {item.paymentCode}
                          </p>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            Đơn:{' '}
                            <span className="font-mono font-semibold text-foreground">
                              {item.booking.code}
                            </span>
                          </p>
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            TT lúc: {formatDateTimeVi(item.paidAt)}
                          </p>
                        </td>

                        <td className="px-4 py-3.5 align-top">
                          <p className="font-semibold text-foreground">
                            {item.booking.customer.fullName}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {item.booking.customer.email}
                          </p>
                          {item.booking.customer.phone ? (
                            <p className="text-xs text-muted-foreground">
                              {item.booking.customer.phone}
                            </p>
                          ) : null}
                        </td>

                        <td className="px-4 py-3.5 align-top">
                          <p className="font-semibold text-foreground">
                            {item.booking.venue.name}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {item.booking.court.name} • {timeRangeLabel} (
                            {dateLabel})
                          </p>
                        </td>

                        <td className="px-4 py-3.5 align-top">
                          <p className="font-heading text-base font-bold text-foreground">
                            {formatVnd(item.amountVnd)}
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            {item.provider}
                          </p>
                        </td>

                        <td className="px-4 py-3.5 align-top">
                          {needsRefund ? (
                            <Badge variant="destructive">
                              <ShieldWarning size={12} weight="fill" />
                              <span>Cần hoàn tiền</span>
                            </Badge>
                          ) : (
                            <div className="flex flex-col gap-1">
                              <Badge variant="available">
                                <CheckCircle size={12} weight="fill" />
                                <span>Đã hoàn tiền</span>
                              </Badge>
                              <span className="text-[11px] text-muted-foreground">
                                {formatDateTimeVi(item.refundedAt)}
                              </span>
                            </div>
                          )}
                        </td>

                        <td className="px-4 py-3.5 align-top text-right">
                          {needsRefund ? (
                            <Button
                              variant="accent"
                              size="sm"
                              isLoading={isRefunding}
                              onClick={() => refundMutation.mutate(item.id)}
                            >
                              <CurrencyCircleDollar size={17} weight="bold" />
                              <span>Xác nhận đã hoàn tiền</span>
                            </Button>
                          ) : (
                            <span className="text-xs font-medium text-muted-foreground">
                              Đã hoàn tất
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
            {items.map((item) => {
              const needsRefund = item.status === 'LATE_PAYMENT_NEEDS_REFUND';
              const { dateLabel, timeRangeLabel } = formatBookingDateTimeRange(
                item.booking.startTime,
                item.booking.endTime,
              );
              const isRefunding =
                refundMutation.isPending &&
                refundMutation.variables === item.id;

              return (
                <Card
                  key={item.id}
                  className={cn(needsRefund && 'border-destructive/40')}
                >
                  <CardContent className="flex flex-col gap-3 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-mono text-xs font-bold text-foreground">
                          {item.paymentCode}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span className="rounded-md bg-muted px-2 py-0.5 font-mono text-[11px] font-semibold text-foreground">
                            {item.booking.code}
                          </span>
                          {needsRefund ? (
                            <Badge variant="destructive">Cần hoàn tiền</Badge>
                          ) : (
                            <Badge variant="available">Đã hoàn tiền</Badge>
                          )}
                        </div>
                      </div>
                      <span className="shrink-0 font-heading text-lg font-bold text-foreground">
                        {formatVnd(item.amountVnd)}
                      </span>
                    </div>

                    <div className="flex flex-col gap-1 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                        <Storefront size={13} weight="bold" />
                        <span>{item.booking.venue.name}</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Racquet size={13} weight="bold" />
                        <span>{item.booking.court.name}</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5 font-mono">
                        <Clock size={13} weight="bold" />
                        <span>
                          {timeRangeLabel} • {dateLabel}
                        </span>
                      </span>
                    </div>

                    <div className="flex flex-col gap-1 rounded-xl border border-border bg-muted/40 p-2.5 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                        <User size={13} weight="bold" />
                        <span>{item.booking.customer.fullName}</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <EnvelopeSimple size={13} />
                        <span className="truncate">
                          {item.booking.customer.email}
                        </span>
                      </span>
                      {item.booking.customer.phone ? (
                        <span className="inline-flex items-center gap-1.5">
                          <Phone size={13} />
                          <span>{item.booking.customer.phone}</span>
                        </span>
                      ) : null}
                      <span className="text-[11px]">
                        Thanh toán muộn lúc: {formatDateTimeVi(item.paidAt)}
                      </span>
                      {item.refundedAt ? (
                        <span className="text-[11px] font-medium text-accent-hover dark:text-accent">
                          Đã hoàn tiền lúc: {formatDateTimeVi(item.refundedAt)}
                        </span>
                      ) : null}
                    </div>

                    {needsRefund ? (
                      <Button
                        variant="accent"
                        size="sm"
                        className="w-full"
                        isLoading={isRefunding}
                        onClick={() => refundMutation.mutate(item.id)}
                      >
                        <CurrencyCircleDollar size={17} weight="bold" />
                        <span>Xác nhận đã hoàn tiền</span>
                      </Button>
                    ) : null}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
