'use client';

import * as React from 'react';
import {
  CalendarBlank,
  Clock,
  MagnifyingGlass,
  SunHorizon,
} from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';

export type BookingMode = 'hourly' | 'session' | 'daily';

export interface TimeSelectionState {
  mode: BookingMode;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  durationHours: number; // 1 | 1.5 | 2 | 2.5 | 3 | 4
}

interface TimeSelectorBarProps {
  value: TimeSelectionState;
  onChange: (next: TimeSelectionState) => void;
  onSearch?: () => void;
  availableCount?: number;
  totalCount?: number;
}

const DURATION_OPTIONS = [1, 1.5, 2, 2.5, 3, 4] as const;

const SESSION_PRESETS = [
  { id: 'morning', label: 'Buổi sáng (07:00 – 10:00)', startTime: '07:00', durationHours: 3 },
  { id: 'afternoon', label: 'Buổi chiều (14:00 – 17:00)', startTime: '14:00', durationHours: 3 },
  { id: 'evening', label: 'Buổi tối (18:00 – 21:00)', startTime: '18:00', durationHours: 3 },
] as const;

const START_TIME_OPTIONS: string[] = [];
for (let hour = 6; hour <= 20; hour += 1) {
  START_TIME_OPTIONS.push(`${String(hour).padStart(2, '0')}:00`);
  START_TIME_OPTIONS.push(`${String(hour).padStart(2, '0')}:30`);
}
START_TIME_OPTIONS.push('21:00');

export function computeEndTimeLabel(
  startTime: string,
  durationHours: number,
): string {
  const [hStr, mStr] = startTime.split(':');
  const startMinutes = Number(hStr) * 60 + Number(mStr);
  const endMinutes = Math.min(22 * 60, startMinutes + Math.round(durationHours * 60));
  const endH = Math.floor(endMinutes / 60);
  const endM = endMinutes % 60;
  return `${String(endH).padStart(2, '0')}:${String(endM).padStart(2, '0')}`;
}

export function formatDateVi(dateStr: string): string {
  const [y, m, d] = dateStr.split('-');
  if (!y || !m || !d) return dateStr;
  return `${d}/${m}/${y}`;
}

export function TimeSelectorBar({
  value,
  onChange,
  onSearch,
  availableCount,
  totalCount,
}: TimeSelectorBarProps) {
  const endTimeStr = computeEndTimeLabel(value.startTime, value.durationHours);
  const formattedDate = formatDateVi(value.date);

  function handleModeChange(mode: BookingMode): void {
    if (mode === value.mode) return;
    if (mode === 'session') {
      onChange({
        ...value,
        mode,
        startTime: '18:00',
        durationHours: 3,
      });
      return;
    }
    if (mode === 'daily') {
      onChange({
        ...value,
        mode,
        startTime: '08:00',
        durationHours: 4,
      });
      return;
    }
    onChange({
      ...value,
      mode,
      startTime: '10:00',
      durationHours: 2,
    });
  }

  return (
    <section
      aria-labelledby="time-selector-heading"
      className="rounded-3xl border border-border bg-card p-5 shadow-soft sm:p-6"
    >
      <div className="flex flex-col gap-4">
        {/* Title & Pill Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2
            id="time-selector-heading"
            className="font-heading text-2xl font-bold tracking-tight text-primary-hover dark:text-primary sm:text-3xl"
          >
            Chọn sân
          </h2>

          {typeof availableCount === 'number' && typeof totalCount === 'number' ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-muted px-3 py-1 text-xs font-bold text-primary-hover dark:text-primary">
              <span>
                {availableCount}/{totalCount} sân trống khung {value.startTime} –{' '}
                {endTimeStr}
              </span>
            </span>
          ) : null}
        </div>

        {/* 3 Pill Tabs */}
        <div
          role="tablist"
          aria-label="Chế độ chọn thời gian đặt sân"
          className="inline-flex w-fit flex-wrap items-center gap-1.5 rounded-2xl border border-border bg-muted/70 p-1.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={value.mode === 'hourly'}
            onClick={() => handleModeChange('hourly')}
            className={cn(
              'inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 text-sm font-bold transition-all',
              value.mode === 'hourly'
                ? 'bg-[#15803D] text-white shadow-soft dark:bg-primary dark:text-[#052E16]'
                : 'bg-transparent text-[#15803D] hover:bg-card dark:text-primary',
            )}
          >
            <Clock size={17} weight={value.mode === 'hourly' ? 'fill' : 'bold'} />
            <span>Theo giờ</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={value.mode === 'session'}
            onClick={() => handleModeChange('session')}
            className={cn(
              'inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 text-sm font-bold transition-all',
              value.mode === 'session'
                ? 'bg-[#15803D] text-white shadow-soft dark:bg-primary dark:text-[#052E16]'
                : 'bg-transparent text-[#15803D] hover:bg-card dark:text-primary',
            )}
          >
            <SunHorizon
              size={17}
              weight={value.mode === 'session' ? 'fill' : 'bold'}
            />
            <span>Theo buổi</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={value.mode === 'daily'}
            onClick={() => handleModeChange('daily')}
            className={cn(
              'inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 text-sm font-bold transition-all',
              value.mode === 'daily'
                ? 'bg-[#15803D] text-white shadow-soft dark:bg-primary dark:text-[#052E16]'
                : 'bg-transparent text-[#15803D] hover:bg-card dark:text-primary',
            )}
          >
            <CalendarBlank
              size={17}
              weight={value.mode === 'daily' ? 'fill' : 'bold'}
            />
            <span>Theo ngày</span>
          </button>
        </div>

        {/* Controls Grid */}
        <div className="grid gap-3 md:grid-cols-12 md:items-end">
          {/* Date Input */}
          <div className="flex flex-col gap-1.5 md:col-span-4">
            <label
              htmlFor="booking-date-input"
              className="text-xs font-bold uppercase tracking-wide text-muted-foreground"
            >
              Ngày chơi
            </label>
            <input
              id="booking-date-input"
              type="date"
              value={value.date}
              onChange={(e) =>
                onChange({ ...value, date: e.target.value || value.date })
              }
              className="min-h-[48px] w-full rounded-2xl border border-border bg-background px-3.5 text-sm font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
          </div>

          {value.mode === 'hourly' ? (
            <>
              <div className="flex flex-col gap-1.5 md:col-span-3">
                <label
                  htmlFor="booking-start-time"
                  className="text-xs font-bold uppercase tracking-wide text-muted-foreground"
                >
                  Giờ bắt đầu
                </label>
                <select
                  id="booking-start-time"
                  value={value.startTime}
                  onChange={(e) =>
                    onChange({ ...value, startTime: e.target.value })
                  }
                  className="min-h-[48px] w-full rounded-2xl border border-border bg-background px-3.5 text-sm font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  {START_TIME_OPTIONS.map((t) => (
                    <option key={t} value={t}>
                      {t}, {formattedDate}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5 md:col-span-3">
                <label
                  htmlFor="booking-duration"
                  className="text-xs font-bold uppercase tracking-wide text-muted-foreground"
                >
                  Số giờ chơi
                </label>
                <select
                  id="booking-duration"
                  value={value.durationHours}
                  onChange={(e) =>
                    onChange({
                      ...value,
                      durationHours: Number(e.target.value),
                    })
                  }
                  className="min-h-[48px] w-full rounded-2xl border border-border bg-background px-3.5 text-sm font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  {DURATION_OPTIONS.map((h) => (
                    <option key={h} value={h}>
                      {h} giờ
                    </option>
                  ))}
                </select>
              </div>
            </>
          ) : value.mode === 'session' ? (
            <div className="flex flex-col gap-1.5 md:col-span-6">
              <label
                htmlFor="booking-session-preset"
                className="text-xs font-bold uppercase tracking-wide text-muted-foreground"
              >
                Chọn buổi chơi (3 giờ)
              </label>
              <select
                id="booking-session-preset"
                value={value.startTime}
                onChange={(e) => {
                  const found = SESSION_PRESETS.find(
                    (p) => p.startTime === e.target.value,
                  );
                  if (found) {
                    onChange({
                      ...value,
                      startTime: found.startTime,
                      durationHours: found.durationHours,
                    });
                  }
                }}
                className="min-h-[48px] w-full rounded-2xl border border-border bg-background px-3.5 text-sm font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {SESSION_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.startTime}>
                    {preset.label}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="flex flex-col gap-1.5 md:col-span-6">
              <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                Gói theo ngày (tối đa 4 giờ / đơn)
              </span>
              <div className="flex min-h-[48px] items-center justify-between rounded-2xl border border-border bg-muted/60 px-4 text-sm font-semibold text-foreground">
                <span>08:00 – 12:00 (4 giờ liên tiếp)</span>
                <span className="text-xs font-bold text-primary-hover dark:text-primary">
                  Chuẩn quy định
                </span>
              </div>
            </div>
          )}

          <div className="md:col-span-2">
            <Button
              variant="primary"
              size="lg"
              onClick={onSearch}
              className="w-full"
            >
              <MagnifyingGlass size={18} weight="bold" aria-hidden="true" />
              <span>Tìm sân trống</span>
            </Button>
          </div>
        </div>

        {/* End time subtitle */}
        <p className="text-xs font-semibold text-muted-foreground">
          Giờ kết thúc:{' '}
          <span className="font-bold text-primary-hover dark:text-primary">
            {endTimeStr}, {formattedDate}
          </span>{' '}
          ({value.durationHours} giờ chơi)
        </p>
      </div>
    </section>
  );
}
