'use client';

import * as React from 'react';
import {
  ArrowRight,
  CalendarCheck,
  Tag,
  Ticket,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import { formatVnd } from '@pickleslot/shared';
import {
  isSelectionValidDuration,
  type SelectedRange,
} from '@/components/booking/slot-selection';
import { VoucherInput } from '@/components/booking/voucher-input';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { PreviewPromotionResponse } from '@/lib/booking-types';

export interface StickyBookingBarProps {
  courtName: string;
  selectedDateLabel: string;
  selection: SelectedRange;
  localStartTime: string;
  localEndTime: string;
  subtotalVnd: number;
  preview: PreviewPromotionResponse | null;
  isPreviewLoading: boolean;
  appliedVoucherCode: string | null;
  voucherError: string | null;
  isApplyingVoucher: boolean;
  isSubmitting: boolean;
  isAuthenticated: boolean;
  onApplyVoucher: (code: string) => void;
  onRemoveVoucher: () => void;
  onClearSelection: () => void;
  onConfirmHold: () => void;
}

export function StickyBookingBar({
  courtName,
  selectedDateLabel,
  selection,
  localStartTime,
  localEndTime,
  subtotalVnd,
  preview,
  isPreviewLoading,
  appliedVoucherCode,
  voucherError,
  isApplyingVoucher,
  isSubmitting,
  isAuthenticated,
  onApplyVoucher,
  onRemoveVoucher,
  onClearSelection,
  onConfirmHold,
}: StickyBookingBarProps) {
  const [showMobileVoucher, setShowMobileVoucher] = React.useState(false);

  const cellCount = selection.endIndex - selection.startIndex + 1;
  const durationMinutes = cellCount * 30;
  const isValidDuration = isSelectionValidDuration(selection);

  const discountAmountVnd = preview?.discountAmountVnd ?? 0;
  const totalPriceVnd = preview ? preview.totalPriceVnd : subtotalVnd;
  const appliedPromo = preview?.appliedPromotion ?? null;
  const appliedVoucherObj =
    appliedPromo?.type === 'VOUCHER_CODE' ? appliedPromo : null;

  return (
    <aside
      aria-label="Tóm tắt đặt sân"
      className="fixed inset-x-0 bottom-[calc(3.45rem+max(0.75rem,env(safe-area-inset-bottom)))] z-30 border-t border-border bg-card/95 shadow-soft-lg backdrop-blur-md md:bottom-0 md:pb-[env(safe-area-inset-bottom)]"
    >
      <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-3 sm:px-6 lg:px-8">
        {/* Top Row: Selection Summary + Mobile Voucher Toggle + Clear */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-hover text-primary-foreground dark:bg-primary dark:text-[#0B1220]">
              <CalendarCheck size={20} weight="fill" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <p className="truncate font-heading text-base font-bold text-foreground sm:text-lg">
                  {courtName}
                </p>
                <Badge variant="primary">
                  {localStartTime} – {localEndTime}
                </Badge>
                <span className="text-xs font-medium text-muted-foreground">
                  ({durationMinutes} phút • {selectedDateLabel})
                </span>
              </div>

              {!isValidDuration ? (
                <p className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-[#92400E] dark:text-[#FBBF24]">
                  <WarningCircle size={14} weight="fill" aria-hidden="true" />
                  <span>
                    Chọn thêm ít nhất 1 khung 30 phút liền kề (tối thiểu 60 phút)
                  </span>
                </p>
              ) : appliedPromo ? (
                <p className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-accent-hover dark:text-accent">
                  <Tag size={13} weight="fill" aria-hidden="true" />
                  <span className="truncate">
                    {appliedPromo.type === 'AUTO_CAMPAIGN'
                      ? `Tự động áp dụng: ${appliedPromo.name}`
                      : `Mã ${appliedPromo.code}: ${appliedPromo.name}`}{' '}
                    (-{formatVnd(discountAmountVnd)})
                  </span>
                </p>
              ) : null}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {isValidDuration ? (
              <button
                type="button"
                onClick={() => setShowMobileVoucher((prev) => !prev)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-border bg-muted/70 px-3 text-xs font-semibold text-foreground transition-colors hover:bg-muted md:hidden"
              >
                <Ticket size={15} weight="bold" aria-hidden="true" />
                <span>{appliedVoucherCode ? appliedVoucherCode : 'Mã ưu đãi'}</span>
              </button>
            ) : null}

            <button
              type="button"
              onClick={onClearSelection}
              aria-label="Bỏ chọn khung giờ"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-border bg-card text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <X size={18} weight="bold" />
            </button>
          </div>
        </div>

        {/* Bottom Row: Voucher Input (desktop inline / mobile collapsible) + Totals + Primary CTA */}
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          {isValidDuration ? (
            <div
              className={
                showMobileVoucher
                  ? 'w-full md:max-w-sm'
                  : 'hidden w-full md:block md:max-w-sm'
              }
            >
              <VoucherInput
                appliedCode={appliedVoucherCode}
                appliedName={appliedVoucherObj?.name ?? null}
                appliedDiscountVnd={appliedVoucherObj?.discountAmountVnd ?? 0}
                errorMessage={voucherError}
                isApplying={isApplyingVoucher}
                disabled={!isValidDuration}
                onApply={onApplyVoucher}
                onRemove={onRemoveVoucher}
              />
            </div>
          ) : (
            <div className="hidden md:block" />
          )}

          <div className="flex items-center justify-between gap-4 md:justify-end">
            <div className="flex flex-col items-start md:items-end">
              {discountAmountVnd > 0 ? (
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span className="line-through">{formatVnd(subtotalVnd)}</span>
                  <span className="font-semibold text-accent-hover dark:text-accent">
                    -{formatVnd(discountAmountVnd)}
                  </span>
                </div>
              ) : (
                <span className="text-xs text-muted-foreground">
                  Tạm tính ({durationMinutes} phút)
                </span>
              )}

              <div className="flex items-baseline gap-1.5">
                <span className="font-heading text-2xl font-bold tracking-tight text-foreground">
                  {isPreviewLoading ? '...' : formatVnd(totalPriceVnd)}
                </span>
              </div>
            </div>

            <div className="flex flex-col items-end gap-1">
              <Button
                variant="accent"
                size="lg"
                disabled={!isValidDuration || isSubmitting}
                isLoading={isSubmitting}
                onClick={onConfirmHold}
                className="min-w-[168px] shrink-0"
              >
                <span>Giữ chỗ ngay</span>
                <ArrowRight size={18} weight="bold" aria-hidden="true" />
              </Button>
              {!isAuthenticated && isValidDuration ? (
                <span className="text-[11px] font-medium text-muted-foreground">
                  Yêu cầu đăng nhập ở bước tiếp theo
                </span>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}
