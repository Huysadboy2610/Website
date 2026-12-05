'use client';

import * as React from 'react';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle,
  Clock,
  FloppyDisk,
  MagicWand,
  Plus,
  Trash,
  Warning,
  WarningCircle,
} from '@phosphor-icons/react';
import { formatVnd } from '@pickleslot/shared';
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
import { useToast } from '@/components/ui/toast';
import { ApiError, apiFetch } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import type {
  DayTypeValue,
  OwnerPricingRuleRecord,
  OwnerVenueRecord,
} from '@/lib/dashboard-types';
import {
  evaluatePricingCoverage,
  generateHalfHourOptions,
  suggestNextGapRule,
  type PricingRuleInputItem,
} from '@/lib/pricing-coverage';

interface EditableRuleRow {
  id: string;
  startTime: string;
  endTime: string;
  pricePerHourVnd: string;
}

function makeRowId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function OwnerPricingContent() {
  const searchParams = useSearchParams();
  const initialVenueParam = searchParams.get('venueId') ?? '';
  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  const [selectedVenueId, setSelectedVenueId] =
    React.useState(initialVenueParam);
  const [selectedCourtId, setSelectedCourtId] = React.useState<string>(''); // '' means Venue Default (null)
  const [dayType, setDayType] = React.useState<DayTypeValue>('WEEKDAY');
  const [rows, setRows] = React.useState<EditableRuleRow[]>([]);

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

  // Sync rows when venue, court target, or dayType changes
  React.useEffect(() => {
    if (!activeVenue) {
      setRows([]);
      return;
    }

    const targetCourtId = selectedCourtId || null;
    const matching = activeVenue.pricingRules
      .filter(
        (rule) =>
          rule.dayType === dayType && rule.courtId === targetCourtId,
      )
      .sort((a, b) => a.startTime.localeCompare(b.startTime));

    if (matching.length > 0) {
      setRows(
        matching.map((rule) => ({
          id: rule.id,
          startTime: rule.startTime,
          endTime: rule.endTime,
          pricePerHourVnd: String(rule.pricePerHourVnd),
        })),
      );
    } else if (targetCourtId === null) {
      setRows([
        {
          id: makeRowId(),
          startTime: activeVenue.openTime,
          endTime: activeVenue.closeTime,
          pricePerHourVnd: dayType === 'WEEKEND' ? '160000' : '120000',
        },
      ]);
    } else {
      setRows([]);
    }
  }, [activeVenue, selectedCourtId, dayType]);

  const timeOptions = React.useMemo(() => {
    if (!activeVenue) return [];
    return generateHalfHourOptions(activeVenue.openTime, activeVenue.closeTime);
  }, [activeVenue]);

  const parsedRuleInputs = React.useMemo<PricingRuleInputItem[]>(() => {
    return rows.map((row) => ({
      startTime: row.startTime,
      endTime: row.endTime,
      pricePerHourVnd: Number.parseInt(row.pricePerHourVnd, 10) || 0,
    }));
  }, [rows]);

  const coverage = React.useMemo(() => {
    if (!activeVenue) return null;
    return evaluatePricingCoverage(
      activeVenue.openTime,
      activeVenue.closeTime,
      parsedRuleInputs,
    );
  }, [activeVenue, parsedRuleInputs]);

  const isVenueDefault = selectedCourtId === '';
  const canSave = Boolean(
    activeVenue &&
      coverage &&
      (isVenueDefault ? coverage.isValidForDefault : coverage.isValidForOverride),
  );

  const savePricingMutation = useMutation({
    mutationFn: () => {
      if (!activeVenue) {
        throw new Error('No venue selected');
      }
      return apiFetch<OwnerPricingRuleRecord[]>(
        `/api/owner/venues/${encodeURIComponent(activeVenue.id)}/pricing-rules`,
        {
          method: 'PUT',
          body: {
            courtId: selectedCourtId ? selectedCourtId : null,
            dayType,
            rules: parsedRuleInputs,
          },
        },
      );
    },
    onSuccess: () => {
      pushToast({
        type: 'success',
        title: 'Đã lưu bảng giá thành công',
        description: `${activeVenue?.name} — ${dayType === 'WEEKDAY' ? 'Ngày thường (T2–T6)' : 'Cuối tuần (T7–CN)'}`,
      });
      void queryClient.invalidateQueries({ queryKey: ['owner-venues'] });
    },
    onError: (error) => {
      pushToast({
        type: 'error',
        title: 'Không thể lưu bảng giá',
        description:
          error instanceof ApiError
            ? error.message
            : 'Vui lòng kiểm tra lại các khung giờ không chồng lấn và phủ kín 100%.',
      });
    },
  });

  function handleAddGapRow() {
    if (!activeVenue) return;
    const suggestion = suggestNextGapRule(
      activeVenue.openTime,
      activeVenue.closeTime,
      parsedRuleInputs,
      dayType === 'WEEKEND' ? 180_000 : 140_000,
    );
    if (suggestion) {
      setRows((prev) => [
        ...prev,
        {
          id: makeRowId(),
          startTime: suggestion.startTime,
          endTime: suggestion.endTime,
          pricePerHourVnd: String(suggestion.pricePerHourVnd),
        },
      ]);
    } else {
      const startOpt = timeOptions[0] ?? activeVenue.openTime;
      const endOpt = timeOptions[timeOptions.length - 1] ?? activeVenue.closeTime;
      setRows((prev) => [
        ...prev,
        {
          id: makeRowId(),
          startTime: startOpt,
          endTime: endOpt,
          pricePerHourVnd: '150000',
        },
      ]);
    }
  }

  function handleFillAllGaps() {
    if (!activeVenue || !coverage || coverage.gaps.length === 0) return;
    const defaultPrice = dayType === 'WEEKEND' ? '180000' : '140000';
    const gapRows: EditableRuleRow[] = coverage.gaps.map((gap) => ({
      id: makeRowId(),
      startTime: gap.startTime,
      endTime: gap.endTime,
      pricePerHourVnd: defaultPrice,
    }));
    setRows((prev) =>
      [...prev, ...gapRows].sort((a, b) =>
        a.startTime.localeCompare(b.startTime),
      ),
    );
  }

  function handleUpdateRow(
    id: string,
    field: 'startTime' | 'endTime' | 'pricePerHourVnd',
    value: string,
  ) {
    setRows((prev) =>
      prev.map((row) => (row.id === id ? { ...row, [field]: value } : row)),
    );
  }

  function handleRemoveRow(id: string) {
    setRows((prev) => prev.filter((row) => row.id !== id));
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Header */}
      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 shadow-soft">
        <div>
          <h1 className="font-heading text-2xl font-bold text-foreground sm:text-3xl">
            Bảng giá theo khung giờ (Bulk Editor)
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Thiết lập giá giờ thấp điểm / giờ vàng cho Ngày thường (T2–T6) và Cuối tuần (T7–CN). Bảng giá mặc định cụm sân phải phủ kín 100% khung giờ mở cửa.
          </p>
        </div>

        {venuesQuery.isLoading ? (
          <Skeleton className="h-12 w-full rounded-xl" />
        ) : venues.length === 0 ? (
          <div className="rounded-xl border border-held/40 bg-held/15 p-3.5 text-sm text-[#92400E] dark:text-held">
            Bạn chưa có cụm sân nào. Hãy tạo cụm sân trước ở mục Cụm sân & Sân con.
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="flex flex-col gap-1">
              <label
                htmlFor="pricing-venue-select"
                className="text-xs font-semibold text-muted-foreground"
              >
                Chọn cụm sân
              </label>
              <select
                id="pricing-venue-select"
                value={selectedVenueId}
                onChange={(e) => {
                  setSelectedVenueId(e.target.value);
                  setSelectedCourtId('');
                }}
                className="min-h-[44px] rounded-xl border border-border bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {venues.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} ({v.openTime}–{v.closeTime})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor="pricing-court-select"
                className="text-xs font-semibold text-muted-foreground"
              >
                Áp dụng cho
              </label>
              <select
                id="pricing-court-select"
                value={selectedCourtId}
                onChange={(e) => setSelectedCourtId(e.target.value)}
                className="min-h-[44px] rounded-xl border border-border bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <option value="">
                  Mặc định toàn cụm sân (Bắt buộc phủ 100%)
                </option>
                {(activeVenue?.courts ?? []).map((court) => (
                  <option key={court.id} value={court.id}>
                    Giá riêng: {court.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-muted-foreground">
                Loại ngày
              </span>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { key: 'WEEKDAY', label: 'T2 – T6' },
                    { key: 'WEEKEND', label: 'Cuối tuần' },
                  ] as const
                ).map((item) => {
                  const active = dayType === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setDayType(item.key)}
                      className={cn(
                        'min-h-[44px] rounded-xl border px-3 text-sm font-semibold transition-colors',
                        active
                          ? 'border-primary bg-primary-hover text-primary-foreground shadow-soft dark:bg-primary'
                          : 'border-border bg-card text-muted-foreground hover:bg-muted',
                      )}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {activeVenue && coverage ? (
        <>
          {/* Visual 100% Coverage Progress Bar */}
          <Card
            className={cn(
              'border-2',
              isVenueDefault && !coverage.isValidForDefault
                ? 'border-held/60'
                : coverage.coveragePercent === 100 &&
                    coverage.overlapIndices.length === 0
                  ? 'border-accent/50'
                  : 'border-border',
            )}
          >
            <CardHeader className="pb-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2 text-lg sm:text-xl">
                    <Clock size={20} weight="bold" />
                    <span>
                      Độ phủ khung giờ [{activeVenue.openTime},{' '}
                      {activeVenue.closeTime})
                    </span>
                  </CardTitle>
                  <CardDescription>
                    {isVenueDefault
                      ? 'Bảng giá mặc định cụm sân phải phủ kín 100% và không chồng lấn để lưu.'
                      : 'Giá riêng theo sân có thể chỉ ghi đè một vài khung giờ vàng; các khung khác dùng giá mặc định.'}
                  </CardDescription>
                </div>

                <div className="flex items-center gap-2">
                  <Badge
                    variant={
                      coverage.coveragePercent === 100 &&
                      coverage.overlapIndices.length === 0
                        ? 'available'
                        : 'held'
                    }
                    className="px-3 py-1 text-sm"
                  >
                    {coverage.coveragePercent === 100 ? (
                      <CheckCircle size={15} weight="fill" />
                    ) : (
                      <Warning size={15} weight="fill" />
                    )}
                    <span>Phủ {coverage.coveragePercent}%</span>
                  </Badge>
                </div>
              </div>
            </CardHeader>

            <CardContent className="flex flex-col gap-3">
              {/* Segmented Timeline Progress Bar */}
              <div
                role="progressbar"
                aria-valuenow={coverage.coveragePercent}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={`Độ phủ bảng giá ${coverage.coveragePercent}%`}
                className="flex h-8 w-full overflow-hidden rounded-xl border border-border bg-muted"
              >
                {coverage.segments.map((seg, idx) => {
                  const widthPct =
                    coverage.totalOperatingMinutes > 0
                      ? ((seg.endMin - seg.startMin) /
                          coverage.totalOperatingMinutes) *
                        100
                      : 0;
                  return (
                    <div
                      key={`${seg.startTime}-${seg.endTime}-${idx}`}
                      title={
                        seg.kind === 'covered'
                          ? `${seg.startTime}–${seg.endTime}: ${formatVnd(seg.pricePerHourVnd ?? 0)}/giờ`
                          : `Thiếu giá: ${seg.startTime}–${seg.endTime}`
                      }
                      style={{ width: `${widthPct}%` }}
                      className={cn(
                        'flex items-center justify-center overflow-hidden border-r border-card/40 px-1 text-[11px] font-bold last:border-r-0',
                        seg.kind === 'covered'
                          ? 'bg-accent-hover text-accent-foreground dark:bg-accent'
                          : 'bg-held/25 text-[#92400E] dark:text-[#FBBF24]',
                      )}
                    >
                      <span className="truncate">
                        {widthPct >= 14
                          ? `${seg.startTime}–${seg.endTime}`
                          : ''}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-between text-xs font-mono text-muted-foreground">
                <span>Mở cửa {activeVenue.openTime}</span>
                <span>
                  {coverage.coveredMinutes / 60}h /{' '}
                  {coverage.totalOperatingMinutes / 60}h
                </span>
                <span>Đóng cửa {activeVenue.closeTime}</span>
              </div>

              {/* Validation & Gap Alerts */}
              {coverage.gaps.length > 0 ? (
                <div className="flex flex-col gap-2 rounded-xl border border-held/40 bg-held/10 p-3 text-xs text-[#92400E] dark:text-[#FBBF24] sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Warning size={16} weight="fill" className="shrink-0" />
                    <span className="font-semibold">Khung giờ chưa có giá:</span>
                    {coverage.gaps.map((gap) => (
                      <span
                        key={`${gap.startTime}-${gap.endTime}`}
                        className="rounded-md bg-held/20 px-2 py-0.5 font-mono font-bold"
                      >
                        {gap.startTime}–{gap.endTime}
                      </span>
                    ))}
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleFillAllGaps}
                    className="shrink-0 border-held/50"
                  >
                    <MagicWand size={15} weight="bold" />
                    <span>Tự điền khoảng trống</span>
                  </Button>
                </div>
              ) : null}

              {coverage.overlapIndices.length > 0 ? (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-xs font-semibold text-[#B91C1C] dark:text-[#FCA5A5]"
                >
                  <WarningCircle size={16} weight="fill" className="shrink-0" />
                  <span>
                    Có khung giờ bị chồng lấn nhau (dòng{' '}
                    {coverage.overlapIndices.map((i) => i + 1).join(', ')}). Vui lòng điều chỉnh lại.
                  </span>
                </div>
              ) : null}

              {coverage.invalidRangeIndices.length > 0 ||
              coverage.outOfBoundsIndices.length > 0 ||
              coverage.invalidPriceIndices.length > 0 ? (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-xs font-semibold text-[#B91C1C] dark:text-[#FCA5A5]"
                >
                  <WarningCircle size={16} weight="fill" className="shrink-0" />
                  <span>
                    Kiểm tra lại giờ bắt đầu phải trước giờ kết thúc, nằm trong{' '}
                    {activeVenue.openTime}–{activeVenue.closeTime}, và đơn giá phải lớn hơn 0đ.
                  </span>
                </div>
              ) : null}
            </CardContent>
          </Card>

          {/* Editable Rules List */}
          <Card>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle>Chi tiết các khung giờ giá</CardTitle>
                <CardDescription>
                  Mỗi bước thời gian là 30 phút. Hệ thống tính giá tự động theo từng block 30 phút (giá/giờ ÷ 2).
                </CardDescription>
              </div>
              <Button variant="outline" size="sm" onClick={handleAddGapRow}>
                <Plus size={16} weight="bold" />
                <span>Thêm khung giờ</span>
              </Button>
            </CardHeader>

            <CardContent className="flex flex-col gap-3">
              {rows.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                  Chưa có khung giá riêng cho sân này (đang kế thừa 100% giá mặc định của cụm sân). Nhấn &ldquo;Thêm khung giờ&rdquo; để ghi đè.
                </div>
              ) : (
                rows.map((row, idx) => {
                  const hasRowError =
                    coverage.overlapIndices.includes(idx) ||
                    coverage.invalidRangeIndices.includes(idx) ||
                    coverage.outOfBoundsIndices.includes(idx) ||
                    coverage.invalidPriceIndices.includes(idx);

                  return (
                    <div
                      key={row.id}
                      className={cn(
                        'grid gap-3 rounded-xl border p-3.5 sm:grid-cols-[1fr_1fr_1.4fr_auto] sm:items-end',
                        hasRowError
                          ? 'border-destructive/60 bg-destructive/5'
                          : 'border-border bg-muted/30',
                      )}
                    >
                      <div className="flex flex-col gap-1">
                        <label
                          htmlFor={`rule-start-${row.id}`}
                          className="text-xs font-semibold text-muted-foreground"
                        >
                          Từ giờ
                        </label>
                        <select
                          id={`rule-start-${row.id}`}
                          value={row.startTime}
                          onChange={(e) =>
                            handleUpdateRow(row.id, 'startTime', e.target.value)
                          }
                          className="min-h-[44px] rounded-xl border border-border bg-card px-3 text-sm font-mono text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                        >
                          {timeOptions.slice(0, -1).map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flex flex-col gap-1">
                        <label
                          htmlFor={`rule-end-${row.id}`}
                          className="text-xs font-semibold text-muted-foreground"
                        >
                          Đến giờ
                        </label>
                        <select
                          id={`rule-end-${row.id}`}
                          value={row.endTime}
                          onChange={(e) =>
                            handleUpdateRow(row.id, 'endTime', e.target.value)
                          }
                          className="min-h-[44px] rounded-xl border border-border bg-card px-3 text-sm font-mono text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                        >
                          {timeOptions.slice(1).map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flex flex-col gap-1">
                        <label
                          htmlFor={`rule-price-${row.id}`}
                          className="text-xs font-semibold text-muted-foreground"
                        >
                          Giá mỗi giờ (VND)
                        </label>
                        <input
                          id={`rule-price-${row.id}`}
                          type="number"
                          min={1000}
                          step={5000}
                          value={row.pricePerHourVnd}
                          onChange={(e) =>
                            handleUpdateRow(
                              row.id,
                              'pricePerHourVnd',
                              e.target.value,
                            )
                          }
                          className="min-h-[44px] rounded-xl border border-border bg-card px-3 text-sm font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                        />
                      </div>

                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label={`Xóa khung giờ dòng ${idx + 1}`}
                        onClick={() => handleRemoveRow(row.id)}
                        className="border-destructive/40 text-[#B91C1C] hover:bg-destructive/10 dark:text-[#FCA5A5]"
                      >
                        <Trash size={18} weight="bold" />
                      </Button>
                    </div>
                  );
                })
              )}

              <div className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs text-muted-foreground">
                  {canSave
                    ? 'Hợp lệ — sẵn sàng lưu bảng giá lên hệ thống.'
                    : isVenueDefault
                      ? 'Cần phủ đủ 100% giờ hoạt động và không chồng lấn để kích hoạt nút lưu.'
                      : 'Cần ít nhất 1 khung giờ hợp lệ và không chồng lấn để lưu.'}
                </p>
                <Button
                  type="button"
                  variant="accent"
                  disabled={!canSave}
                  isLoading={savePricingMutation.isPending}
                  onClick={() => savePricingMutation.mutate()}
                >
                  <FloppyDisk size={18} weight="bold" />
                  <span>
                    Lưu bảng giá {dayType === 'WEEKDAY' ? 'T2–T6' : 'Cuối tuần'}
                  </span>
                </Button>
              </div>
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  );
}

export default function OwnerPricingPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex flex-col gap-4">
          <Skeleton className="h-32 w-full rounded-2xl" />
          <Skeleton className="h-64 w-full rounded-2xl" />
        </div>
      }
    >
      <OwnerPricingContent />
    </React.Suspense>
  );
}
