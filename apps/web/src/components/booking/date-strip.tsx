'use client';

import * as React from 'react';
import { CalendarBlank } from '@phosphor-icons/react';
import type { DateOption } from '@/lib/booking-types';
import { cn } from '@/lib/cn';

export interface DateStripProps {
  dates: DateOption[];
  selectedDate: string;
  onSelectDate: (dateStr: string) => void;
}

export function DateStrip({
  dates,
  selectedDate,
  onSelectDate,
}: DateStripProps) {
  const listRef = React.useRef<HTMLDivElement>(null);

  function handleKeyDown(
    event: React.KeyboardEvent<HTMLButtonElement>,
    index: number,
  ): void {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') {
      return;
    }
    event.preventDefault();
    const delta = event.key === 'ArrowRight' ? 1 : -1;
    const nextIndex = Math.max(0, Math.min(dates.length - 1, index + delta));
    const nextDate = dates[nextIndex];
    if (nextDate) {
      onSelectDate(nextDate.dateStr);
      const buttons = listRef.current?.querySelectorAll<HTMLButtonElement>(
        'button[data-date-option="true"]',
      );
      buttons?.[nextIndex]?.focus();
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          <CalendarBlank
            size={16}
            weight="bold"
            className="text-primary-hover dark:text-primary"
          />
          <span>Chọn ngày chơi (14 ngày tới)</span>
        </div>
        <span className="text-xs text-muted-foreground">
          Múi giờ Việt Nam (GMT+7)
        </span>
      </div>

      <div
        ref={listRef}
        role="radiogroup"
        aria-label="Chọn ngày đặt sân"
        className="-mx-1 flex snap-x snap-mandatory gap-2 overflow-x-auto px-1 pb-2"
      >
        {dates.map((item, idx) => {
          const isSelected = item.dateStr === selectedDate;
          return (
            <button
              key={item.dateStr}
              type="button"
              role="radio"
              aria-checked={isSelected}
              data-date-option="true"
              onClick={() => onSelectDate(item.dateStr)}
              onKeyDown={(event) => handleKeyDown(event, idx)}
              className={cn(
                'flex min-h-[60px] min-w-[74px] shrink-0 snap-start flex-col items-center justify-center rounded-2xl border px-3 py-2 text-center transition-all duration-150',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background',
                isSelected
                  ? 'border-primary-hover bg-primary-hover text-primary-foreground shadow-soft dark:border-primary dark:bg-primary dark:text-[#0B1220]'
                  : item.isWeekend
                    ? 'border-primary/30 bg-card text-foreground hover:border-primary/60 hover:bg-muted'
                    : 'border-border bg-card text-foreground hover:border-primary/50 hover:bg-muted',
              )}
            >
              <span
                className={cn(
                  'text-[11px] font-semibold leading-tight',
                  isSelected
                    ? 'text-primary-foreground/90 dark:text-[#0B1220]/85'
                    : item.isWeekend
                      ? 'text-primary-hover dark:text-primary'
                      : 'text-muted-foreground',
                )}
              >
                {item.weekdayLabel}
              </span>
              <span className="mt-0.5 font-heading text-base font-bold tracking-tight">
                {item.dayMonthLabel}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
