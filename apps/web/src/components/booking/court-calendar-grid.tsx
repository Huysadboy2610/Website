'use client';

import * as React from 'react';
import {
  CalendarCheck,
  CheckCircle,
  Clock,
  ClockCountdown,
  House,
  ListBullets,
  LockSimple,
  Prohibit,
  SquaresFour,
  SunHorizon,
  Tag,
  Umbrella,
} from '@phosphor-icons/react';
import { formatVnd } from '@pickleslot/shared';
import type {
  SelectedRange,
  SlotCell,
  SlotStatus,
} from '@/components/booking/slot-selection';
import {
  formatShortPriceK,
  getSurfaceLabel,
  type AvailabilityCourtGrid,
} from '@/lib/booking-types';
import { cn } from '@/lib/cn';

export type CalendarViewMode = 'by-court' | 'overview';

export interface CourtCalendarGridProps {
  courts: AvailabilityCourtGrid[];
  selection: SelectedRange | null;
  highlightedKeys: Set<string>;
  onTapSlot: (courtId: string, slotIndex: number, courtSlots: SlotCell[]) => void;
}

const BLOCKED_STRIPE_CLASS =
  'bg-[repeating-linear-gradient(-45deg,transparent,transparent_6px,rgba(100,116,139,0.15)_6px,rgba(100,116,139,0.15)_12px)]';

function SurfaceIcon({ surfaceType }: { surfaceType: string }) {
  switch (surfaceType) {
    case 'INDOOR':
      return <House size={15} weight="bold" aria-hidden="true" />;
    case 'COVERED':
      return <Umbrella size={15} weight="bold" aria-hidden="true" />;
    case 'OUTDOOR':
    default:
      return <SunHorizon size={15} weight="bold" aria-hidden="true" />;
  }
}

function getStatusMeta(status: SlotStatus, isSelected: boolean): {
  label: string;
  shortLabel: string;
  cellClass: string;
  icon: React.ReactNode;
} {
  if (isSelected) {
    return {
      label: 'Đang chọn',
      shortLabel: 'Đang chọn',
      cellClass:
        'border-primary-hover bg-primary-hover text-primary-foreground shadow-soft dark:border-primary dark:bg-primary dark:text-[#0B1220]',
      icon: <CalendarCheck size={16} weight="fill" aria-hidden="true" />,
    };
  }

  switch (status) {
    case 'AVAILABLE':
      return {
        label: 'Trống',
        shortLabel: 'Trống',
        cellClass:
          'border-accent/40 bg-accent/10 text-foreground hover:border-accent hover:bg-accent/20 dark:border-accent/35 dark:bg-accent/15 dark:hover:bg-accent/25',
        icon: (
          <CheckCircle
            size={15}
            weight="fill"
            aria-hidden="true"
            className="text-accent-hover dark:text-accent"
          />
        ),
      };
    case 'HELD':
      return {
        label: 'Đang giữ chỗ',
        shortLabel: 'Giữ chỗ',
        cellClass:
          'border-held/40 bg-held/15 text-[#92400E] dark:border-held/40 dark:bg-held/15 dark:text-[#FBBF24]',
        icon: <ClockCountdown size={15} weight="fill" aria-hidden="true" />,
      };
    case 'BOOKED':
      return {
        label: 'Đã đặt',
        shortLabel: 'Đã đặt',
        cellClass:
          'border-booked/35 bg-booked/15 text-[#334155] dark:border-booked/40 dark:bg-booked/20 dark:text-[#CBD5E1]',
        icon: <LockSimple size={15} weight="fill" aria-hidden="true" />,
      };
    case 'BLOCKED':
      return {
        label: 'Bảo trì/Chặn',
        shortLabel: 'Bảo trì',
        cellClass: cn(
          'border-border bg-muted/80 text-muted-foreground',
          BLOCKED_STRIPE_CLASS,
        ),
        icon: <Prohibit size={15} weight="bold" aria-hidden="true" />,
      };
    case 'PAST':
    default:
      return {
        label: 'Đã qua giờ',
        shortLabel: 'Đã qua',
        cellClass: 'border-border/70 bg-muted/50 text-muted-foreground opacity-70',
        icon: <Clock size={14} weight="regular" aria-hidden="true" />,
      };
  }
}

export function CourtCalendarGrid({
  courts,
  selection,
  highlightedKeys,
  onTapSlot,
}: CourtCalendarGridProps) {
  const [viewMode, setViewMode] = React.useState<CalendarViewMode>('by-court');
  const [userToggledMode, setUserToggledMode] = React.useState(false);
  const [activeCourtId, setActiveCourtId] = React.useState<string>(
    courts[0]?.id ?? '',
  );

  // Default to overview grid on desktop (>= 768px) unless user explicitly toggled
  React.useEffect(() => {
    if (userToggledMode || typeof window === 'undefined') {
      return;
    }
    if (window.matchMedia('(min-width: 768px)').matches) {
      setViewMode('overview');
    }
  }, [userToggledMode]);

  // Keep activeCourtId synced when courts list changes
  React.useEffect(() => {
    if (courts.length === 0) {
      return;
    }
    const stillExists = courts.some((court) => court.id === activeCourtId);
    if (!stillExists) {
      setActiveCourtId(courts[0].id);
    }
  }, [courts, activeCourtId]);

  const activeCourt = React.useMemo(
    () => courts.find((court) => court.id === activeCourtId) ?? courts[0] ?? null,
    [courts, activeCourtId],
  );

  const timeRows = courts[0]?.slots ?? [];

  function handleSelectMode(nextMode: CalendarViewMode): void {
    setUserToggledMode(true);
    setViewMode(nextMode);
  }

  function isCellSelected(courtId: string, index: number): boolean {
    if (!selection || selection.courtId !== courtId) {
      return false;
    }
    return index >= selection.startIndex && index <= selection.endIndex;
  }

  if (courts.length === 0) {
    return (
      <div className="rounded-2xl border border-border bg-card p-8 text-center">
        <p className="font-heading text-lg font-bold text-foreground">
          Cụm sân chưa có sân đang mở đặt
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          Vui lòng quay lại sau hoặc khám phá cụm sân khác gần bạn.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Legend + View Mode Toggle */}
      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-3.5 shadow-soft sm:flex-row sm:items-center sm:justify-between sm:p-4">
        <div
          aria-label="Chú giải trạng thái khung giờ"
          className="flex flex-wrap items-center gap-2"
        >
          <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent/10 px-2.5 py-1 text-xs font-semibold text-accent-hover dark:text-accent">
            <CheckCircle size={14} weight="fill" aria-hidden="true" />
            <span>Trống</span>
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-primary-hover/40 bg-primary-hover px-2.5 py-1 text-xs font-semibold text-primary-foreground dark:bg-primary dark:text-[#0B1220]">
            <CalendarCheck size={14} weight="fill" aria-hidden="true" />
            <span>Đang chọn</span>
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-held/40 bg-held/15 px-2.5 py-1 text-xs font-semibold text-[#92400E] dark:text-[#FBBF24]">
            <ClockCountdown size={14} weight="fill" aria-hidden="true" />
            <span>Đang giữ chỗ</span>
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-booked/40 bg-booked/15 px-2.5 py-1 text-xs font-semibold text-[#334155] dark:text-[#CBD5E1]">
            <LockSimple size={14} weight="fill" aria-hidden="true" />
            <span>Đã đặt</span>
          </span>
          <span
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full border border-border bg-muted px-2.5 py-1 text-xs font-semibold text-muted-foreground',
              BLOCKED_STRIPE_CLASS,
            )}
          >
            <Prohibit size={14} weight="bold" aria-hidden="true" />
            <span>Bảo trì/Chặn</span>
          </span>
        </div>

        <div
          role="group"
          aria-label="Chế độ xem lịch sân"
          className="inline-flex shrink-0 self-start rounded-xl border border-border bg-muted p-1 sm:self-auto"
        >
          <button
            type="button"
            aria-pressed={viewMode === 'by-court'}
            onClick={() => handleSelectMode('by-court')}
            className={cn(
              'inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors',
              viewMode === 'by-court'
                ? 'bg-card text-primary-hover shadow-sm dark:text-primary'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <ListBullets size={16} weight="bold" aria-hidden="true" />
            <span>Theo từng sân</span>
          </button>
          <button
            type="button"
            aria-pressed={viewMode === 'overview'}
            onClick={() => handleSelectMode('overview')}
            className={cn(
              'inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors',
              viewMode === 'overview'
                ? 'bg-card text-primary-hover shadow-sm dark:text-primary'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <SquaresFour size={16} weight="bold" aria-hidden="true" />
            <span>Lưới tổng quan</span>
          </button>
        </div>
      </div>

      {/* Mode 1: By-Court Mobile-First View */}
      {viewMode === 'by-court' && activeCourt ? (
        <div className="flex flex-col gap-4">
          <div
            role="tablist"
            aria-label="Danh sách sân"
            className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1"
          >
            {courts.map((court) => {
              const isTabActive = court.id === activeCourt.id;
              const availableCount = court.slots.filter(
                (slot) => slot.status === 'AVAILABLE',
              ).length;
              const hasSelectionOnCourt = selection?.courtId === court.id;

              return (
                <button
                  key={court.id}
                  type="button"
                  role="tab"
                  aria-selected={isTabActive}
                  onClick={() => setActiveCourtId(court.id)}
                  className={cn(
                    'flex min-h-[48px] shrink-0 items-center gap-2 rounded-2xl border px-4 py-2 text-left text-sm font-semibold transition-all',
                    isTabActive
                      ? 'border-primary-hover bg-primary-hover text-primary-foreground shadow-soft dark:border-primary dark:bg-primary dark:text-[#0B1220]'
                      : 'border-border bg-card text-foreground hover:border-primary/50 hover:bg-muted',
                  )}
                >
                  <SurfaceIcon surfaceType={court.surfaceType} />
                  <span>
                    {court.name} — {getSurfaceLabel(court.surfaceType)}
                  </span>
                  <span
                    className={cn(
                      'rounded-full px-2 py-0.5 text-[11px] font-bold',
                      isTabActive
                        ? 'bg-white/20 text-primary-foreground dark:bg-[#0B1220]/15 dark:text-[#0B1220]'
                        : hasSelectionOnCourt
                          ? 'bg-primary/15 text-primary-hover dark:text-primary'
                          : 'bg-muted text-muted-foreground',
                    )}
                  >
                    {availableCount} trống
                  </span>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
            {activeCourt.slots.map((slot, idx) => {
              const selected = isCellSelected(activeCourt.id, idx);
              const meta = getStatusMeta(slot.status, selected);
              const isHighlighted = highlightedKeys.has(`${activeCourt.id}:${idx}`);
              const hasDiscount =
                slot.status === 'AVAILABLE' &&
                slot.discountedPriceVnd < slot.originalPriceVnd;
              const isInteractive = slot.status === 'AVAILABLE';

              return (
                <button
                  key={`${activeCourt.id}-${slot.startTime}`}
                  type="button"
                  disabled={!isInteractive}
                  aria-pressed={selected}
                  aria-label={`${activeCourt.name}, ${slot.localStartTime} đến ${slot.localEndTime}, ${meta.label}, giá ${formatVnd(slot.discountedPriceVnd)}`}
                  onClick={() => onTapSlot(activeCourt.id, idx, activeCourt.slots)}
                  className={cn(
                    'flex min-h-[82px] flex-col justify-between rounded-2xl border p-3 text-left transition-all duration-150',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background',
                    isInteractive ? 'cursor-pointer active:scale-[0.98]' : 'cursor-not-allowed',
                    meta.cellClass,
                    isHighlighted &&
                      'motion-safe:animate-pulse ring-2 ring-held ring-offset-2 ring-offset-background',
                  )}
                >
                  <div className="flex items-start justify-between gap-1.5">
                    <div>
                      <span className="font-heading text-lg font-bold leading-none tracking-tight">
                        {slot.localStartTime}
                      </span>
                      <span
                        className={cn(
                          'ml-1 text-[11px] font-medium',
                          selected
                            ? 'text-primary-foreground/85 dark:text-[#0B1220]/75'
                            : 'text-muted-foreground',
                        )}
                      >
                        – {slot.localEndTime}
                      </span>
                    </div>
                    <span className="shrink-0">{meta.icon}</span>
                  </div>

                  <div className="mt-2 flex items-end justify-between gap-1">
                    {slot.status === 'AVAILABLE' ? (
                      <div className="flex flex-col">
                        {hasDiscount ? (
                          <div className="flex items-center gap-1">
                            <span
                              className={cn(
                                'text-[11px] line-through',
                                selected
                                  ? 'text-primary-foreground/75 dark:text-[#0B1220]/70'
                                  : 'text-muted-foreground',
                              )}
                            >
                              {formatShortPriceK(slot.originalPriceVnd)}
                            </span>
                            <span
                              className={cn(
                                'inline-flex items-center gap-0.5 text-xs font-bold',
                                selected
                                  ? 'text-primary-foreground dark:text-[#0B1220]'
                                  : 'text-accent-hover dark:text-accent',
                              )}
                            >
                              <Tag size={11} weight="fill" aria-hidden="true" />
                              {formatShortPriceK(slot.discountedPriceVnd)}
                            </span>
                          </div>
                        ) : (
                          <span
                            className={cn(
                              'text-xs font-bold',
                              selected
                                ? 'text-primary-foreground dark:text-[#0B1220]'
                                : 'text-foreground',
                            )}
                          >
                            {formatShortPriceK(slot.originalPriceVnd)}
                          </span>
                        )}
                        <span
                          className={cn(
                            'text-[10px] font-medium',
                            selected
                              ? 'text-primary-foreground/80 dark:text-[#0B1220]/75'
                              : 'text-muted-foreground',
                          )}
                        >
                          {selected ? 'Đang chọn' : '/ 30 phút'}
                        </span>
                      </div>
                    ) : (
                      <span className="text-xs font-semibold">{meta.shortLabel}</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        /* Mode 2: Multi-Court Overview Grid */
        <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft">
          <div className="overflow-x-auto">
            <table className="w-full border-separate border-spacing-0 text-left">
              <thead>
                <tr>
                  <th
                    scope="col"
                    className="sticky left-0 z-20 min-w-[92px] border-b border-r border-border bg-card px-3 py-3 text-xs font-bold uppercase tracking-wider text-muted-foreground"
                  >
                    Khung giờ
                  </th>
                  {courts.map((court) => (
                    <th
                      key={court.id}
                      scope="col"
                      className="min-w-[136px] border-b border-r border-border bg-muted/50 px-3 py-3 last:border-r-0"
                    >
                      <div className="flex flex-col gap-0.5">
                        <span className="font-heading text-base font-bold text-foreground">
                          {court.name}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                          <SurfaceIcon surfaceType={court.surfaceType} />
                          <span>{getSurfaceLabel(court.surfaceType)}</span>
                        </span>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {timeRows.map((timeSlot, rowIdx) => (
                  <tr key={timeSlot.startTime} className="group">
                    <th
                      scope="row"
                      className="sticky left-0 z-10 border-b border-r border-border bg-card px-3 py-2 align-middle text-xs font-semibold text-foreground"
                    >
                      <div className="font-heading text-sm font-bold leading-tight">
                        {timeSlot.localStartTime}
                      </div>
                      <div className="text-[11px] font-normal text-muted-foreground">
                        {timeSlot.localEndTime}
                      </div>
                    </th>

                    {courts.map((court) => {
                      const cell = court.slots[rowIdx];
                      if (!cell) {
                        return (
                          <td
                            key={`${court.id}-${rowIdx}`}
                            className="border-b border-r border-border p-1.5 last:border-r-0"
                          />
                        );
                      }

                      const selected = isCellSelected(court.id, rowIdx);
                      const meta = getStatusMeta(cell.status, selected);
                      const isHighlighted = highlightedKeys.has(
                        `${court.id}:${rowIdx}`,
                      );
                      const hasDiscount =
                        cell.status === 'AVAILABLE' &&
                        cell.discountedPriceVnd < cell.originalPriceVnd;
                      const isInteractive = cell.status === 'AVAILABLE';

                      return (
                        <td
                          key={`${court.id}-${cell.startTime}`}
                          className="border-b border-r border-border p-1.5 align-middle last:border-r-0"
                        >
                          <button
                            type="button"
                            disabled={!isInteractive}
                            aria-pressed={selected}
                            aria-label={`${court.name}, ${cell.localStartTime} đến ${cell.localEndTime}, ${meta.label}, giá ${formatVnd(cell.discountedPriceVnd)}`}
                            onClick={() => onTapSlot(court.id, rowIdx, court.slots)}
                            className={cn(
                              'flex min-h-[52px] w-full flex-col items-center justify-center gap-0.5 rounded-xl border px-2 py-1.5 text-center transition-all duration-150',
                              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 focus-visible:ring-offset-background',
                              isInteractive
                                ? 'cursor-pointer active:scale-[0.98]'
                                : 'cursor-not-allowed',
                              meta.cellClass,
                              isHighlighted &&
                                'motion-safe:animate-pulse ring-2 ring-held ring-offset-1 ring-offset-background',
                            )}
                          >
                            <span className="inline-flex items-center gap-1 text-xs font-bold leading-tight">
                              {meta.icon}
                              {cell.status === 'AVAILABLE' ? (
                                hasDiscount ? (
                                  <span className="inline-flex items-center gap-1">
                                    <span
                                      className={cn(
                                        'text-[10px] font-normal line-through',
                                        selected
                                          ? 'text-primary-foreground/75 dark:text-[#0B1220]/70'
                                          : 'text-muted-foreground',
                                      )}
                                    >
                                      {formatShortPriceK(cell.originalPriceVnd)}
                                    </span>
                                    <span
                                      className={cn(
                                        selected
                                          ? 'text-primary-foreground dark:text-[#0B1220]'
                                          : 'text-accent-hover dark:text-accent',
                                      )}
                                    >
                                      {formatShortPriceK(cell.discountedPriceVnd)}
                                    </span>
                                  </span>
                                ) : (
                                  <span>{formatShortPriceK(cell.originalPriceVnd)}</span>
                                )
                              ) : (
                                <span>{meta.shortLabel}</span>
                              )}
                            </span>
                            {selected ? (
                              <span className="text-[10px] font-semibold opacity-90">
                                Đang chọn
                              </span>
                            ) : hasDiscount ? (
                              <span className="max-w-[110px] truncate text-[10px] font-medium text-accent-hover dark:text-accent">
                                Ưu đãi
                              </span>
                            ) : null}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
