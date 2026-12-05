'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Buildings,
  CheckCircle,
  Clock,
  MapPin,
  PauseCircle,
  PlayCircle,
  User,
  Warning,
  X,
  XCircle,
} from '@phosphor-icons/react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import { ApiError, apiFetch } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import {
  getVenueStatusMeta,
  type AdminVenueRecord,
  type UpdateVenueStatusResponse,
  type VenueStatusValue,
} from '@/lib/dashboard-types';

type VenueStatusFilter = 'ALL' | VenueStatusValue;

const STATUS_FILTERS: Array<{ key: VenueStatusFilter; label: string }> = [
  { key: 'ALL', label: 'Tất cả' },
  { key: 'PENDING_APPROVAL', label: 'Chờ duyệt' },
  { key: 'APPROVED', label: 'Đã duyệt' },
  { key: 'SUSPENDED', label: 'Tạm ngưng' },
];

export default function AdminVenuesPage() {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  const [statusFilter, setStatusFilter] =
    React.useState<VenueStatusFilter>('ALL');
  const [suspendNotice, setSuspendNotice] = React.useState<{
    venueName: string;
    affectedCount: number;
  } | null>(null);

  const venuesQuery = useQuery({
    queryKey: ['admin-venues', statusFilter],
    queryFn: () => {
      const qs =
        statusFilter !== 'ALL' ? `?status=${encodeURIComponent(statusFilter)}` : '';
      return apiFetch<AdminVenueRecord[]>(`/api/admin/venues${qs}`);
    },
  });

  const updateStatusMutation = useMutation({
    mutationFn: ({
      venueId,
      status,
    }: {
      venueId: string;
      venueName: string;
      status: VenueStatusValue;
    }) =>
      apiFetch<UpdateVenueStatusResponse>(
        `/api/admin/venues/${encodeURIComponent(venueId)}/status`,
        {
          method: 'PATCH',
          body: { status },
        },
      ),
    onSuccess: (res, variables) => {
      if (variables.status === 'SUSPENDED') {
        if (res.affectedActiveBookingsCount > 0) {
          setSuspendNotice({
            venueName: variables.venueName,
            affectedCount: res.affectedActiveBookingsCount,
          });
          pushToast({
            type: 'warning',
            title: `Đã tạm ngưng ${variables.venueName}`,
            description: `Lưu ý: Cụm sân hiện có ${res.affectedActiveBookingsCount} đơn đặt đang hiệu lực cần chủ sân xử lý.`,
          });
        } else {
          pushToast({
            type: 'info',
            title: `Đã tạm ngưng ${variables.venueName}`,
            description: 'Không có đơn đặt sắp tới bị ảnh hưởng.',
          });
        }
      } else if (variables.status === 'APPROVED') {
        pushToast({
          type: 'success',
          title: `Đã phê duyệt ${variables.venueName}`,
          description: 'Cụm sân đã hiển thị công khai và sẵn sàng nhận đặt chỗ.',
        });
      }

      void queryClient.invalidateQueries({ queryKey: ['admin-venues'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-analytics'] });
      void queryClient.invalidateQueries({
        queryKey: ['admin-analytics-badges'],
      });
    },
    onError: (error) => {
      pushToast({
        type: 'error',
        title: 'Không thể cập nhật trạng thái cụm sân',
        description:
          error instanceof ApiError
            ? error.message
            : 'Cụm sân chưa đáp ứng đủ điều kiện phê duyệt.',
      });
    },
  });

  const venues = venuesQuery.data ?? [];

  return (
    <div className="flex flex-col gap-5">
      {/* Header */}
      <div className="rounded-2xl border border-border bg-card p-5 shadow-soft">
        <h1 className="font-heading text-2xl font-bold text-foreground sm:text-3xl">
          Hàng đợi duyệt & quản lý cụm sân
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Kiểm tra danh sách điều kiện sẵn sàng trước khi phê duyệt mở bán, hoặc tạm ngưng cụm sân vi phạm chính sách.
        </p>
      </div>

      {/* Suspend Active-Booking Notice Banner */}
      {suspendNotice ? (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-2xl border border-held/50 bg-held/15 p-4 text-sm text-[#92400E] dark:text-[#FBBF24]"
        >
          <div className="flex items-start gap-2.5">
            <Warning size={20} weight="fill" className="mt-0.5 shrink-0" />
            <div>
              <p className="font-bold">
                Đã tạm ngưng {suspendNotice.venueName} — có{' '}
                {suspendNotice.affectedCount} đơn đặt đang hiệu lực!
              </p>
              <p className="mt-0.5 text-xs opacity-90">
                Cụm sân đã bị ẩn khỏi trang tìm kiếm và chặn đặt mới. Các đơn đặt sắp tới không bị tự động hủy để tránh mất lịch đột ngột của người chơi.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSuspendNotice(null)}
            aria-label="Đóng thông báo"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl hover:bg-held/20"
          >
            <X size={16} weight="bold" />
          </button>
        </div>
      ) : null}

      {/* Status Filter Tabs */}
      <div
        role="tablist"
        aria-label="Lọc trạng thái cụm sân"
        className="flex gap-2 overflow-x-auto pb-1"
      >
        {STATUS_FILTERS.map((tab) => {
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

      {/* Venues Queue */}
      {venuesQuery.isLoading ? (
        <div className="flex flex-col gap-4">
          <Skeleton className="h-44 w-full rounded-2xl" />
          <Skeleton className="h-44 w-full rounded-2xl" />
        </div>
      ) : venuesQuery.isError ? (
        <Card className="border-destructive/40 p-6 text-center">
          <p className="text-sm font-semibold text-foreground">
            Không thể tải danh sách cụm sân.
          </p>
          <Button
            variant="outline"
            className="mt-3"
            onClick={() => void venuesQuery.refetch()}
          >
            Thử lại
          </Button>
        </Card>
      ) : venues.length === 0 ? (
        <Card className="p-8 text-center">
          <div className="mx-auto flex max-w-md flex-col items-center gap-2">
            <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
              <Buildings size={24} weight="bold" />
            </span>
            <p className="font-heading text-xl font-bold text-foreground">
              Không có cụm sân nào trong mục này
            </p>
            <p className="text-sm text-muted-foreground">
              Thử chọn bộ lọc trạng thái khác để xem toàn bộ cụm sân trên nền tảng.
            </p>
          </div>
        </Card>
      ) : (
        <div className="flex flex-col gap-4">
          {venues.map((venue) => {
            const statusMeta = getVenueStatusMeta(venue.status);
            const hasCourts = venue.activeCourtsCount >= 1;
            const isReadyToApprove =
              hasCourts &&
              venue.hasWeekdayPricingCoverage &&
              venue.hasWeekendPricingCoverage;

            const isMutatingThis =
              updateStatusMutation.isPending &&
              updateStatusMutation.variables?.venueId === venue.id;

            return (
              <Card key={venue.id}>
                <CardContent className="flex flex-col gap-4 p-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-heading text-xl font-bold text-foreground">
                          {venue.name}
                        </h2>
                        <Badge variant={statusMeta.variant}>
                          {statusMeta.label}
                        </Badge>
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1">
                          <MapPin size={14} weight="bold" />
                          <span>
                            {venue.address}, {venue.district}, {venue.city}
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Clock size={14} weight="bold" />
                          <span>
                            {venue.openTime} – {venue.closeTime}
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <User size={14} weight="bold" />
                          <span>
                            Chủ sân:{' '}
                            <strong className="text-foreground">
                              {venue.owner.fullName}
                            </strong>{' '}
                            ({venue.owner.email})
                          </span>
                        </span>
                      </div>
                    </div>

                    {/* Action Buttons */}
                    <div className="flex flex-wrap gap-2">
                      {venue.status !== 'APPROVED' ? (
                        <Button
                          variant="accent"
                          size="sm"
                          disabled={!isReadyToApprove}
                          isLoading={
                            isMutatingThis &&
                            updateStatusMutation.variables?.status === 'APPROVED'
                          }
                          onClick={() =>
                            updateStatusMutation.mutate({
                              venueId: venue.id,
                              venueName: venue.name,
                              status: 'APPROVED',
                            })
                          }
                        >
                          <PlayCircle size={17} weight="bold" />
                          <span>
                            {venue.status === 'SUSPENDED'
                              ? 'Khôi phục duyệt'
                              : 'Phê duyệt cụm sân'}
                          </span>
                        </Button>
                      ) : null}

                      {venue.status !== 'SUSPENDED' ? (
                        <Button
                          variant="outline"
                          size="sm"
                          isLoading={
                            isMutatingThis &&
                            updateStatusMutation.variables?.status ===
                              'SUSPENDED'
                          }
                          onClick={() =>
                            updateStatusMutation.mutate({
                              venueId: venue.id,
                              venueName: venue.name,
                              status: 'SUSPENDED',
                            })
                          }
                          className="border-destructive/50 text-[#B91C1C] hover:bg-destructive/10 dark:text-[#FCA5A5]"
                        >
                          <PauseCircle size={17} weight="bold" />
                          <span>Tạm ngưng</span>
                        </Button>
                      ) : null}
                    </div>
                  </div>

                  {/* Readiness Checklist */}
                  <div className="rounded-xl border border-border bg-muted/40 p-3.5">
                    <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Kiểm tra điều kiện mở bán
                    </p>
                    <div className="grid gap-2 sm:grid-cols-3">
                      <div className="flex items-center gap-2 text-xs font-semibold">
                        {hasCourts ? (
                          <CheckCircle
                            size={17}
                            weight="fill"
                            className="shrink-0 text-accent-hover dark:text-accent"
                          />
                        ) : (
                          <XCircle
                            size={17}
                            weight="fill"
                            className="shrink-0 text-destructive"
                          />
                        )}
                        <span className="text-foreground">
                          ≥ 1 sân hoạt động ({venue.activeCourtsCount})
                        </span>
                      </div>

                      <div className="flex items-center gap-2 text-xs font-semibold">
                        {venue.hasWeekdayPricingCoverage ? (
                          <CheckCircle
                            size={17}
                            weight="fill"
                            className="shrink-0 text-accent-hover dark:text-accent"
                          />
                        ) : (
                          <XCircle
                            size={17}
                            weight="fill"
                            className="shrink-0 text-destructive"
                          />
                        )}
                        <span className="text-foreground">
                          Bảng giá T2–T6 phủ kín 100%
                        </span>
                      </div>

                      <div className="flex items-center gap-2 text-xs font-semibold">
                        {venue.hasWeekendPricingCoverage ? (
                          <CheckCircle
                            size={17}
                            weight="fill"
                            className="shrink-0 text-accent-hover dark:text-accent"
                          />
                        ) : (
                          <XCircle
                            size={17}
                            weight="fill"
                            className="shrink-0 text-destructive"
                          />
                        )}
                        <span className="text-foreground">
                          Bảng giá Cuối tuần phủ kín 100%
                        </span>
                      </div>
                    </div>

                    {!isReadyToApprove && venue.status !== 'APPROVED' ? (
                      <p className="mt-2.5 text-xs font-medium text-[#92400E] dark:text-[#FBBF24]">
                        Chưa thể phê duyệt vì chủ sân chưa hoàn tất đủ 3 điều kiện trên.
                      </p>
                    ) : null}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
