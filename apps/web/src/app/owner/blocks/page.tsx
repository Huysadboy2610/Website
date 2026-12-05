'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarBlank,
  Clock,
  LockKey,
  Plus,
  Racquet,
  Trash,
  WarningCircle,
} from '@phosphor-icons/react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import { ApiError, apiFetch } from '@/lib/api-client';
import {
  formatBookingDateTimeRange,
  getTodayDateInTimezone,
} from '@/lib/booking-types';
import {
  getBlockReasonMeta,
  toVnIsoFromDateAndTime,
  type BlockReasonValue,
  type CourtBlockRecord,
  type OwnerVenueRecord,
} from '@/lib/dashboard-types';
import { generateHalfHourOptions } from '@/lib/pricing-coverage';

export default function OwnerBlocksPage() {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  const [selectedVenueId, setSelectedVenueId] = React.useState('');
  const [selectedCourtId, setSelectedCourtId] = React.useState('');
  const [blockDate, setBlockDate] = React.useState(() =>
    getTodayDateInTimezone('Asia/Ho_Chi_Minh'),
  );
  const [startTime, setStartTime] = React.useState('08:00');
  const [endTime, setEndTime] = React.useState('10:00');
  const [reason, setReason] = React.useState<BlockReasonValue>('MAINTENANCE');
  const [note, setNote] = React.useState('');
  const [conflictError, setConflictError] = React.useState<string | null>(null);

  const venuesQuery = useQuery({
    queryKey: ['owner-venues'],
    queryFn: () => apiFetch<OwnerVenueRecord[]>('/api/owner/venues'),
  });

  const venues = React.useMemo(() => venuesQuery.data ?? [], [venuesQuery.data]);

  React.useEffect(() => {
    if (!selectedVenueId && venues.length > 0) {
      setSelectedVenueId(venues[0].id);
    }
  }, [venues, selectedVenueId]);

  const activeVenue = React.useMemo(
    () => venues.find((v) => v.id === selectedVenueId) ?? null,
    [venues, selectedVenueId],
  );

  React.useEffect(() => {
    if (!activeVenue) {
      setSelectedCourtId('');
      return;
    }
    const courts = activeVenue.courts;
    if (courts.length > 0 && !courts.some((c) => c.id === selectedCourtId)) {
      setSelectedCourtId(courts[0].id);
    } else if (courts.length === 0) {
      setSelectedCourtId('');
    }
  }, [activeVenue, selectedCourtId]);

  const timeOptions = React.useMemo(() => {
    if (!activeVenue) {
      return generateHalfHourOptions('06:00', '22:00');
    }
    return generateHalfHourOptions(activeVenue.openTime, activeVenue.closeTime);
  }, [activeVenue]);

  React.useEffect(() => {
    if (timeOptions.length >= 2) {
      if (!timeOptions.includes(startTime)) {
        setStartTime(timeOptions[0]);
      }
      if (!timeOptions.includes(endTime)) {
        setEndTime(timeOptions[Math.min(4, timeOptions.length - 1)]);
      }
    }
  }, [timeOptions, startTime, endTime]);

  const blocksQuery = useQuery({
    queryKey: ['owner-blocks', selectedVenueId],
    queryFn: () =>
      apiFetch<CourtBlockRecord[]>(
        `/api/owner/venues/${encodeURIComponent(selectedVenueId)}/blocks`,
      ),
    enabled: Boolean(selectedVenueId),
  });

  const createBlockMutation = useMutation({
    mutationFn: () =>
      apiFetch<CourtBlockRecord>(
        `/api/owner/courts/${encodeURIComponent(selectedCourtId)}/blocks`,
        {
          method: 'POST',
          body: {
            reason,
            note: note.trim() || null,
            startTime: toVnIsoFromDateAndTime(blockDate, startTime),
            endTime: toVnIsoFromDateAndTime(blockDate, endTime),
          },
        },
      ),
    onSuccess: () => {
      setConflictError(null);
      setNote('');
      pushToast({
        type: 'success',
        title: 'Đã tạo khung chặn giờ',
        description: `Khung ${startTime}–${endTime} ngày ${blockDate} đã được khóa trên lịch đặt sân.`,
      });
      void queryClient.invalidateQueries({
        queryKey: ['owner-blocks', selectedVenueId],
      });
    },
    onError: (error) => {
      if (error instanceof ApiError) {
        if (
          error.status === 409 ||
          error.message.includes('COURT_BLOCK_CONFLICTS_WITH_BOOKING') ||
          error.code === 'COURT_BLOCK_CONFLICTS_WITH_BOOKING'
        ) {
          setConflictError(
            'Khung giờ bạn chọn đang trùng với một đơn đặt sân (Chờ thanh toán hoặc Đã xác nhận). Vui lòng kiểm tra hoặc hủy đơn trước khi chặn giờ.',
          );
          return;
        }
        setConflictError(error.message);
      } else {
        setConflictError('Không thể tạo khung chặn giờ lúc này.');
      }
    },
  });

  const deleteBlockMutation = useMutation({
    mutationFn: ({ courtId, blockId }: { courtId: string; blockId: string }) =>
      apiFetch<{ deleted: boolean; id: string }>(
        `/api/owner/courts/${encodeURIComponent(courtId)}/blocks/${encodeURIComponent(blockId)}`,
        {
          method: 'DELETE',
        },
      ),
    onSuccess: () => {
      pushToast({
        type: 'success',
        title: 'Đã gỡ chặn giờ',
        description: 'Khung giờ đã được mở lại cho người chơi đặt sân.',
      });
      void queryClient.invalidateQueries({
        queryKey: ['owner-blocks', selectedVenueId],
      });
    },
    onError: (error) => {
      pushToast({
        type: 'error',
        title: 'Không thể gỡ chặn giờ',
        description:
          error instanceof ApiError ? error.message : 'Vui lòng thử lại.',
      });
    },
  });

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setConflictError(null);

    if (!selectedCourtId) {
      setConflictError('Vui lòng chọn sân con để chặn giờ.');
      return;
    }
    if (!blockDate) {
      setConflictError('Vui lòng chọn ngày chặn giờ.');
      return;
    }
    if (startTime >= endTime) {
      setConflictError('Giờ bắt đầu phải trước giờ kết thúc.');
      return;
    }

    createBlockMutation.mutate();
  }

  const blocks = blocksQuery.data ?? [];

  return (
    <div className="flex flex-col gap-5">
      {/* Header & Venue Selector */}
      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 shadow-soft sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-heading text-2xl font-bold text-foreground sm:text-3xl">
            Quản lý chặn giờ sân (Court Blocks)
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Khóa nhanh khung giờ cho bảo trì mặt sân, khách vãng lai hoặc tổ chức giải đấu nội bộ.
          </p>
        </div>

        {venues.length > 0 ? (
          <div className="flex flex-col gap-1 sm:min-w-[240px]">
            <label
              htmlFor="blocks-venue-select"
              className="text-xs font-semibold text-muted-foreground"
            >
              Cụm sân
            </label>
            <select
              id="blocks-venue-select"
              value={selectedVenueId}
              onChange={(e) => {
                setSelectedVenueId(e.target.value);
                setConflictError(null);
              }}
              className="min-h-[44px] rounded-xl border border-border bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {venues.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </div>

      {/* Create CourtBlock Form */}
      {!venuesQuery.isLoading && venues.length === 0 ? (
        <Card className="border-held/40 p-5">
          <p className="text-sm font-medium text-[#92400E] dark:text-held">
            Bạn chưa có cụm sân nào. Hãy tạo cụm sân và sân con trước ở mục{' '}
            <strong>Cụm sân & Sân con</strong> để sử dụng tính năng chặn giờ.
          </p>
        </Card>
      ) : null}

      {activeVenue ? (
        <Card>
          <CardHeader>
            <CardTitle>Tạo khung chặn giờ mới</CardTitle>
            <CardDescription>
              Hệ thống tự động kiểm tra xung đột với các đơn đang giữ chỗ hoặc đã xác nhận trên cùng sân.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {activeVenue.courts.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Cụm sân này chưa có sân con. Hãy thêm sân con trước tại mục Cụm sân & Sân con.
              </p>
            ) : (
              <form
                onSubmit={handleSubmit}
                className="flex flex-col gap-4"
                noValidate
              >
                {conflictError ? (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm font-medium text-[#B91C1C] dark:text-[#FCA5A5]"
                  >
                    <WarningCircle
                      size={20}
                      weight="fill"
                      className="mt-0.5 shrink-0"
                    />
                    <span>{conflictError}</span>
                  </div>
                ) : null}

                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="block-court-select"
                      className="text-sm font-semibold text-foreground"
                    >
                      Chọn sân
                    </label>
                    <select
                      id="block-court-select"
                      value={selectedCourtId}
                      onChange={(e) => setSelectedCourtId(e.target.value)}
                      className="min-h-[44px] rounded-xl border border-border bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      {activeVenue.courts.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="block-reason-select"
                      className="text-sm font-semibold text-foreground"
                    >
                      Lý do chặn giờ
                    </label>
                    <select
                      id="block-reason-select"
                      value={reason}
                      onChange={(e) =>
                        setReason(e.target.value as BlockReasonValue)
                      }
                      className="min-h-[44px] rounded-xl border border-border bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <option value="MAINTENANCE">Bảo trì sân</option>
                      <option value="WALK_IN">Khách vãng lai</option>
                      <option value="TOURNAMENT">Giải đấu</option>
                    </select>
                  </div>

                  <Input
                    label="Ngày áp dụng"
                    type="date"
                    value={blockDate}
                    onChange={(e) => setBlockDate(e.target.value)}
                    required
                  />

                  <div className="grid grid-cols-2 gap-2">
                    <div className="flex flex-col gap-1.5">
                      <label
                        htmlFor="block-start-time"
                        className="text-sm font-semibold text-foreground"
                      >
                        Từ
                      </label>
                      <select
                        id="block-start-time"
                        value={startTime}
                        onChange={(e) => setStartTime(e.target.value)}
                        className="min-h-[44px] rounded-xl border border-border bg-card px-2.5 text-sm font-mono text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        {timeOptions.slice(0, -1).map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <label
                        htmlFor="block-end-time"
                        className="text-sm font-semibold text-foreground"
                      >
                        Đến
                      </label>
                      <select
                        id="block-end-time"
                        value={endTime}
                        onChange={(e) => setEndTime(e.target.value)}
                        className="min-h-[44px] rounded-xl border border-border bg-card px-2.5 text-sm font-mono text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        {timeOptions.slice(1).map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  <div className="flex-1">
                    <Input
                      label="Ghi chú nội bộ (tùy chọn)"
                      placeholder="Ví dụ: Sơn lại vạch kẻ sân hoặc đặt nhóm khách quen"
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                    />
                  </div>
                  <Button
                    type="submit"
                    variant="primary"
                    isLoading={createBlockMutation.isPending}
                  >
                    <Plus size={18} weight="bold" />
                    <span>Khóa khung giờ</span>
                  </Button>
                </div>
              </form>
            )}
          </CardContent>
        </Card>
      ) : null}

      {/* Active Blocks List */}
      <Card>
        <CardHeader>
          <CardTitle>Danh sách khung giờ đang chặn</CardTitle>
          <CardDescription>
            Gỡ chặn bất kỳ lúc nào để mở lại khung giờ trên lịch đặt sân trực tuyến.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {blocksQuery.isLoading ? (
            <div className="flex flex-col gap-3">
              <Skeleton className="h-16 w-full rounded-xl" />
              <Skeleton className="h-16 w-full rounded-xl" />
            </div>
          ) : blocks.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-border p-8 text-center">
              <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-muted text-muted-foreground">
                <LockKey size={22} weight="bold" />
              </span>
              <p className="font-semibold text-foreground">
                Chưa có khung giờ nào bị chặn
              </p>
              <p className="text-xs text-muted-foreground">
                Tất cả khung giờ hoạt động của cụm sân đang mở cho người chơi đặt lịch.
              </p>
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-border bg-muted/60 text-xs uppercase tracking-wider text-muted-foreground">
                      <th className="px-4 py-3 font-semibold">Sân</th>
                      <th className="px-4 py-3 font-semibold">Ngày & Khung giờ</th>
                      <th className="px-4 py-3 font-semibold">Lý do</th>
                      <th className="px-4 py-3 font-semibold">Ghi chú</th>
                      <th className="px-4 py-3 text-right font-semibold">
                        Thao tác
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {blocks.map((block) => {
                      const reasonMeta = getBlockReasonMeta(block.reason);
                      const { dateLabel, timeRangeLabel } =
                        formatBookingDateTimeRange(
                          block.startTime,
                          block.endTime,
                          activeVenue?.timezone ?? 'Asia/Ho_Chi_Minh',
                        );
                      const isDeleting =
                        deleteBlockMutation.isPending &&
                        deleteBlockMutation.variables?.blockId === block.id;

                      return (
                        <tr
                          key={block.id}
                          className="transition-colors hover:bg-muted/30"
                        >
                          <td className="px-4 py-3 font-semibold text-foreground">
                            {block.court.name}
                          </td>
                          <td className="px-4 py-3 text-foreground">
                            <span className="font-mono font-semibold">
                              {timeRangeLabel}
                            </span>{' '}
                            <span className="text-xs text-muted-foreground">
                              • {dateLabel}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <Badge variant={reasonMeta.variant}>
                              {reasonMeta.label}
                            </Badge>
                          </td>
                          <td className="px-4 py-3 text-xs text-muted-foreground">
                            {block.note || '—'}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <Button
                              variant="outline"
                              size="sm"
                              isLoading={isDeleting}
                              onClick={() =>
                                deleteBlockMutation.mutate({
                                  courtId: block.courtId,
                                  blockId: block.id,
                                })
                              }
                              className="border-destructive/40 text-[#B91C1C] hover:bg-destructive/10 dark:text-[#FCA5A5]"
                            >
                              <Trash size={16} weight="bold" />
                              <span>Gỡ chặn</span>
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Stacked Cards */}
              <div className="grid gap-3 md:hidden">
                {blocks.map((block) => {
                  const reasonMeta = getBlockReasonMeta(block.reason);
                  const { dateLabel, timeRangeLabel } =
                    formatBookingDateTimeRange(
                      block.startTime,
                      block.endTime,
                      activeVenue?.timezone ?? 'Asia/Ho_Chi_Minh',
                    );
                  const isDeleting =
                    deleteBlockMutation.isPending &&
                    deleteBlockMutation.variables?.blockId === block.id;

                  return (
                    <div
                      key={block.id}
                      className="flex flex-col gap-2.5 rounded-xl border border-border bg-muted/30 p-3.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                          <Racquet size={15} weight="bold" />
                          <span>{block.court.name}</span>
                        </span>
                        <Badge variant={reasonMeta.variant}>
                          {reasonMeta.label}
                        </Badge>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1 font-mono font-semibold text-foreground">
                          <Clock size={14} weight="bold" />
                          <span>{timeRangeLabel}</span>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <CalendarBlank size={14} weight="bold" />
                          <span>{dateLabel}</span>
                        </span>
                      </div>

                      {block.note ? (
                        <p className="text-xs text-muted-foreground">
                          Ghi chú: {block.note}
                        </p>
                      ) : null}

                      <Button
                        variant="outline"
                        size="sm"
                        isLoading={isDeleting}
                        onClick={() =>
                          deleteBlockMutation.mutate({
                            courtId: block.courtId,
                            blockId: block.id,
                          })
                        }
                        className="w-full border-destructive/40 text-[#B91C1C] hover:bg-destructive/10 dark:text-[#FCA5A5]"
                      >
                        <Trash size={16} weight="bold" />
                        <span>Gỡ chặn giờ</span>
                      </Button>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
