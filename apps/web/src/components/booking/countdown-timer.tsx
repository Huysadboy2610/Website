'use client';

import * as React from 'react';
import { ClockCountdown, WarningCircle } from '@phosphor-icons/react';
import { cn } from '@/lib/cn';

export type CountdownTone = 'normal' | 'warning' | 'expired';

export function computeRemainingSeconds(
  expiresAtIso: string,
  nowMs: number,
): number {
  const expiresAtMs = Date.parse(expiresAtIso);
  if (!Number.isFinite(expiresAtMs) || !Number.isFinite(nowMs)) {
    return 0;
  }
  return Math.max(0, Math.floor((expiresAtMs - nowMs) / 1000));
}

export function formatCountdown(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return '00:00';
  }
  const totalSeconds = Math.floor(seconds);
  const minutes = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function getCountdownTone(remainingSeconds: number): CountdownTone {
  if (!Number.isFinite(remainingSeconds) || remainingSeconds <= 0) {
    return 'expired';
  }
  if (remainingSeconds < 120) {
    return 'warning';
  }
  return 'normal';
}

const TONE_CLASSES: Record<CountdownTone, string> = {
  normal:
    'border-primary/35 bg-primary/10 text-primary-hover dark:border-primary/40 dark:bg-primary/15 dark:text-primary',
  warning:
    'border-held/45 bg-held/15 text-[#92400E] dark:border-held/50 dark:bg-held/20 dark:text-[#FBBF24]',
  expired:
    'border-destructive/45 bg-destructive/15 text-[#B91C1C] dark:border-destructive/50 dark:bg-destructive/20 dark:text-[#FCA5A5]',
};

export interface CountdownTimerProps {
  expiresAt: string;
  onExpired?: () => void;
  compact?: boolean;
  label?: string;
  className?: string;
}

export function CountdownTimer({
  expiresAt,
  onExpired,
  compact = false,
  label = 'Giữ chỗ còn',
  className,
}: CountdownTimerProps) {
  const [remainingSeconds, setRemainingSeconds] = React.useState<number>(() =>
    computeRemainingSeconds(expiresAt, Date.now()),
  );

  const onExpiredRef = React.useRef(onExpired);
  React.useEffect(() => {
    onExpiredRef.current = onExpired;
  }, [onExpired]);

  const firedForExpiresAtRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    firedForExpiresAtRef.current = null;

    const syncRemaining = (): number => {
      const next = computeRemainingSeconds(expiresAt, Date.now());
      setRemainingSeconds(next);
      if (next <= 0 && firedForExpiresAtRef.current !== expiresAt) {
        firedForExpiresAtRef.current = expiresAt;
        onExpiredRef.current?.();
      }
      return next;
    };

    syncRemaining();

    const intervalId = setInterval(() => {
      syncRemaining();
    }, 1000);

    const handleVisibilityChange = () => {
      syncRemaining();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [expiresAt]);

  const tone = getCountdownTone(remainingSeconds);
  const formatted = formatCountdown(remainingSeconds);

  return (
    <div
      role="timer"
      aria-live={tone === 'warning' || tone === 'expired' ? 'polite' : 'off'}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border font-semibold',
        compact ? 'px-2.5 py-1 text-xs' : 'px-3.5 py-1.5 text-sm',
        TONE_CLASSES[tone],
        className,
      )}
    >
      {tone === 'expired' ? (
        <WarningCircle
          size={compact ? 14 : 18}
          weight="fill"
          aria-hidden="true"
          className="shrink-0"
        />
      ) : (
        <ClockCountdown
          size={compact ? 14 : 18}
          weight="bold"
          aria-hidden="true"
          className={cn(
            'shrink-0',
            tone === 'warning' ? 'motion-safe:animate-pulse' : undefined,
          )}
        />
      )}

      {tone === 'expired' ? (
        <span>Đã hết hạn giữ chỗ</span>
      ) : (
        <>
          {!compact && label ? <span>{label}</span> : null}
          <span suppressHydrationWarning className="font-mono tabular-nums font-bold">
            {formatted}
          </span>
        </>
      )}
    </div>
  );
}
