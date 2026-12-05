'use client';

import * as React from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CaretDown,
  CaretUp,
  CheckCircle,
  Clock,
  CurrencyCircleDollar,
  MapPin,
  PauseCircle,
  PlayCircle,
  Plus,
  Racquet,
  Storefront,
  Warning,
  X,
  XCircle,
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
  getSurfaceLabel,
  type SurfaceTypeValue,
} from '@/lib/booking-types';
import {
  getVenueStatusMeta,
  type OwnerCourtRecord,
  type OwnerVenueRecord,
  type UpdateCourtResponse,
} from '@/lib/dashboard-types';
import { generateHalfHourOptions } from '@/lib/pricing-coverage';

const ALL_HALF_HOURS = generateHalfHourOptions('00:00', '24:00');
const OPEN_TIME_OPTIONS = ALL_HALF_HOURS.slice(0, -1);
const CLOSE_TIME_OPTIONS = ALL_HALF_HOURS.slice(1);

interface NewVenueFormState {
  name: string;
  address: string;
  district: string;
  city: string;
  description: string;
  openTime: string;
  closeTime: string;
  holdMinutes: string;
}

const INITIAL_VENUE_FORM: NewVenueFormState = {
  name: '',
  address: '',
  district: '',
  city: 'TP. Hồ Chí Minh',
  description: '',
  openTime: '06:00',
  closeTime: '22:00',
  holdMinutes: '10',
};

interface NewCourtDraft {
  name: string;
  surfaceType: SurfaceTypeValue;
}

export default function OwnerVenuesPage() {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  const [showCreateVenue, setShowCreateVenue] = React.useState(false);
  const [venueForm, setVenueForm] =
    React.useState<NewVenueFormState>(INITIAL_VENUE_FORM);
  const [venueFormError, setVenueFormError] = React.useState<string | null>(
    null,
  );
  const [expandedVenueIds, setExpandedVenueIds] = React.useState<
    Record<string, boolean>
  >({});
  const [courtDrafts, setCourtDrafts] = React.useState<
    Record<string, NewCourtDraft>
  >({});
  const [deactivateWarning, setDeactivateWarning] = React.useState<{
    courtName: string;
    venueName: string;
    affectedCount: number;
  } | null>(null);

  const venuesQuery = useQuery({
    queryKey: ['owner-venues'],
    queryFn: () => apiFetch<OwnerVenueRecord[]>('/api/owner/venues'),
  });

  const createVenueMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      apiFetch<OwnerVenueRecord>('/api/owner/venues', {
        method: 'POST',
        body: payload,
      }),
    onSuccess: (created) => {
      pushToast({
        type: 'success',
        title: 'Đã tạo cụm sân mới',
        description: `${created.name} đang ở trạng thái Chờ duyệt. Hãy thêm sân con và cấu hình bảng giá 100%.`,
      });
      setShowCreateVenue(false);
      setVenueForm(INITIAL_VENUE_FORM);
      setVenueFormError(null);
      setExpandedVenueIds((prev) => ({ ...prev, [created.id]: true }));
      void queryClient.invalidateQueries({ queryKey: ['owner-venues'] });
    },
    onError: (error) => {
      setVenueFormError(
        error instanceof ApiError
          ? error.message
          : 'Không thể tạo cụm sân lúc này.',
      );
    },
  });

  const createCourtMutation = useMutation({
    mutationFn: ({
      venueId,
      name,
      surfaceType,
      displayOrder,
    }: {
      venueId: string;
      name: string;
      surfaceType: SurfaceTypeValue;
      displayOrder: number;
    }) =>
      apiFetch<OwnerCourtRecord>(
        `/api/owner/venues/${encodeURIComponent(venueId)}/courts`,
        {
          method: 'POST',
          body: { name, surfaceType, displayOrder, isActive: true },
        },
      ),
    onSuccess: (created, variables) => {
      pushToast({
        type: 'success',
        title: 'Đã thêm sân con',
        description: `${created.name} (${getSurfaceLabel(created.surfaceType)}) đã sẵn sàng.`,
      });
      setCourtDrafts((prev) => ({
        ...prev,
        [variables.venueId]: { name: '', surfaceType: 'OUTDOOR' },
      }));
      void queryClient.invalidateQueries({ queryKey: ['owner-venues'] });
    },
    onError: (error) => {
      pushToast({
        type: 'error',
        title: 'Không thể thêm sân con',
        description:
          error instanceof ApiError ? error.message : 'Vui lòng thử lại.',
      });
    },
  });

  const toggleCourtMutation = useMutation({
    mutationFn: ({
      venueId,
      courtId,
      isActive,
    }: {
      venueId: string;
      venueName: string;
      courtId: string;
      courtName: string;
      isActive: boolean;
    }) =>
      apiFetch<UpdateCourtResponse>(
        `/api/owner/venues/${encodeURIComponent(venueId)}/courts/${encodeURIComponent(courtId)}`,
        {
          method: 'PATCH',
          body: { isActive },
        },
      ),
    onSuccess: (res, variables) => {
      if (!variables.isActive && res.affectedActiveBookingsCount > 0) {
        setDeactivateWarning({
          courtName: variables.courtName,
          venueName: variables.venueName,
          affectedCount: res.affectedActiveBookingsCount,
        });
        pushToast({
          type: 'warning',
          title: `Đã tạm ngưng ${variables.courtName} (có ${res.affectedActiveBookingsCount} đơn đang hiệu lực)`,
          description:
            'Các đơn đặt sắp tới không tự động hủy — vui lòng vào mục Đơn đặt sân để xử lý hoặc liên hệ khách.',
        });
      } else {
        pushToast({
          type: 'success',
          title: variables.isActive
            ? `Đã mở lại ${variables.courtName}`
            : `Đã tạm ngưng ${variables.courtName}`,
        });
      }
      void queryClient.invalidateQueries({ queryKey: ['owner-venues'] });
    },
    onError: (error) => {
      pushToast({
        type: 'error',
        title: 'Không thể cập nhật trạng thái sân',
        description:
          error instanceof ApiError ? error.message : 'Vui lòng thử lại.',
      });
    },
  });

  function handleCreateVenueSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setVenueFormError(null);

    if (venueForm.name.trim().length < 2) {
      setVenueFormError('Tên cụm sân phải có ít nhất 2 ký tự.');
      return;
    }
    if (venueForm.address.trim().length < 3) {
      setVenueFormError('Địa chỉ cụ thể phải có ít nhất 3 ký tự.');
      return;
    }
    if (!venueForm.district.trim() || !venueForm.city.trim()) {
      setVenueFormError('Vui lòng nhập đầy đủ Quận/Huyện và Tỉnh/Thành phố.');
      return;
    }
    if (venueForm.openTime >= venueForm.closeTime) {
      setVenueFormError('Giờ mở cửa phải trước giờ đóng cửa.');
      return;
    }

    const holdMinutes = Number.parseInt(venueForm.holdMinutes, 10);
    if (!Number.isInteger(holdMinutes) || holdMinutes < 1 || holdMinutes > 60) {
      setVenueFormError('Thời gian giữ chỗ phải từ 1 đến 60 phút.');
      return;
    }

    createVenueMutation.mutate({
      name: venueForm.name.trim(),
      address: venueForm.address.trim(),
      district: venueForm.district.trim(),
      city: venueForm.city.trim(),
      description: venueForm.description.trim() || null,
      openTime: venueForm.openTime,
      closeTime: venueForm.closeTime,
      timezone: 'Asia/Ho_Chi_Minh',
      holdMinutes,
    });
  }

  function getCourtDraft(venueId: string): NewCourtDraft {
    return courtDrafts[venueId] ?? { name: '', surfaceType: 'OUTDOOR' };
  }

  function toggleExpanded(venueId: string) {
    setExpandedVenueIds((prev) => ({ ...prev, [venueId]: !prev[venueId] }));
  }

  const venues = venuesQuery.data ?? [];

  return (
    <div className="flex flex-col gap-5">
      {/* Header */}
      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 shadow-soft sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-heading text-2xl font-bold text-foreground sm:text-3xl">
            Cụm sân & Sân con
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Tạo cụm sân, thêm sân con và kiểm tra đủ điều kiện sẵn sàng trước khi Quản trị viên phê duyệt.
          </p>
        </div>
        <Button
          variant="primary"
          onClick={() => {
            setVenueFormError(null);
            setShowCreateVenue((prev) => !prev);
          }}
        >
          {showCreateVenue ? (
            <>
              <X size={18} weight="bold" />
              <span>Đóng biểu mẫu</span>
            </>
          ) : (
            <>
              <Plus size={18} weight="bold" />
              <span>Tạo cụm sân mới</span>
            </>
          )}
        </Button>
      </div>

      {/* Warning banner if court deactivation affected active bookings */}
      {deactivateWarning ? (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-2xl border border-held/50 bg-held/15 p-4 text-sm text-[#92400E] dark:text-[#FBBF24]"
        >
          <div className="flex items-start gap-2.5">
            <Warning size={20} weight="fill" className="mt-0.5 shrink-0" />
            <div>
              <p className="font-bold">
                Lưu ý: {deactivateWarning.courtName} ({deactivateWarning.venueName}) đang có{' '}
                {deactivateWarning.affectedCount} đơn đặt sắp tới!
              </p>
              <p className="mt-0.5 text-xs opacity-90">
                Việc tạm ngưng sân chỉ chặn đặt mới và không tự hủy các đơn hiện có. Hãy kiểm tra tại mục{' '}
                <Link
                  href="/owner/bookings"
                  className="font-bold underline underline-offset-2"
                >
                  Đơn đặt sân
                </Link>{' '}
                nếu cần hủy có lý do hoặc thông báo cho người chơi.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setDeactivateWarning(null)}
            aria-label="Đóng cảnh báo"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl hover:bg-held/20"
          >
            <X size={16} weight="bold" />
          </button>
        </div>
      ) : null}

      {/* Create Venue Form */}
      {showCreateVenue ? (
        <Card className="border-primary/40">
          <CardHeader>
            <CardTitle>Đăng ký cụm sân Pickleball mới</CardTitle>
            <CardDescription>
              Cụm sân mới sẽ ở trạng thái Chờ duyệt. Hoàn tất ít nhất 1 sân hoạt động và phủ kín 100% bảng giá T2–T6 + Cuối tuần để được duyệt mở bán.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={handleCreateVenueSubmit}
              className="flex flex-col gap-4"
              noValidate
            >
              {venueFormError ? (
                <div
                  role="alert"
                  className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm font-medium text-[#B91C1C] dark:text-[#FCA5A5]"
                >
                  {venueFormError}
                </div>
              ) : null}

              <div className="grid gap-4 sm:grid-cols-2">
                <Input
                  label="Tên cụm sân"
                  placeholder="Ví dụ: Saigon Pickleball Arena"
                  value={venueForm.name}
                  onChange={(e) =>
                    setVenueForm((prev) => ({ ...prev, name: e.target.value }))
                  }
                  required
                />
                <Input
                  label="Địa chỉ cụ thể"
                  placeholder="123 Nguyễn Văn Hưởng"
                  value={venueForm.address}
                  onChange={(e) =>
                    setVenueForm((prev) => ({
                      ...prev,
                      address: e.target.value,
                    }))
                  }
                  required
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <Input
                  label="Quận / Huyện"
                  placeholder="TP. Thủ Đức"
                  value={venueForm.district}
                  onChange={(e) =>
                    setVenueForm((prev) => ({
                      ...prev,
                      district: e.target.value,
                    }))
                  }
                  required
                />
                <Input
                  label="Tỉnh / Thành phố"
                  placeholder="TP. Hồ Chí Minh"
                  value={venueForm.city}
                  onChange={(e) =>
                    setVenueForm((prev) => ({ ...prev, city: e.target.value }))
                  }
                  required
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="venue-open-time"
                    className="text-sm font-semibold text-foreground"
                  >
                    Giờ mở cửa
                  </label>
                  <select
                    id="venue-open-time"
                    value={venueForm.openTime}
                    onChange={(e) =>
                      setVenueForm((prev) => ({
                        ...prev,
                        openTime: e.target.value,
                      }))
                    }
                    className="min-h-[44px] rounded-xl border border-border bg-card px-3.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    {OPEN_TIME_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="venue-close-time"
                    className="text-sm font-semibold text-foreground"
                  >
                    Giờ đóng cửa
                  </label>
                  <select
                    id="venue-close-time"
                    value={venueForm.closeTime}
                    onChange={(e) =>
                      setVenueForm((prev) => ({
                        ...prev,
                        closeTime: e.target.value,
                      }))
                    }
                    className="min-h-[44px] rounded-xl border border-border bg-card px-3.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    {CLOSE_TIME_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>

                <Input
                  label="Thời gian giữ chỗ (phút)"
                  type="number"
                  min={1}
                  max={60}
                  value={venueForm.holdMinutes}
                  onChange={(e) =>
                    setVenueForm((prev) => ({
                      ...prev,
                      holdMinutes: e.target.value,
                    }))
                  }
                  required
                />
              </div>

              <Input
                label="Mô tả cụm sân (tùy chọn)"
                placeholder="Bãi đỗ xe rộng, ánh sáng chuẩn thi đấu, có cho thuê vợt..."
                value={venueForm.description}
                onChange={(e) =>
                  setVenueForm((prev) => ({
                    ...prev,
                    description: e.target.value,
                  }))
                }
              />

              <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowCreateVenue(false)}
                >
                  Hủy
                </Button>
                <Button
                  type="submit"
                  variant="accent"
                  isLoading={createVenueMutation.isPending}
                >
                  <CheckCircle size={18} weight="bold" />
                  <span>Tạo cụm sân</span>
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {/* Owned Venues List */}
      {venuesQuery.isLoading ? (
        <div className="flex flex-col gap-4">
          <Skeleton className="h-48 w-full rounded-2xl" />
          <Skeleton className="h-48 w-full rounded-2xl" />
        </div>
      ) : venuesQuery.isError ? (
        <Card className="border-destructive/40 p-6 text-center">
          <p className="text-sm font-semibold text-foreground">
            Không thể tải danh sách cụm sân của bạn.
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
          <div className="mx-auto flex max-w-md flex-col items-center gap-3">
            <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
              <Storefront size={24} weight="bold" />
            </span>
            <h2 className="font-heading text-xl font-bold text-foreground">
              Bạn chưa có cụm sân nào
            </h2>
            <p className="text-sm text-muted-foreground">
              Tạo cụm sân đầu tiên để cấu hình sân con, bảng giá theo khung giờ và nhận đặt sân trực tuyến.
            </p>
            <Button variant="primary" onClick={() => setShowCreateVenue(true)}>
              <Plus size={18} weight="bold" />
              <span>Tạo cụm sân ngay</span>
            </Button>
          </div>
        </Card>
      ) : (
        <div className="flex flex-col gap-4">
          {venues.map((venue) => {
            const statusMeta = getVenueStatusMeta(venue.status);
            const isExpanded = Boolean(expandedVenueIds[venue.id]);
            const draft = getCourtDraft(venue.id);

            return (
              <Card key={venue.id} className="overflow-hidden">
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
                            {venue.openTime} – {venue.closeTime} (Giữ chỗ{' '}
                            {venue.holdMinutes} phút)
                          </span>
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/owner/pricing?venueId=${encodeURIComponent(venue.id)}`}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 text-sm font-semibold text-foreground transition-colors hover:bg-muted"
                      >
                        <CurrencyCircleDollar size={18} weight="bold" />
                        <span>Bảng giá</span>
                      </Link>
                      <Button
                        variant={isExpanded ? 'secondary' : 'outline'}
                        size="sm"
                        onClick={() => toggleExpanded(venue.id)}
                      >
                        <Racquet size={16} weight="bold" />
                        <span>Sân con ({venue.courts.length})</span>
                        {isExpanded ? (
                          <CaretUp size={16} weight="bold" />
                        ) : (
                          <CaretDown size={16} weight="bold" />
                        )}
                      </Button>
                    </div>
                  </div>

                  {/* Readiness Pills */}
                  <div className="flex flex-wrap gap-2 border-t border-border pt-3">
                    <Badge
                      variant={
                        venue.activeCourtsCount >= 1 ? 'available' : 'destructive'
                      }
                    >
                      {venue.activeCourtsCount >= 1 ? (
                        <CheckCircle size={13} weight="fill" />
                      ) : (
                        <XCircle size={13} weight="fill" />
                      )}
                      <span>
                        {venue.activeCourtsCount} sân hoạt động (cần ≥ 1)
                      </span>
                    </Badge>

                    <Badge
                      variant={
                        venue.hasWeekdayPricingCoverage
                          ? 'available'
                          : 'held'
                      }
                    >
                      {venue.hasWeekdayPricingCoverage ? (
                        <CheckCircle size={13} weight="fill" />
                      ) : (
                        <Warning size={13} weight="fill" />
                      )}
                      <span>
                        Giá T2–T6:{' '}
                        {venue.hasWeekdayPricingCoverage
                          ? 'Phủ kín 100%'
                          : 'Chưa đủ 100%'}
                      </span>
                    </Badge>

                    <Badge
                      variant={
                        venue.hasWeekendPricingCoverage
                          ? 'available'
                          : 'held'
                      }
                    >
                      {venue.hasWeekendPricingCoverage ? (
                        <CheckCircle size={13} weight="fill" />
                      ) : (
                        <Warning size={13} weight="fill" />
                      )}
                      <span>
                        Giá Cuối tuần:{' '}
                        {venue.hasWeekendPricingCoverage
                          ? 'Phủ kín 100%'
                          : 'Chưa đủ 100%'}
                      </span>
                    </Badge>
                  </div>

                  {/* Expandable Courts Manager */}
                  {isExpanded ? (
                    <div className="flex flex-col gap-4 rounded-2xl border border-border bg-muted/40 p-4">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                        <div className="flex-1">
                          <Input
                            label="Thêm sân con mới"
                            placeholder="Ví dụ: Sân 1 - Trong nhà"
                            value={draft.name}
                            onChange={(e) =>
                              setCourtDrafts((prev) => ({
                                ...prev,
                                [venue.id]: {
                                  ...draft,
                                  name: e.target.value,
                                },
                              }))
                            }
                          />
                        </div>

                        <div className="flex flex-col gap-1.5 sm:w-44">
                          <label
                            htmlFor={`court-surface-${venue.id}`}
                            className="text-sm font-semibold text-foreground"
                          >
                            Mặt sân
                          </label>
                          <select
                            id={`court-surface-${venue.id}`}
                            value={draft.surfaceType}
                            onChange={(e) =>
                              setCourtDrafts((prev) => ({
                                ...prev,
                                [venue.id]: {
                                  ...draft,
                                  surfaceType: e.target
                                    .value as SurfaceTypeValue,
                                },
                              }))
                            }
                            className="min-h-[44px] rounded-xl border border-border bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                          >
                            <option value="INDOOR">Trong nhà</option>
                            <option value="COVERED">Có mái che</option>
                            <option value="OUTDOOR">Ngoài trời</option>
                          </select>
                        </div>

                        <Button
                          variant="accent"
                          isLoading={
                            createCourtMutation.isPending &&
                            createCourtMutation.variables?.venueId === venue.id
                          }
                          onClick={() => {
                            if (!draft.name.trim()) {
                              pushToast({
                                type: 'error',
                                title: 'Thiếu tên sân con',
                                description: 'Vui lòng nhập tên sân trước khi thêm.',
                              });
                              return;
                            }
                            createCourtMutation.mutate({
                              venueId: venue.id,
                              name: draft.name.trim(),
                              surfaceType: draft.surfaceType,
                              displayOrder: venue.courts.length + 1,
                            });
                          }}
                        >
                          <Plus size={18} weight="bold" />
                          <span>Thêm sân</span>
                        </Button>
                      </div>

                      {venue.courts.length === 0 ? (
                        <p className="rounded-xl border border-dashed border-border bg-card p-4 text-center text-xs text-muted-foreground">
                          Chưa có sân con nào trong cụm sân này. Hãy thêm ít nhất 1 sân hoạt động.
                        </p>
                      ) : (
                        <div className="grid gap-2.5 sm:grid-cols-2">
                          {venue.courts.map((court) => {
                            const isToggling =
                              toggleCourtMutation.isPending &&
                              toggleCourtMutation.variables?.courtId ===
                                court.id;

                            return (
                              <div
                                key={court.id}
                                className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-3.5 py-3"
                              >
                                <div className="min-w-0">
                                  <p className="truncate font-semibold text-foreground">
                                    {court.name}
                                  </p>
                                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                    <Badge variant="outline">
                                      {getSurfaceLabel(court.surfaceType)}
                                    </Badge>
                                    <Badge
                                      variant={
                                        court.isActive ? 'available' : 'booked'
                                      }
                                    >
                                      {court.isActive
                                        ? 'Đang hoạt động'
                                        : 'Tạm ngưng'}
                                    </Badge>
                                  </div>
                                </div>

                                <Button
                                  variant={
                                    court.isActive ? 'outline' : 'accent'
                                  }
                                  size="sm"
                                  isLoading={isToggling}
                                  onClick={() =>
                                    toggleCourtMutation.mutate({
                                      venueId: venue.id,
                                      venueName: venue.name,
                                      courtId: court.id,
                                      courtName: court.name,
                                      isActive: !court.isActive,
                                    })
                                  }
                                >
                                  {court.isActive ? (
                                    <>
                                      <PauseCircle size={16} weight="bold" />
                                      <span>Tạm ngưng</span>
                                    </>
                                  ) : (
                                    <>
                                      <PlayCircle size={16} weight="bold" />
                                      <span>Mở lại</span>
                                    </>
                                  )}
                                </Button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
