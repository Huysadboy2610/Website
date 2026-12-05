'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  CalendarCheck,
  CaretDown,
  CaretUp,
  Check,
  CheckCircle,
  Clock,
  Copy,
  Lightning,
  MapPin,
  QrCode,
  ShieldWarning,
  Tag,
  WarningCircle,
  XCircle,
} from '@phosphor-icons/react';
import { formatVnd } from '@pickleslot/shared';
import { CountdownTimer, computeRemainingSeconds } from '@/components/booking/countdown-timer';
import { AppShell } from '@/components/layout/app-shell';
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
import {
  formatBookingDateTimeRange,
  getSurfaceLabel,
  type MockPaymentDetail,
  type SimulateDuplicateResponse,
  type SimulateOutcomeValue,
  type SimulateWebhookAttempt,
} from '@/lib/booking-types';
import { cn } from '@/lib/cn';

const QR_MATRIX_SIZE = 21;

function isFinderPatternCell(row: number, col: number): boolean {
  const inTopLeft = row < 7 && col < 7;
  const inTopRight = row < 7 && col >= QR_MATRIX_SIZE - 7;
  const inBottomLeft = row >= QR_MATRIX_SIZE - 7 && col < 7;

  if (!inTopLeft && !inTopRight && !inBottomLeft) {
    return false;
  }

  const localRow = row >= QR_MATRIX_SIZE - 7 ? row - (QR_MATRIX_SIZE - 7) : row;
  const localCol = col >= QR_MATRIX_SIZE - 7 ? col - (QR_MATRIX_SIZE - 7) : col;

  if (localRow === 0 || localRow === 6 || localCol === 0 || localCol === 6) {
    return true;
  }
  if (localRow >= 2 && localRow <= 4 && localCol >= 2 && localCol <= 4) {
    return true;
  }
  return false;
}

function isQrDarkCell(row: number, col: number, seed: string): boolean {
  if (row >= 8 && row <= 12 && col >= 8 && col <= 12) {
    return false;
  }
  if (isFinderPatternCell(row, col)) {
    return true;
  }
  const inFinderMargin =
    (row < 8 && col < 8) ||
    (row < 8 && col >= QR_MATRIX_SIZE - 8) ||
    (row >= QR_MATRIX_SIZE - 8 && col < 8);
  if (inFinderMargin) {
    return false;
  }

  let hash = 2166136261;
  const input = `${seed}:${row}:${col}`;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 10 < 5;
}

function MockVietQrSvg({ paymentCode }: { paymentCode: string }) {
  const cells: Array<{ x: number; y: number }> = [];

  for (let r = 0; r < QR_MATRIX_SIZE; r += 1) {
    for (let c = 0; c < QR_MATRIX_SIZE; c += 1) {
      if (isQrDarkCell(r, c, paymentCode)) {
        cells.push({ x: c, y: r });
      }
    }
  }

  return (
    <div className="inline-flex flex-col items-center rounded-2xl border border-border bg-white p-4 shadow-soft">
      <div className="mb-2 flex items-center gap-1.5 text-xs font-bold tracking-wide text-[#0369A1]">
        <QrCode size={16} weight="bold" aria-hidden="true" />
        <span>VIETQR • PICKLESLOT DEMO</span>
      </div>
      <svg
        viewBox={`-1 -1 ${QR_MATRIX_SIZE + 2} ${QR_MATRIX_SIZE + 2}`}
        className="h-44 w-44 sm:h-48 sm:w-48"
        role="img"
        aria-label={`Mã QR giả lập cho giao dịch ${paymentCode}`}
      >
        <rect
          x={-1}
          y={-1}
          width={QR_MATRIX_SIZE + 2}
          height={QR_MATRIX_SIZE + 2}
          rx={1}
          fill="#FFFFFF"
        />
        {cells.map((cell) => (
          <rect
            key={`${cell.x}-${cell.y}`}
            x={cell.x + 0.08}
            y={cell.y + 0.08}
            width={0.84}
            height={0.84}
            rx={0.18}
            fill="#0F172A"
          />
        ))}
        <rect
          x={8.2}
          y={8.2}
          width={4.6}
          height={4.6}
          rx={0.9}
          fill="#059669"
        />
        <path
          d="M9.6 10.6L10.3 11.3L11.7 9.7"
          stroke="#FFFFFF"
          strokeWidth={0.55}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      </svg>
      <p className="mt-2 font-mono text-xs font-semibold text-[#334155]">
        {paymentCode}
      </p>
    </div>
  );
}

function isDuplicateResponse(
  value: SimulateWebhookAttempt | SimulateDuplicateResponse | null,
): value is SimulateDuplicateResponse {
  return (
    value !== null &&
    'outcome' in value &&
    value.outcome === 'DUPLICATE_X3' &&
    Array.isArray(value.attempts)
  );
}

export default function MockPaymentGatewayPage() {
  const params = useParams<{ paymentCode: string }>();
  const rawCode = Array.isArray(params?.paymentCode)
    ? params.paymentCode[0]
    : params?.paymentCode ?? '';
  const paymentCode = decodeURIComponent(rawCode).trim();

  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  const [copiedCode, setCopiedCode] = React.useState(false);
  const [isCountdownExpired, setIsCountdownExpired] = React.useState(false);
  const [activeSimulation, setActiveSimulation] = React.useState<
    SimulateOutcomeValue | 'LATE_SUCCEEDED' | null
  >(null);
  const [simulationResult, setSimulationResult] = React.useState<
    SimulateWebhookAttempt | SimulateDuplicateResponse | null
  >(null);
  const [showRawJson, setShowRawJson] = React.useState(true);
  const [isLateDemoOpen, setIsLateDemoOpen] = React.useState(true);

  const paymentQuery = useQuery({
    queryKey: ['mock-payment', paymentCode],
    queryFn: () =>
      apiFetch<MockPaymentDetail>(
        `/api/mock-payments/${encodeURIComponent(paymentCode)}`,
      ),
    enabled: paymentCode.length > 0,
    refetchOnWindowFocus: true,
  });

  const data = paymentQuery.data;

  React.useEffect(() => {
    if (!data) {
      return;
    }
    const serverRemaining = computeRemainingSeconds(
      data.expiresAt,
      Date.parse(data.now),
    );
    const localRemaining = computeRemainingSeconds(data.expiresAt, Date.now());
    if (
      data.booking.status === 'EXPIRED' ||
      (data.booking.status === 'PENDING_PAYMENT' &&
        (serverRemaining <= 0 || localRemaining <= 0))
    ) {
      setIsCountdownExpired(true);
    } else if (data.booking.status === 'PENDING_PAYMENT') {
      setIsCountdownExpired(false);
    }
  }, [data]);

  async function handleCopyPaymentCode(): Promise<void> {
    if (!data) {
      return;
    }
    try {
      await navigator.clipboard.writeText(data.paymentCode);
      setCopiedCode(true);
      pushToast({
        type: 'info',
        title: 'Đã sao chép mã chuyển khoản',
        description: data.paymentCode,
      });
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      pushToast({
        type: 'warning',
        title: 'Không thể sao chép tự động',
        description: `Vui lòng sao chép thủ công: ${data.paymentCode}`,
      });
    }
  }

  async function handleSimulate(
    outcome: SimulateOutcomeValue,
    mode: SimulateOutcomeValue | 'LATE_SUCCEEDED' = outcome,
  ): Promise<void> {
    if (!data) {
      return;
    }
    setActiveSimulation(mode);
    try {
      const response = await apiFetch<
        SimulateWebhookAttempt | SimulateDuplicateResponse
      >(`/api/mock-payments/${encodeURIComponent(data.paymentCode)}/simulate`, {
        method: 'POST',
        body: { outcome },
      });

      setSimulationResult(response);
      setShowRawJson(true);

      await queryClient.invalidateQueries({
        queryKey: ['mock-payment', paymentCode],
      });
      await queryClient.invalidateQueries({
        queryKey: ['my-bookings'],
      });

      if (isDuplicateResponse(response)) {
        pushToast({
          type: 'success',
          title: 'Đã giả lập 3 webhook đồng thời',
          description:
            'Hệ thống xử lý duy nhất 1 lần và bỏ qua an toàn 2 lần trùng lặp.',
        });
        return;
      }

      if (response.resultStatus === 'CONFIRMED') {
        pushToast({
          type: 'success',
          title: 'Thanh toán thành công',
          description: `Đơn ${data.booking.code} đã được xác nhận.`,
        });
      } else if (response.resultStatus === 'CANCELLED_PAYMENT_FAILED') {
        pushToast({
          type: 'warning',
          title: 'Thanh toán thất bại',
          description: 'Khung giờ đã được hủy giữ chỗ và giải phóng realtime.',
        });
      } else if (response.resultStatus === 'LATE_PAYMENT_NEEDS_REFUND') {
        pushToast({
          type: 'warning',
          title: 'Ghi nhận thanh toán muộn',
          description:
            'Đơn đã hết hạn nên hệ thống từ chối ghi đè và chuyển sang chờ hoàn tiền.',
        });
      } else {
        pushToast({
          type: 'info',
          title: 'Đã xử lý webhook giả lập',
          description: `Trạng thái: ${response.resultStatus ?? 'Hoàn tất'}`,
        });
      }
    } catch (error) {
      const message =
        error instanceof ApiError
          ? error.message
          : 'Không thể gửi webhook giả lập. Vui lòng thử lại.';
      pushToast({
        type: 'error',
        title: 'Lỗi giả lập thanh toán',
        description: message,
      });
    } finally {
      setActiveSimulation(null);
    }
  }

  const isPending = data?.booking.status === 'PENDING_PAYMENT';
  const isExpiredState =
    data?.booking.status === 'EXPIRED' ||
    (isPending && isCountdownExpired);
  const canPayNormally = Boolean(data && isPending && !isCountdownExpired);
  const isLatePaymentState =
    data?.status === 'LATE_PAYMENT_NEEDS_REFUND' ||
    (!isDuplicateResponse(simulationResult) &&
      simulationResult?.resultStatus === 'LATE_PAYMENT_NEEDS_REFUND');

  const dateTimeInfo = data
    ? formatBookingDateTimeRange(
        data.booking.startTime,
        data.booking.endTime,
        data.venue.timezone || 'Asia/Ho_Chi_Minh',
      )
    : null;

  return (
    <AppShell>
      <div className="mx-auto flex max-w-4xl flex-col gap-5 pb-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            href={data ? `/venues/${data.venue.slug}` : '/'}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border bg-card px-3.5 text-sm font-semibold text-foreground transition-colors hover:bg-muted"
          >
            <ArrowLeft size={17} weight="bold" aria-hidden="true" />
            <span>
              {data ? `Quay lại ${data.venue.name}` : 'Về trang khám phá'}
            </span>
          </Link>

          <Link
            href="/my-bookings"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border bg-card px-3.5 text-sm font-semibold text-foreground transition-colors hover:bg-muted"
          >
            <CalendarCheck size={17} weight="bold" aria-hidden="true" />
            <span>Đặt chỗ của tôi</span>
          </Link>
        </div>

        {paymentQuery.isLoading ? (
          <Card className="p-6">
            <div className="flex flex-col gap-4">
              <Skeleton className="h-8 w-64 rounded-xl" />
              <div className="grid gap-6 md:grid-cols-12">
                <Skeleton className="h-72 rounded-2xl md:col-span-5" />
                <Skeleton className="h-72 rounded-2xl md:col-span-7" />
              </div>
            </div>
          </Card>
        ) : paymentQuery.isError || !data ? (
          <Card className="border-destructive/40 p-8 text-center">
            <div className="mx-auto flex max-w-md flex-col items-center gap-3">
              <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-destructive/15 text-[#B91C1C] dark:text-[#FCA5A5]">
                <WarningCircle size={26} weight="fill" aria-hidden="true" />
              </span>
              <h1 className="font-heading text-2xl font-bold text-foreground">
                Không tìm thấy giao dịch thanh toán
              </h1>
              <p className="text-sm text-muted-foreground">
                Mã thanh toán{' '}
                <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
                  {paymentCode || 'không xác định'}
                </code>{' '}
                không tồn tại hoặc không hợp lệ.
              </p>
              <Link
                href="/"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-primary-hover px-5 text-sm font-semibold text-primary-foreground dark:bg-primary"
              >
                Khám phá cụm sân
              </Link>
            </div>
          </Card>
        ) : (
          <Card className="overflow-hidden border-border/90">
            <CardHeader className="border-b border-border bg-muted/45">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary-hover text-primary-foreground shadow-soft dark:bg-primary">
                    <QrCode size={22} weight="bold" aria-hidden="true" />
                  </span>
                  <div>
                    <CardTitle className="text-xl sm:text-2xl">
                      PickleSlot Mock VietQR Gateway
                    </CardTitle>
                    <CardDescription>
                      Cổng giả lập thanh toán VietQR &amp; kiểm thử Webhook HMAC-SHA256
                    </CardDescription>
                  </div>
                </div>

                {data.booking.status === 'PENDING_PAYMENT' ? (
                  <CountdownTimer
                    expiresAt={data.expiresAt}
                    onExpired={() => {
                      setIsCountdownExpired(true);
                      void paymentQuery.refetch();
                    }}
                  />
                ) : data.booking.status === 'CONFIRMED' ? (
                  <Badge variant="available" className="px-3 py-1 text-xs">
                    <CheckCircle size={15} weight="fill" aria-hidden="true" />
                    <span>Đã xác nhận</span>
                  </Badge>
                ) : data.booking.status === 'EXPIRED' ? (
                  <Badge variant="destructive" className="px-3 py-1 text-xs">
                    <WarningCircle size={15} weight="fill" aria-hidden="true" />
                    <span>Hết thời gian giữ chỗ</span>
                  </Badge>
                ) : (
                  <Badge variant="booked" className="px-3 py-1 text-xs">
                    <XCircle size={15} weight="fill" aria-hidden="true" />
                    <span>Đã hủy</span>
                  </Badge>
                )}
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-muted-foreground">
                  Mã giao dịch:
                </span>
                <code className="rounded-lg border border-border bg-card px-2.5 py-1 font-mono text-xs font-bold text-foreground">
                  {data.paymentCode}
                </code>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleCopyPaymentCode()}
                  aria-label="Sao chép mã thanh toán"
                  className="px-3"
                >
                  {copiedCode ? (
                    <Check size={16} weight="bold" aria-hidden="true" />
                  ) : (
                    <Copy size={16} weight="bold" aria-hidden="true" />
                  )}
                  <span>{copiedCode ? 'Đã sao chép' : 'Sao chép'}</span>
                </Button>
                <span className="text-xs text-muted-foreground sm:ml-auto">
                  Mã đơn:{' '}
                  <strong className="font-mono text-foreground">
                    {data.booking.code}
                  </strong>
                </span>
              </div>
            </CardHeader>

            <CardContent className="flex flex-col gap-6 pt-6">
              {/* Terminal / Status Banners */}
              {data.booking.status === 'CONFIRMED' ? (
                <div
                  role="status"
                  className="flex flex-col gap-3 rounded-2xl border border-accent/40 bg-accent/10 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-start gap-3">
                    <CheckCircle
                      size={24}
                      weight="fill"
                      aria-hidden="true"
                      className="mt-0.5 shrink-0 text-accent-hover dark:text-accent"
                    />
                    <div>
                      <p className="font-heading text-lg font-bold text-foreground">
                        Thanh toán thành công — Đã xác nhận giữ sân!
                      </p>
                      <p className="mt-0.5 text-sm text-muted-foreground">
                        Đơn <strong className="font-mono text-foreground">{data.booking.code}</strong>{' '}
                        đã được ghi nhận và khóa lịch thành công.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Link
                      href="/my-bookings"
                      className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-accent-hover px-4 text-sm font-semibold text-accent-foreground shadow-soft transition-all hover:brightness-95 dark:bg-accent"
                    >
                      <CalendarCheck size={18} weight="bold" aria-hidden="true" />
                      <span>Xem đặt chỗ của tôi</span>
                    </Link>
                    <Link
                      href={`/venues/${data.venue.slug}`}
                      className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-semibold text-foreground transition-colors hover:bg-muted"
                    >
                      <span>Về cụm sân</span>
                    </Link>
                  </div>
                </div>
              ) : null}

              {isLatePaymentState ? (
                <div
                  role="alert"
                  className="flex flex-col gap-3 rounded-2xl border border-held/50 bg-held/15 p-4"
                >
                  <div className="flex items-start gap-3">
                    <ShieldWarning
                      size={24}
                      weight="fill"
                      aria-hidden="true"
                      className="mt-0.5 shrink-0 text-[#92400E] dark:text-[#FBBF24]"
                    />
                    <div>
                      <p className="font-heading text-lg font-bold text-[#92400E] dark:text-[#FBBF24]">
                        Thanh toán muộn — Từ chối ghi đè &amp; Đánh dấu chờ hoàn tiền
                      </p>
                      <p className="mt-1 text-sm leading-relaxed text-foreground">
                        Webhook thanh toán thành công gửi đến sau khi đơn giữ chỗ đã hết hạn.
                        Hệ thống <strong>từ chối xác nhận đặt sân</strong> để tránh trùng lịch
                        (double-booking) với người chơi khác, đồng thời ghi nhận giao dịch ở trạng
                        thái <code className="rounded bg-card px-1.5 py-0.5 font-mono text-xs font-semibold">LATE_PAYMENT_NEEDS_REFUND</code> để
                        Admin đối soát và hoàn tiền.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Link
                      href="/my-bookings"
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-primary-hover px-4 text-sm font-semibold text-primary-foreground dark:bg-primary"
                    >
                      <span>Xem trạng thái trong Đặt chỗ của tôi</span>
                    </Link>
                    <Link
                      href={`/venues/${data.venue.slug}`}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-semibold text-foreground hover:bg-muted"
                    >
                      <span>Đặt lại khung giờ khác</span>
                    </Link>
                  </div>
                </div>
              ) : data.status === 'REFUNDED' ? (
                <div
                  role="status"
                  className="flex flex-col gap-3 rounded-2xl border border-primary/40 bg-primary/10 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-start gap-3">
                    <CheckCircle
                      size={22}
                      weight="fill"
                      aria-hidden="true"
                      className="mt-0.5 shrink-0 text-primary-hover dark:text-primary"
                    />
                    <div>
                      <p className="font-heading text-lg font-bold text-foreground">
                        Giao dịch đã được hoàn tiền
                      </p>
                      <p className="mt-0.5 text-sm text-muted-foreground">
                        Số tiền {formatVnd(data.amountVnd)} đã được đánh dấu hoàn trả.
                      </p>
                    </div>
                  </div>
                  <Link
                    href="/my-bookings"
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-primary-hover px-4 text-sm font-semibold text-primary-foreground dark:bg-primary"
                  >
                    <span>Xem đặt chỗ của tôi</span>
                  </Link>
                </div>
              ) : data.booking.status === 'CANCELLED' ? (
                <div
                  role="status"
                  className="flex flex-col gap-3 rounded-2xl border border-destructive/40 bg-destructive/10 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-start gap-3">
                    <XCircle
                      size={24}
                      weight="fill"
                      aria-hidden="true"
                      className="mt-0.5 shrink-0 text-[#B91C1C] dark:text-[#FCA5A5]"
                    />
                    <div>
                      <p className="font-heading text-lg font-bold text-[#B91C1C] dark:text-[#FCA5A5]">
                        Đơn đặt sân đã bị hủy
                      </p>
                      <p className="mt-0.5 text-sm text-foreground">
                        {data.booking.cancelReason === 'PAYMENT_FAILED'
                          ? 'Thanh toán thất bại — Khung giờ đã được tự động giải phóng cho người chơi khác.'
                          : 'Đơn giữ chỗ đã được hủy và giải phóng khung giờ.'}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Link
                      href={`/venues/${data.venue.slug}`}
                      className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-primary-hover px-4 text-sm font-semibold text-primary-foreground dark:bg-primary"
                    >
                      <span>Chọn khung giờ khác</span>
                    </Link>
                    <Link
                      href="/my-bookings"
                      className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-semibold text-foreground hover:bg-muted"
                    >
                      <span>Đặt chỗ của tôi</span>
                    </Link>
                  </div>
                </div>
              ) : isExpiredState ? (
                <div
                  role="alert"
                  className="flex flex-col gap-3 rounded-2xl border border-destructive/45 bg-destructive/10 p-4"
                >
                  <div className="flex items-start gap-3">
                    <WarningCircle
                      size={24}
                      weight="fill"
                      aria-hidden="true"
                      className="mt-0.5 shrink-0 text-[#B91C1C] dark:text-[#FCA5A5]"
                    />
                    <div>
                      <p className="font-heading text-lg font-bold text-[#B91C1C] dark:text-[#FCA5A5]">
                        Hết thời gian giữ chỗ — Sân đã được tự động giải phóng
                      </p>
                      <p className="mt-0.5 text-sm text-foreground">
                        Khung giờ này đã quay về trạng thái trống trên lịch sân. Vui lòng tạo đơn
                        đặt mới nếu bạn vẫn muốn chơi khung giờ này.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Link
                      href={`/venues/${data.venue.slug}`}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-primary-hover px-4 text-sm font-semibold text-primary-foreground dark:bg-primary"
                    >
                      <span>Đặt lại tại {data.venue.name}</span>
                    </Link>
                    <Link
                      href="/my-bookings"
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-semibold text-foreground hover:bg-muted"
                    >
                      <span>Đặt chỗ của tôi</span>
                    </Link>
                  </div>
                </div>
              ) : null}

              {/* Main 2-column VietQR + Booking Summary */}
              <div className="grid gap-6 md:grid-cols-12 md:items-start">
                <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-muted/45 p-5 md:col-span-5">
                  <MockVietQrSvg paymentCode={data.paymentCode} />
                  <div className="w-full rounded-xl border border-border bg-card p-3.5 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">Số tiền</span>
                      <span className="font-heading text-lg font-bold text-primary-hover dark:text-primary">
                        {formatVnd(data.amountVnd)}
                      </span>
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2 border-t border-border pt-2">
                      <span className="text-muted-foreground">Nội dung CK</span>
                      <span className="font-mono text-xs font-bold text-foreground">
                        {data.paymentCode}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col gap-4 md:col-span-7">
                  <div className="rounded-2xl border border-border bg-card p-4 sm:p-5">
                    <h2 className="font-heading text-lg font-bold text-foreground">
                      Thông tin giữ chỗ sân
                    </h2>

                    <dl className="mt-3 flex flex-col gap-2.5 text-sm">
                      <div className="flex items-start justify-between gap-3">
                        <dt className="flex items-center gap-1.5 text-muted-foreground">
                          <MapPin size={16} weight="bold" aria-hidden="true" />
                          <span>Cụm sân</span>
                        </dt>
                        <dd className="text-right font-semibold text-foreground">
                          {data.venue.name}
                          <span className="block text-xs font-normal text-muted-foreground">
                            {data.venue.district}, {data.venue.city}
                          </span>
                        </dd>
                      </div>

                      <div className="flex items-center justify-between gap-3">
                        <dt className="text-muted-foreground">Sân</dt>
                        <dd className="font-semibold text-foreground">
                          {data.court.name} ({getSurfaceLabel(data.court.surfaceType)})
                        </dd>
                      </div>

                      <div className="flex items-start justify-between gap-3">
                        <dt className="flex items-center gap-1.5 text-muted-foreground">
                          <Clock size={16} weight="bold" aria-hidden="true" />
                          <span>Khung giờ</span>
                        </dt>
                        <dd className="text-right font-semibold text-foreground">
                          <span>{dateTimeInfo?.timeRangeLabel}</span>
                          <span className="block text-xs font-normal text-muted-foreground">
                            {dateTimeInfo?.dateLabel} (GMT+7)
                          </span>
                        </dd>
                      </div>
                    </dl>
                  </div>

                  {/* Price Breakdown */}
                  <div className="rounded-2xl border border-border bg-card p-4 sm:p-5">
                    <h2 className="font-heading text-lg font-bold text-foreground">
                      Chi tiết thanh toán
                    </h2>
                    <div className="mt-3 flex flex-col gap-2.5 text-sm">
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">Tạm tính</span>
                        <span className="font-semibold text-foreground">
                          {formatVnd(data.booking.subtotalPriceVnd)}
                        </span>
                      </div>

                      {data.booking.discountAmountVnd > 0 ? (
                        <div className="flex items-start justify-between gap-3">
                          <span className="flex flex-wrap items-center gap-1.5 text-accent-hover dark:text-accent">
                            <Tag size={15} weight="fill" aria-hidden="true" />
                            <span>
                              Khuyến mãi
                              {data.promotion
                                ? ` (${data.promotion.code ?? data.promotion.name})`
                                : ''}
                            </span>
                          </span>
                          <span className="shrink-0 font-semibold text-accent-hover dark:text-accent">
                            -{formatVnd(data.booking.discountAmountVnd)}
                          </span>
                        </div>
                      ) : null}

                      <div className="flex items-center justify-between border-t border-border pt-3">
                        <span className="font-semibold text-foreground">
                          Tổng thanh toán
                        </span>
                        <span className="font-heading text-2xl font-bold text-foreground">
                          {formatVnd(data.booking.totalPriceVnd)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* 3 Primary Demo Action Buttons when active */}
              {canPayNormally ? (
                <section
                  aria-label="Hành động giả lập thanh toán"
                  className="rounded-2xl border border-border bg-muted/45 p-4 sm:p-5"
                >
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="font-heading text-lg font-bold text-foreground">
                        Bảng điều khiển giả lập Webhook VietQR
                      </h2>
                      <p className="text-xs text-muted-foreground">
                        Mỗi nút gửi webhook ký HMAC-SHA256 thật tới máy chủ PickleSlot.
                      </p>
                    </div>
                    <Badge variant="primary">
                      <Lightning size={12} weight="fill" aria-hidden="true" />
                      <span>HMAC-SHA256</span>
                    </Badge>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    <Button
                      type="button"
                      variant="accent"
                      size="lg"
                      isLoading={activeSimulation === 'SUCCEEDED'}
                      disabled={activeSimulation !== null}
                      onClick={() => void handleSimulate('SUCCEEDED')}
                      className="w-full"
                    >
                      <CheckCircle size={20} weight="bold" aria-hidden="true" />
                      <span>Thanh toán thành công</span>
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      size="lg"
                      isLoading={activeSimulation === 'FAILED'}
                      disabled={activeSimulation !== null}
                      onClick={() => void handleSimulate('FAILED')}
                      className="w-full border-destructive/50 text-[#B91C1C] hover:bg-destructive/10 dark:text-[#FCA5A5]"
                    >
                      <XCircle size={20} weight="bold" aria-hidden="true" />
                      <span>Thanh toán thất bại</span>
                    </Button>

                    <Button
                      type="button"
                      variant="primary"
                      size="lg"
                      isLoading={activeSimulation === 'DUPLICATE_X3'}
                      disabled={activeSimulation !== null}
                      onClick={() => void handleSimulate('DUPLICATE_X3')}
                      className="w-full sm:col-span-2 lg:col-span-1"
                    >
                      <Lightning size={20} weight="bold" aria-hidden="true" />
                      <span>Demo: Gửi trùng Webhook x3 đồng thời</span>
                    </Button>
                  </div>
                </section>
              ) : null}

              {/* Expired / Late-Payment Capstone Defense Mode */}
              {isExpiredState && !isLatePaymentState ? (
                <section
                  aria-label="Chế độ bảo vệ đồ án - Thanh toán muộn"
                  className="rounded-2xl border border-held/45 bg-held/10 p-4 sm:p-5"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-start gap-2.5">
                      <ShieldWarning
                        size={22}
                        weight="fill"
                        aria-hidden="true"
                        className="mt-0.5 shrink-0 text-[#92400E] dark:text-[#FBBF24]"
                      />
                      <div>
                        <p className="font-heading text-base font-bold text-[#92400E] dark:text-[#FBBF24]">
                          Chế độ bảo vệ: Kiểm thử tranh chấp thanh toán muộn (Late Webhook Race)
                        </p>
                        <p className="mt-0.5 text-xs text-foreground/85">
                          Chứng minh hệ thống không xác nhận nhầm đơn đã hết hạn để tránh double-booking.
                        </p>
                      </div>
                    </div>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setIsLateDemoOpen((prev) => !prev)}
                      className="shrink-0"
                    >
                      <span>{isLateDemoOpen ? 'Thu gọn' : 'Mở chế độ demo'}</span>
                      {isLateDemoOpen ? (
                        <CaretUp size={16} weight="bold" aria-hidden="true" />
                      ) : (
                        <CaretDown size={16} weight="bold" aria-hidden="true" />
                      )}
                    </Button>
                  </div>

                  <div className={cn('mt-3', isLateDemoOpen ? 'block' : 'hidden')}>
                    <Button
                      type="button"
                      variant="outline"
                      size="lg"
                      isLoading={activeSimulation === 'LATE_SUCCEEDED'}
                      disabled={activeSimulation !== null}
                      onClick={() =>
                        void handleSimulate('SUCCEEDED', 'LATE_SUCCEEDED')
                      }
                      className="w-full border-held/60 bg-card text-[#92400E] hover:bg-held/15 dark:text-[#FBBF24]"
                    >
                      <WarningCircle size={20} weight="bold" aria-hidden="true" />
                      <span>
                        Demo bảo vệ: Giả lập Webhook thanh toán muộn (sau khi hết hạn)
                      </span>
                    </Button>
                  </div>
                </section>
              ) : null}

              {/* Live Webhook Simulation Response Panel (especially for DUPLICATE_X3 & Late Payment) */}
              {simulationResult ? (
                <section
                  aria-label="Kết quả phản hồi Webhook"
                  className="rounded-2xl border border-border bg-card p-4 sm:p-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Lightning
                        size={18}
                        weight="fill"
                        aria-hidden="true"
                        className="text-primary-hover dark:text-primary"
                      />
                      <h2 className="font-heading text-base font-bold text-foreground">
                        Phản hồi Webhook trực tiếp
                      </h2>
                    </div>

                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setShowRawJson((prev) => !prev)}
                    >
                      <span>{showRawJson ? 'Ẩn JSON' : 'Xem JSON'}</span>
                      {showRawJson ? (
                        <CaretUp size={16} weight="bold" aria-hidden="true" />
                      ) : (
                        <CaretDown size={16} weight="bold" aria-hidden="true" />
                      )}
                    </Button>
                  </div>

                  {isDuplicateResponse(simulationResult) ? (
                    <div className="mt-3 grid gap-2.5 sm:grid-cols-3">
                      {simulationResult.attempts.map((attempt, index) => (
                        <div
                          key={`${attempt.eventId}-${index}`}
                          className={cn(
                            'flex flex-col gap-1.5 rounded-xl border p-3',
                            attempt.idempotent
                              ? 'border-border bg-muted/60'
                              : 'border-accent/45 bg-accent/10',
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-foreground">
                              Lần {index + 1}
                            </span>
                            <Badge
                              variant={
                                attempt.idempotent ? 'booked' : 'available'
                              }
                            >
                              {attempt.idempotent
                                ? 'Idempotent (Bỏ qua)'
                                : 'Xử lý thành công'}
                            </Badge>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {attempt.idempotent
                              ? 'Trùng provider_event_id — không ghi đè hoặc trừ kho lại.'
                              : `Kết quả: ${attempt.resultStatus ?? 'CONFIRMED'}`}
                          </p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <Badge
                        variant={
                          simulationResult.resultStatus === 'CONFIRMED'
                            ? 'available'
                            : simulationResult.resultStatus ===
                                'LATE_PAYMENT_NEEDS_REFUND'
                              ? 'held'
                              : 'destructive'
                        }
                      >
                        {simulationResult.resultStatus ?? 'PROCESSED'}
                      </Badge>
                      <span className="text-xs text-muted-foreground">
                        Event ID:{' '}
                        <code className="font-mono text-foreground">
                          {simulationResult.eventId}
                        </code>
                      </span>
                    </div>
                  )}

                  {showRawJson ? (
                    <pre className="mt-3 max-h-72 overflow-x-auto rounded-xl border border-border bg-[#0F172A] p-3.5 font-mono text-xs leading-relaxed text-[#E2E8F0]">
                      {JSON.stringify(simulationResult, null, 2)}
                    </pre>
                  ) : null}
                </section>
              ) : null}
            </CardContent>
          </Card>
        )}
      </div>
    </AppShell>
  );
}
