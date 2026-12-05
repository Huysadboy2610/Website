'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle,
  Globe,
  PauseCircle,
  PlayCircle,
  Plus,
  Sparkle,
  Storefront,
  Tag,
  Ticket,
  WarningCircle,
  X,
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
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import { ApiError, apiFetch } from '@/lib/api-client';
import {
  formatPromotionTag,
  type DiscountTypeValue,
  type PromotionTypeValue,
} from '@/lib/booking-types';
import { cn } from '@/lib/cn';
import {
  formatDateTimeVi,
  getDefaultLocalDateTime,
  toVnIsoFromLocalDateTime,
  type PromotionManagementRecord,
} from '@/lib/dashboard-types';

export interface PromotionVenueOption {
  id: string;
  name: string;
}

interface PromotionManagerProps {
  mode: 'owner' | 'admin';
  venues: PromotionVenueOption[];
  isVenuesLoading?: boolean;
}

interface CreatePromotionFormState {
  venueId: string;
  type: PromotionTypeValue;
  code: string;
  name: string;
  description: string;
  discountType: DiscountTypeValue;
  discountValue: string;
  maxDiscountVnd: string;
  minBookingAmountVnd: string;
  maxUses: string;
  perUserLimit: string;
  startsAt: string;
  endsAt: string;
  isActive: boolean;
}

function getInitialFormState(
  mode: 'owner' | 'admin',
  firstVenueId: string,
): CreatePromotionFormState {
  return {
    venueId: mode === 'owner' ? firstVenueId : '',
    type: 'VOUCHER_CODE',
    code: '',
    name: '',
    description: '',
    discountType: 'PERCENTAGE',
    discountValue: '15',
    maxDiscountVnd: '50000',
    minBookingAmountVnd: '0',
    maxUses: '100',
    perUserLimit: '1',
    startsAt: getDefaultLocalDateTime(0, '00:00'),
    endsAt: getDefaultLocalDateTime(30, '23:59'),
    isActive: true,
  };
}

function getPromotionRuntimeStatus(promo: PromotionManagementRecord): {
  label: string;
  variant: 'available' | 'held' | 'booked' | 'destructive';
} {
  if (!promo.isActive) {
    return { label: 'Đã tắt', variant: 'booked' };
  }
  const now = Date.now();
  const starts = Date.parse(promo.startsAt);
  const ends = Date.parse(promo.endsAt);
  if (promo.maxUses !== null && promo.usedCount >= promo.maxUses) {
    return { label: 'Hết lượt', variant: 'destructive' };
  }
  if (Number.isFinite(ends) && now >= ends) {
    return { label: 'Hết hạn', variant: 'booked' };
  }
  if (Number.isFinite(starts) && now < starts) {
    return { label: 'Sắp diễn ra', variant: 'held' };
  }
  return { label: 'Đang chạy', variant: 'available' };
}

function UsageProgressBar({
  usedCount,
  maxUses,
}: {
  usedCount: number;
  maxUses: number | null;
}) {
  if (maxUses === null) {
    return (
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-foreground">
            Đã dùng {usedCount} lượt
          </span>
          <span className="text-muted-foreground">Không giới hạn</span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
          <div className="h-full w-1/4 rounded-full bg-primary/50" />
        </div>
      </div>
    );
  }

  const ratio = maxUses > 0 ? Math.min(100, Math.round((usedCount / maxUses) * 100)) : 0;
  const barColor =
    ratio >= 100
      ? 'bg-destructive'
      : ratio >= 80
        ? 'bg-held'
        : 'bg-accent-hover dark:bg-accent';

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold text-foreground">
          {usedCount} / {maxUses} lượt
        </span>
        <span className="font-medium text-muted-foreground">{ratio}%</span>
      </div>
      <div
        role="progressbar"
        aria-valuenow={usedCount}
        aria-valuemin={0}
        aria-valuemax={maxUses}
        aria-label={`Tiến độ sử dụng ưu đãi ${usedCount} trên ${maxUses}`}
        className="h-2 w-full overflow-hidden rounded-full bg-muted"
      >
        <div
          className={cn('h-full rounded-full transition-all duration-300', barColor)}
          style={{ width: `${ratio}%` }}
        />
      </div>
    </div>
  );
}

export function PromotionManager({
  mode,
  venues,
  isVenuesLoading = false,
}: PromotionManagerProps) {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  const endpointBase =
    mode === 'owner' ? '/api/owner/promotions' : '/api/admin/promotions';
  const queryKeyBase =
    mode === 'owner' ? 'owner-promotions' : 'admin-promotions';

  const [typeFilter, setTypeFilter] = React.useState<
    'ALL' | PromotionTypeValue
  >('ALL');
  const [venueFilter, setVenueFilter] = React.useState<string>('');
  const [showCreateForm, setShowCreateForm] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [form, setForm] = React.useState<CreatePromotionFormState>(() =>
    getInitialFormState(mode, venues[0]?.id ?? ''),
  );

  React.useEffect(() => {
    if (mode === 'owner' && !form.venueId && venues.length > 0) {
      setForm((prev) => ({ ...prev, venueId: venues[0].id }));
    }
  }, [mode, venues, form.venueId]);

  const promotionsQuery = useQuery({
    queryKey: [queryKeyBase, venueFilter, typeFilter],
    queryFn: () => {
      const params = new URLSearchParams();
      if (venueFilter) {
        params.set('venueId', venueFilter);
      }
      if (mode === 'admin' && typeFilter !== 'ALL') {
        params.set('type', typeFilter);
      }
      const qs = params.toString();
      return apiFetch<PromotionManagementRecord[]>(
        `${endpointBase}${qs ? `?${qs}` : ''}`,
      );
    },
  });

  const createMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      apiFetch<PromotionManagementRecord>(endpointBase, {
        method: 'POST',
        body: payload,
      }),
    onSuccess: (created) => {
      pushToast({
        type: 'success',
        title: 'Đã tạo chương trình khuyến mãi',
        description: created.code
          ? `Mã ${created.code} (${created.name}) đã sẵn sàng.`
          : `Chiến dịch "${created.name}" đã được tạo.`,
      });
      setShowCreateForm(false);
      setFormError(null);
      setForm(getInitialFormState(mode, venues[0]?.id ?? ''));
      void queryClient.invalidateQueries({ queryKey: [queryKeyBase] });
    },
    onError: (error) => {
      const message =
        error instanceof ApiError
          ? error.code === 'PROMOTION_CODE_EXISTS'
            ? 'Mã voucher này đã tồn tại trên hệ thống. Vui lòng chọn mã khác.'
            : error.message
          : 'Không thể tạo khuyến mãi lúc này.';
      setFormError(message);
    },
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      apiFetch<PromotionManagementRecord>(
        `${endpointBase}/${encodeURIComponent(id)}`,
        {
          method: 'PATCH',
          body: { isActive },
        },
      ),
    onSuccess: (updated) => {
      pushToast({
        type: 'success',
        title: updated.isActive ? 'Đã bật khuyến mãi' : 'Đã tạm tắt khuyến mãi',
        description: updated.name,
      });
      void queryClient.invalidateQueries({ queryKey: [queryKeyBase] });
    },
    onError: (error) => {
      pushToast({
        type: 'error',
        title: 'Không thể cập nhật trạng thái',
        description:
          error instanceof ApiError
            ? error.message
            : 'Vui lòng thử lại sau.',
      });
    },
  });

  const promotions = React.useMemo(() => {
    const items = promotionsQuery.data ?? [];
    if (mode === 'owner' && typeFilter !== 'ALL') {
      return items.filter((item) => item.type === typeFilter);
    }
    return items;
  }, [promotionsQuery.data, mode, typeFilter]);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    if (mode === 'owner' && !form.venueId) {
      setFormError('Vui lòng chọn cụm sân áp dụng khuyến mãi.');
      return;
    }

    const trimmedName = form.name.trim();
    if (!trimmedName) {
      setFormError('Vui lòng nhập tên chương trình khuyến mãi.');
      return;
    }

    const normalizedCode = form.code.trim().toUpperCase();
    if (form.type === 'VOUCHER_CODE') {
      if (!normalizedCode || !/^[A-Z0-9]+$/.test(normalizedCode)) {
        setFormError(
          'Mã voucher bắt buộc chỉ gồm chữ in hoa không dấu và chữ số (ví dụ: SUMMER20).',
        );
        return;
      }
    }

    const discountValue = Number.parseInt(form.discountValue, 10);
    if (!Number.isInteger(discountValue) || discountValue <= 0) {
      setFormError('Giá trị giảm phải là số nguyên dương.');
      return;
    }
    if (
      form.discountType === 'PERCENTAGE' &&
      (discountValue < 1 || discountValue > 90)
    ) {
      setFormError('Phần trăm giảm giá phải nằm trong khoảng 1% đến 90%.');
      return;
    }

    const minBookingAmountVnd = form.minBookingAmountVnd.trim()
      ? Number.parseInt(form.minBookingAmountVnd, 10)
      : 0;
    if (!Number.isInteger(minBookingAmountVnd) || minBookingAmountVnd < 0) {
      setFormError('Đơn tối thiểu phải là số nguyên không âm.');
      return;
    }

    const maxDiscountVnd = form.maxDiscountVnd.trim()
      ? Number.parseInt(form.maxDiscountVnd, 10)
      : null;
    if (
      maxDiscountVnd !== null &&
      (!Number.isInteger(maxDiscountVnd) || maxDiscountVnd <= 0)
    ) {
      setFormError('Giảm tối đa phải là số nguyên dương hoặc để trống.');
      return;
    }

    const maxUses = form.maxUses.trim()
      ? Number.parseInt(form.maxUses, 10)
      : null;
    if (maxUses !== null && (!Number.isInteger(maxUses) || maxUses <= 0)) {
      setFormError('Tổng số lượt dùng phải là số nguyên dương hoặc để trống.');
      return;
    }

    const perUserLimit = Number.parseInt(form.perUserLimit, 10);
    if (!Number.isInteger(perUserLimit) || perUserLimit < 1) {
      setFormError('Giới hạn mỗi người dùng phải ít nhất là 1.');
      return;
    }

    const startsAtIso = toVnIsoFromLocalDateTime(form.startsAt);
    const endsAtIso = toVnIsoFromLocalDateTime(form.endsAt);
    if (!startsAtIso || !endsAtIso || Date.parse(endsAtIso) <= Date.parse(startsAtIso)) {
      setFormError('Thời gian kết thúc phải sau thời gian bắt đầu.');
      return;
    }

    const payload: Record<string, unknown> = {
      venueId: form.venueId ? form.venueId : null,
      type: form.type,
      name: trimmedName,
      description: form.description.trim() || undefined,
      discountType: form.discountType,
      discountValue,
      maxDiscountVnd:
        form.discountType === 'PERCENTAGE' ? maxDiscountVnd : null,
      minBookingAmountVnd,
      maxUses,
      perUserLimit,
      startsAt: startsAtIso,
      endsAt: endsAtIso,
      isActive: form.isActive,
    };

    if (form.type === 'VOUCHER_CODE') {
      payload.code = normalizedCode;
    }

    createMutation.mutate(payload);
  }

  const canCreate = mode === 'admin' || venues.length > 0;

  return (
    <div className="flex flex-col gap-5">
      {/* Page Header */}
      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 shadow-soft sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-heading text-2xl font-bold text-foreground sm:text-3xl">
            {mode === 'owner'
              ? 'Khuyến mãi cụm sân'
              : 'Khuyến mãi toàn nền tảng'}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {mode === 'owner'
              ? 'Tạo chiến dịch tự động giảm giá hoặc mã voucher riêng cho cụm sân của bạn.'
              : 'Quản lý chiến dịch tự động toàn sàn, mã voucher nền tảng và theo dõi lượt sử dụng.'}
          </p>
        </div>

        <Button
          variant="primary"
          disabled={!canCreate}
          onClick={() => {
            setFormError(null);
            setShowCreateForm((prev) => !prev);
          }}
        >
          {showCreateForm ? (
            <>
              <X size={18} weight="bold" />
              <span>Đóng biểu mẫu</span>
            </>
          ) : (
            <>
              <Plus size={18} weight="bold" />
              <span>Tạo khuyến mãi</span>
            </>
          )}
        </Button>
      </div>

      {mode === 'owner' && !isVenuesLoading && venues.length === 0 ? (
        <Card className="border-held/40 p-5">
          <div className="flex items-start gap-3 text-sm text-[#92400E] dark:text-held">
            <WarningCircle size={20} weight="fill" className="mt-0.5 shrink-0" />
            <p>
              Bạn chưa có cụm sân nào. Hãy tạo cụm sân trước ở mục{' '}
              <strong>Cụm sân & Sân con</strong> để thiết lập chương trình khuyến mãi.
            </p>
          </div>
        </Card>
      ) : null}

      {/* Create Form */}
      {showCreateForm ? (
        <Card className="border-primary/40">
          <CardHeader>
            <CardTitle>Tạo chương trình khuyến mãi mới</CardTitle>
            <CardDescription>
              Hỗ trợ chiến dịch tự động áp dụng tốt nhất (AUTO_CAMPAIGN) hoặc mã nhập tay (VOUCHER_CODE).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={handleSubmit}
              className="flex flex-col gap-4"
              noValidate
            >
              {formError ? (
                <div
                  role="alert"
                  className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm font-medium text-[#B91C1C] dark:text-[#FCA5A5]"
                >
                  {formError}
                </div>
              ) : null}

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="promo-scope-venue"
                    className="text-sm font-semibold text-foreground"
                  >
                    Phạm vi áp dụng
                  </label>
                  <select
                    id="promo-scope-venue"
                    value={form.venueId}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, venueId: e.target.value }))
                    }
                    className="min-h-[44px] w-full rounded-xl border border-border bg-card px-3.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    {mode === 'admin' ? (
                      <option value="">Toàn nền tảng (Tất cả cụm sân)</option>
                    ) : null}
                    {venues.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <span className="text-sm font-semibold text-foreground">
                    Loại khuyến mãi
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({ ...prev, type: 'VOUCHER_CODE' }))
                      }
                      className={cn(
                        'inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-3 text-sm font-semibold transition-colors',
                        form.type === 'VOUCHER_CODE'
                          ? 'border-primary bg-primary/15 text-primary-hover dark:text-primary'
                          : 'border-border bg-card text-muted-foreground hover:bg-muted',
                      )}
                    >
                      <Ticket size={16} weight="bold" />
                      <span>Mã Voucher</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          type: 'AUTO_CAMPAIGN',
                          code: '',
                        }))
                      }
                      className={cn(
                        'inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-3 text-sm font-semibold transition-colors',
                        form.type === 'AUTO_CAMPAIGN'
                          ? 'border-accent bg-accent/15 text-accent-hover dark:text-accent'
                          : 'border-border bg-card text-muted-foreground hover:bg-muted',
                      )}
                    >
                      <Sparkle size={16} weight="bold" />
                      <span>Tự động giảm</span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <Input
                  label="Tên chương trình"
                  placeholder="Ví dụ: Giảm 20% giờ trưa mùa hè"
                  value={form.name}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, name: e.target.value }))
                  }
                  required
                />

                {form.type === 'VOUCHER_CODE' ? (
                  <Input
                    label="Mã voucher (chữ in hoa & số)"
                    placeholder="SUMMER20"
                    value={form.code}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''),
                      }))
                    }
                    hint="Tự động viết hoa, không khoảng trắng hoặc ký tự đặc biệt."
                    required
                  />
                ) : (
                  <Input
                    label="Mô tả ngắn (tùy chọn)"
                    placeholder="Hiển thị trên thẻ cụm sân khi chiến dịch đang chạy"
                    value={form.description}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        description: e.target.value,
                      }))
                    }
                  />
                )}
              </div>

              {form.type === 'VOUCHER_CODE' ? (
                <Input
                  label="Mô tả ngắn (tùy chọn)"
                  placeholder="Điều kiện hoặc thông điệp dành cho người chơi"
                  value={form.description}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, description: e.target.value }))
                  }
                />
              ) : null}

              <div className="grid gap-4 sm:grid-cols-3">
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="promo-discount-type"
                    className="text-sm font-semibold text-foreground"
                  >
                    Kiểu giảm giá
                  </label>
                  <select
                    id="promo-discount-type"
                    value={form.discountType}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        discountType: e.target.value as DiscountTypeValue,
                        discountValue:
                          e.target.value === 'PERCENTAGE' ? '15' : '30000',
                      }))
                    }
                    className="min-h-[44px] w-full rounded-xl border border-border bg-card px-3.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <option value="PERCENTAGE">Theo phần trăm (%)</option>
                    <option value="FIXED_VND">Số tiền cố định (VND)</option>
                  </select>
                </div>

                <Input
                  label={
                    form.discountType === 'PERCENTAGE'
                      ? 'Mức giảm (1–90%)'
                      : 'Số tiền giảm (VND)'
                  }
                  type="number"
                  min={1}
                  max={form.discountType === 'PERCENTAGE' ? 90 : undefined}
                  value={form.discountValue}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      discountValue: e.target.value,
                    }))
                  }
                  required
                />

                {form.discountType === 'PERCENTAGE' ? (
                  <Input
                    label="Giảm tối đa (VND, tùy chọn)"
                    type="number"
                    min={1000}
                    step={1000}
                    placeholder="50000"
                    value={form.maxDiscountVnd}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        maxDiscountVnd: e.target.value,
                      }))
                    }
                  />
                ) : (
                  <Input
                    label="Đơn tối thiểu (VND)"
                    type="number"
                    min={0}
                    step={1000}
                    value={form.minBookingAmountVnd}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        minBookingAmountVnd: e.target.value,
                      }))
                    }
                  />
                )}
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                {form.discountType === 'PERCENTAGE' ? (
                  <Input
                    label="Đơn tối thiểu (VND)"
                    type="number"
                    min={0}
                    step={1000}
                    value={form.minBookingAmountVnd}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        minBookingAmountVnd: e.target.value,
                      }))
                    }
                  />
                ) : null}

                <Input
                  label="Tổng lượt sử dụng (trống = không giới hạn)"
                  type="number"
                  min={1}
                  placeholder="100"
                  value={form.maxUses}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, maxUses: e.target.value }))
                  }
                />

                <Input
                  label="Giới hạn mỗi người chơi"
                  type="number"
                  min={1}
                  value={form.perUserLimit}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      perUserLimit: e.target.value,
                    }))
                  }
                  required
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <Input
                  label="Bắt đầu áp dụng (giờ VN)"
                  type="datetime-local"
                  value={form.startsAt}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, startsAt: e.target.value }))
                  }
                  required
                />
                <Input
                  label="Kết thúc áp dụng (giờ VN)"
                  type="datetime-local"
                  value={form.endsAt}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, endsAt: e.target.value }))
                  }
                  required
                />
              </div>

              <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowCreateForm(false)}
                >
                  Hủy
                </Button>
                <Button
                  type="submit"
                  variant="accent"
                  isLoading={createMutation.isPending}
                >
                  <CheckCircle size={18} weight="bold" />
                  <span>Lưu khuyến mãi</span>
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {/* Filter Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex gap-2 overflow-x-auto pb-1">
          {(
            [
              { key: 'ALL', label: 'Tất cả' },
              { key: 'AUTO_CAMPAIGN', label: 'Chiến dịch tự động' },
              { key: 'VOUCHER_CODE', label: 'Mã Voucher' },
            ] as const
          ).map((tab) => {
            const active = typeFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setTypeFilter(tab.key)}
                className={cn(
                  'inline-flex min-h-[44px] shrink-0 items-center rounded-xl border px-3.5 text-sm font-semibold transition-colors',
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

        {venues.length > 0 ? (
          <div className="flex items-center gap-2">
            <label
              htmlFor="promo-filter-venue"
              className="shrink-0 text-xs font-semibold text-muted-foreground"
            >
              Lọc cụm sân:
            </label>
            <select
              id="promo-filter-venue"
              value={venueFilter}
              onChange={(e) => setVenueFilter(e.target.value)}
              className="min-h-[44px] rounded-xl border border-border bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <option value="">Tất cả cụm sân</option>
              {venues.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </div>

      {/* Promotions List */}
      {promotionsQuery.isLoading ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-32 w-full rounded-2xl" />
          <Skeleton className="h-32 w-full rounded-2xl" />
        </div>
      ) : promotionsQuery.isError ? (
        <Card className="border-destructive/40 p-6 text-center">
          <p className="text-sm font-semibold text-foreground">
            Không thể tải danh sách khuyến mãi.
          </p>
          <Button
            variant="outline"
            className="mt-3"
            onClick={() => void promotionsQuery.refetch()}
          >
            Thử lại
          </Button>
        </Card>
      ) : promotions.length === 0 ? (
        <Card className="p-8 text-center">
          <div className="mx-auto flex max-w-md flex-col items-center gap-2.5">
            <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
              <Tag size={24} weight="bold" />
            </span>
            <h2 className="font-heading text-xl font-bold text-foreground">
              Chưa có chương trình khuyến mãi nào
            </h2>
            <p className="text-sm text-muted-foreground">
              Nhấn &ldquo;Tạo khuyến mãi&rdquo; để kích cầu đặt sân vào khung giờ thấp điểm hoặc tri ân người chơi.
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
                    <th className="px-4 py-3 font-semibold">Chương trình</th>
                    <th className="px-4 py-3 font-semibold">Phạm vi</th>
                    <th className="px-4 py-3 font-semibold">Mức giảm</th>
                    <th className="px-4 py-3 font-semibold min-w-[170px]">
                      Tiến độ sử dụng
                    </th>
                    <th className="px-4 py-3 font-semibold">Hiệu lực</th>
                    <th className="px-4 py-3 font-semibold">Trạng thái</th>
                    <th className="px-4 py-3 text-right font-semibold">
                      Thao tác
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {promotions.map((promo) => {
                    const statusMeta = getPromotionRuntimeStatus(promo);
                    return (
                      <tr
                        key={promo.id}
                        className="transition-colors hover:bg-muted/30"
                      >
                        <td className="px-4 py-3.5 align-top">
                          <div className="flex flex-col gap-1">
                            <span className="font-semibold text-foreground">
                              {promo.name}
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {promo.type === 'VOUCHER_CODE' ? (
                                <Badge variant="primary">
                                  <Ticket size={12} weight="fill" />
                                  <span className="font-mono">{promo.code}</span>
                                </Badge>
                              ) : (
                                <Badge variant="available">
                                  <Sparkle size={12} weight="fill" />
                                  <span>Tự động giảm</span>
                                </Badge>
                              )}
                              <span className="text-xs text-muted-foreground">
                                Tối đa {promo.perUserLimit} lượt/người
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          {promo.venue ? (
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
                              <Storefront
                                size={14}
                                weight="bold"
                                className="shrink-0 text-primary-hover dark:text-primary"
                              />
                              <span>{promo.venue.name}</span>
                            </span>
                          ) : (
                            <Badge variant="outline">
                              <Globe size={12} weight="bold" />
                              <span>Toàn nền tảng</span>
                            </Badge>
                          )}
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <p className="font-heading text-base font-bold text-accent-hover dark:text-accent">
                            {formatPromotionTag(
                              promo.discountType,
                              promo.discountValue,
                            )}
                          </p>
                          {promo.maxDiscountVnd ? (
                            <p className="text-xs text-muted-foreground">
                              Tối đa {formatVnd(promo.maxDiscountVnd)}
                            </p>
                          ) : null}
                          {promo.minBookingAmountVnd > 0 ? (
                            <p className="text-xs text-muted-foreground">
                              Đơn từ {formatVnd(promo.minBookingAmountVnd)}
                            </p>
                          ) : null}
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <UsageProgressBar
                            usedCount={promo.usedCount}
                            maxUses={promo.maxUses}
                          />
                        </td>
                        <td className="px-4 py-3.5 align-top text-xs text-muted-foreground">
                          <p>Từ: {formatDateTimeVi(promo.startsAt)}</p>
                          <p className="mt-0.5">
                            Đến: {formatDateTimeVi(promo.endsAt)}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <Badge variant={statusMeta.variant}>
                            {statusMeta.label}
                          </Badge>
                        </td>
                        <td className="px-4 py-3.5 align-top text-right">
                          <Button
                            variant={promo.isActive ? 'outline' : 'accent'}
                            size="sm"
                            isLoading={
                              toggleMutation.isPending &&
                              toggleMutation.variables?.id === promo.id
                            }
                            onClick={() =>
                              toggleMutation.mutate({
                                id: promo.id,
                                isActive: !promo.isActive,
                              })
                            }
                          >
                            {promo.isActive ? (
                              <>
                                <PauseCircle size={16} weight="bold" />
                                <span>Tắt</span>
                              </>
                            ) : (
                              <>
                                <PlayCircle size={16} weight="bold" />
                                <span>Bật</span>
                              </>
                            )}
                          </Button>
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
            {promotions.map((promo) => {
              const statusMeta = getPromotionRuntimeStatus(promo);
              return (
                <Card key={promo.id}>
                  <CardContent className="flex flex-col gap-3 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold text-foreground">
                          {promo.name}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          {promo.type === 'VOUCHER_CODE' ? (
                            <Badge variant="primary">
                              <Ticket size={12} weight="fill" />
                              <span className="font-mono">{promo.code}</span>
                            </Badge>
                          ) : (
                            <Badge variant="available">
                              <Sparkle size={12} weight="fill" />
                              <span>Tự động giảm</span>
                            </Badge>
                          )}
                          <Badge variant={statusMeta.variant}>
                            {statusMeta.label}
                          </Badge>
                        </div>
                      </div>
                      <span className="shrink-0 font-heading text-lg font-bold text-accent-hover dark:text-accent">
                        {formatPromotionTag(
                          promo.discountType,
                          promo.discountValue,
                        )}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <span>
                        {promo.venue ? promo.venue.name : 'Toàn nền tảng'}
                      </span>
                      {promo.minBookingAmountVnd > 0 ? (
                        <span>
                          Đơn từ {formatVnd(promo.minBookingAmountVnd)}
                        </span>
                      ) : null}
                      {promo.maxDiscountVnd ? (
                        <span>
                          Giảm tối đa {formatVnd(promo.maxDiscountVnd)}
                        </span>
                      ) : null}
                    </div>

                    <UsageProgressBar
                      usedCount={promo.usedCount}
                      maxUses={promo.maxUses}
                    />

                    <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
                      <div className="text-[11px] text-muted-foreground">
                        <p>Từ {formatDateTimeVi(promo.startsAt)}</p>
                        <p>Đến {formatDateTimeVi(promo.endsAt)}</p>
                      </div>
                      <Button
                        variant={promo.isActive ? 'outline' : 'accent'}
                        size="sm"
                        isLoading={
                          toggleMutation.isPending &&
                          toggleMutation.variables?.id === promo.id
                        }
                        onClick={() =>
                          toggleMutation.mutate({
                            id: promo.id,
                            isActive: !promo.isActive,
                          })
                        }
                      >
                        {promo.isActive ? (
                          <>
                            <PauseCircle size={16} weight="bold" />
                            <span>Tắt</span>
                          </>
                        ) : (
                          <>
                            <PlayCircle size={16} weight="bold" />
                            <span>Bật</span>
                          </>
                        )}
                      </Button>
                    </div>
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
