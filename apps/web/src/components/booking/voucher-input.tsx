'use client';

import * as React from 'react';
import { CheckCircle, Ticket, X } from '@phosphor-icons/react';
import { formatVnd } from '@pickleslot/shared';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';

export interface VoucherInputProps {
  appliedCode: string | null;
  appliedName: string | null;
  appliedDiscountVnd: number;
  errorMessage: string | null;
  isApplying: boolean;
  disabled?: boolean;
  onApply: (code: string) => void;
  onRemove: () => void;
}

export function VoucherInput({
  appliedCode,
  appliedName,
  appliedDiscountVnd,
  errorMessage,
  isApplying,
  disabled = false,
  onApply,
  onRemove,
}: VoucherInputProps) {
  const [draftCode, setDraftCode] = React.useState('');

  function handleSubmit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const cleaned = draftCode.trim().toUpperCase();
    if (!cleaned || isApplying || disabled) {
      return;
    }
    onApply(cleaned);
  }

  if (appliedCode) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-xl border border-accent/40 bg-accent/10 px-3 py-2 text-xs">
        <div className="flex min-w-0 items-center gap-2">
          <CheckCircle
            size={16}
            weight="fill"
            aria-hidden="true"
            className="shrink-0 text-accent-hover dark:text-accent"
          />
          <div className="min-w-0">
            <p className="truncate font-bold text-accent-hover dark:text-accent">
              Mã {appliedCode} (-{formatVnd(appliedDiscountVnd)})
            </p>
            {appliedName ? (
              <p className="truncate text-[11px] text-muted-foreground">
                {appliedName}
              </p>
            ) : null}
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setDraftCode('');
            onRemove();
          }}
          aria-label="Gỡ mã giảm giá"
          className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-card hover:text-foreground"
        >
          <X size={16} weight="bold" />
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1">
      <form onSubmit={handleSubmit} className="flex items-center gap-2">
        <div className="relative flex-1">
          <Ticket
            size={16}
            weight="bold"
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <input
            type="text"
            value={draftCode}
            onChange={(event) => setDraftCode(event.target.value.toUpperCase())}
            placeholder="Nhập mã ưu đãi (VD: PICKLE50K)"
            aria-label="Mã giảm giá"
            disabled={disabled || isApplying}
            className={cn(
              'min-h-[44px] w-full rounded-xl border bg-background pl-9 pr-3 text-xs font-semibold uppercase tracking-wide text-foreground placeholder:normal-case placeholder:font-normal placeholder:tracking-normal placeholder:text-muted-foreground',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
              errorMessage ? 'border-destructive' : 'border-border',
            )}
          />
        </div>
        <Button
          type="submit"
          variant="outline"
          size="sm"
          isLoading={isApplying}
          disabled={disabled || draftCode.trim().length === 0}
          className="shrink-0"
        >
          Áp dụng
        </Button>
      </form>
      {errorMessage ? (
        <p
          role="alert"
          className="text-xs font-medium text-[#B91C1C] dark:text-[#FCA5A5]"
        >
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
}
