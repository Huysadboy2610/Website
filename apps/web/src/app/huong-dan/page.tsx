'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  CalendarCheck,
  CheckCircle,
  Clock,
  Crown,
  Drop,
  FacebookLogo,
  LockKey,
  PhoneCall,
  QrCode,
  Racquet,
  ShieldCheck,
  Sparkle,
} from '@phosphor-icons/react';
import { AppShell } from '@/components/layout/app-shell';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

const STEPS = [
  {
    step: '01',
    title: 'Chọn ngày, giờ bắt đầu & số giờ chơi',
    description:
      'Tại Trang chủ, chọn chế độ Theo giờ, Theo buổi hoặc Theo ngày. Hệ thống tự động tính giờ kết thúc và hiển thị trạng thái trống trực tiếp của cả 9 sân.',
    icon: Clock,
  },
  {
    step: '02',
    title: 'Chọn hạng sân phù hợp (Thường, VIP, Luxury)',
    description:
      'So sánh 3 hạng sân và bấm "Đặt ngay" hoặc "Xem lịch sân" để mở trang lịch chi tiết từng sân. Có thể chọn liên tiếp từ 1 giờ đến 4 giờ (bước 30 phút).',
    icon: Racquet,
  },
  {
    step: '03',
    title: 'Nhập mã ưu đãi & Giữ chỗ thanh toán VietQR',
    description:
      'Nhập mã khuyến mãi (ví dụ PICKLE50) để xem giá giảm ngay lập tức. Khi bấm giữ chỗ, sân được khóa độc quyền trong 10 phút để bạn quét mã VietQR xác nhận.',
    icon: QrCode,
  },
  {
    step: '04',
    title: 'Nhận mã đơn & Check-in lên sân',
    description:
      'Ngay sau khi thanh toán thành công, đơn đặt sân xuất hiện trong mục "Lịch của tôi". Đưa mã đơn tại quầy lễ tân để nhận sân và tận hưởng tiện ích đi kèm.',
    icon: CheckCircle,
  },
] as const;

export default function BookingGuidePage() {
  return (
    <AppShell>
      <div className="flex flex-col gap-6 sm:gap-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border bg-card px-3.5 text-sm font-semibold text-foreground transition-colors hover:bg-muted"
          >
            <ArrowLeft size={16} weight="bold" />
            <span>Về trang chủ chọn sân</span>
          </Link>
          <Badge variant="primary">Hướng dẫn chính thức PickleSlot</Badge>
        </div>

        {/* Hero */}
        <section className="rounded-3xl border border-border bg-card p-6 shadow-soft sm:p-8">
          <h1 className="font-heading text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
            Hướng dẫn đặt sân PickleSlot trong 4 bước
          </h1>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted-foreground sm:text-base">
            Hệ thống 9 sân tiêu chuẩn USAPA chia làm 3 hạng rõ ràng (Thường, VIP,
            Luxury), đồng bộ lịch trống theo thời gian thực và cam kết không trùng
            lịch.
          </p>
        </section>

        {/* 4 Detailed Steps */}
        <section aria-labelledby="steps-heading" className="flex flex-col gap-4">
          <h2
            id="steps-heading"
            className="font-heading text-2xl font-bold text-foreground"
          >
            Quy trình đặt sân trực tuyến
          </h2>
          <div className="grid gap-4 md:grid-cols-2">
            {STEPS.map((item) => {
              const Icon = item.icon;
              return (
                <Card key={item.step} className="p-5">
                  <div className="flex items-start gap-4">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-primary-hover dark:text-primary">
                      <Icon size={24} weight="fill" />
                    </div>
                    <div className="flex flex-col gap-1">
                      <span className="text-xs font-bold uppercase tracking-wider text-primary-hover dark:text-primary">
                        Bước {item.step}
                      </span>
                      <h3 className="font-heading text-xl font-bold text-foreground">
                        {item.title}
                      </h3>
                      <p className="text-sm leading-relaxed text-muted-foreground">
                        {item.description}
                      </p>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        </section>

        {/* Comparison Table of 3 Tiers */}
        <section
          aria-labelledby="tier-comparison-heading"
          className="flex flex-col gap-4"
        >
          <h2
            id="tier-comparison-heading"
            className="font-heading text-2xl font-bold text-foreground"
          >
            So sánh 3 hạng sân tại PickleSlot (9 sân)
          </h2>
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/70 text-xs font-bold uppercase tracking-wider text-foreground">
                    <th className="px-4 py-3.5">Hạng sân</th>
                    <th className="px-4 py-3.5">Số lượng</th>
                    <th className="px-4 py-3.5">Không gian &amp; Mặt sân</th>
                    <th className="px-4 py-3.5">Tiện ích đi kèm</th>
                    <th className="px-4 py-3.5">Giá tham khảo / giờ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  <tr className="bg-card">
                    <td className="px-4 py-4 font-bold text-foreground">
                      <span className="inline-flex items-center gap-2">
                        <Racquet
                          size={18}
                          weight="bold"
                          className="text-primary-hover dark:text-primary"
                        />
                        Sân Thường
                      </span>
                    </td>
                    <td className="px-4 py-4 font-semibold">
                      3 sân (Sân Thường 1–3)
                    </td>
                    <td className="px-4 py-4 text-muted-foreground">
                      Ngoài trời chuẩn USAPA, mặt acrylic độ bám cao
                    </td>
                    <td className="px-4 py-4 text-muted-foreground">
                      Đèn chiếu sáng tiêu chuẩn, khu vực nghỉ chờ
                    </td>
                    <td className="px-4 py-4 font-bold text-primary-hover dark:text-primary">
                      160.000đ – 280.000đ
                    </td>
                  </tr>
                  <tr className="bg-muted/30">
                    <td className="px-4 py-4 font-bold text-foreground">
                      <span className="inline-flex items-center gap-2">
                        <Drop
                          size={18}
                          weight="fill"
                          className="text-primary-hover dark:text-primary"
                        />
                        Sân Hạng VIP
                      </span>
                    </td>
                    <td className="px-4 py-4 font-semibold">
                      3 sân (Sân VIP 1–3)
                    </td>
                    <td className="px-4 py-4 text-muted-foreground">
                      Mái che cao cấp, đèn LED chống chói mọi thời tiết
                    </td>
                    <td className="px-4 py-4 font-semibold text-primary-hover dark:text-primary">
                      Phục vụ nước uống miễn phí
                    </td>
                    <td className="px-4 py-4 font-bold text-primary-hover dark:text-primary">
                      220.000đ – 340.000đ
                    </td>
                  </tr>
                  <tr className="bg-card">
                    <td className="px-4 py-4 font-bold text-foreground">
                      <span className="inline-flex items-center gap-2">
                        <Crown
                          size={18}
                          weight="fill"
                          className="text-primary-hover dark:text-primary"
                        />
                        Sân Hạng Luxury
                      </span>
                    </td>
                    <td className="px-4 py-4 font-semibold">
                      3 sân (Sân Luxury 1–3)
                    </td>
                    <td className="px-4 py-4 text-muted-foreground">
                      Trong nhà điều hòa mát lạnh, lounge riêng biệt
                    </td>
                    <td className="px-4 py-4 font-semibold text-primary-hover dark:text-primary">
                      <span className="inline-flex items-center gap-1.5">
                        <Sparkle size={15} weight="fill" />
                        Phục vụ nước uống &amp; trái cây tươi
                      </span>
                    </td>
                    <td className="px-4 py-4 font-bold text-primary-hover dark:text-primary">
                      300.000đ – 420.000đ
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Card>
        </section>

        {/* Policies & Concurrency Protection */}
        <section className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-xl">
                <ShieldCheck
                  size={22}
                  weight="fill"
                  className="text-primary-hover dark:text-primary"
                />
                <span>Chính sách hủy sân (Quy tắc 2 giờ)</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm leading-relaxed text-muted-foreground">
              <p>
                • Bạn có thể tự hủy đơn đặt sân miễn phí trong mục{' '}
                <strong className="text-foreground">Lịch của tôi</strong> trước
                giờ bắt đầu chơi tối thiểu{' '}
                <strong className="text-foreground">2 tiếng</strong>.
              </p>
              <p>
                • Khung giờ sau khi hủy sẽ được mở trống lại ngay lập tức trên hệ
                thống cho người chơi khác.
              </p>
              <p>
                • Trong vòng 2 tiếng trước giờ chơi, vui lòng gọi Hotline{' '}
                <a
                  href="tel:0905467532"
                  className="font-bold text-primary-hover underline dark:text-primary"
                >
                  0905467532
                </a>{' '}
                để được chủ sân hỗ trợ đổi giờ nếu có sân trống.
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-xl">
                <LockKey
                  size={22}
                  weight="fill"
                  className="text-primary-hover dark:text-primary"
                />
                <span>Cơ chế chống trùng lịch &amp; Giữ chỗ 10 phút</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm leading-relaxed text-muted-foreground">
              <p>
                • Khi nhiều người chơi cùng bấm đặt một khung giờ tại cùng một
                thời điểm, hệ thống sử dụng khóa độc quyền ở tầng cơ sở dữ liệu
                PostgreSQL để đảm bảo{' '}
                <strong className="text-foreground">
                  chỉ duy nhất 1 đơn thành công
                </strong>
                .
              </p>
              <p>
                • Đơn giữ chỗ có hiệu lực{' '}
                <strong className="text-foreground">10 phút</strong> để hoàn tất
                thanh toán VietQR; nếu quá hạn chưa thanh toán, khung giờ tự động
                giải phóng theo thời gian thực.
              </p>
            </CardContent>
          </Card>
        </section>

        {/* Contact CTA */}
        <section className="flex flex-col items-start justify-between gap-4 rounded-3xl border border-primary/35 bg-card p-6 shadow-soft sm:flex-row sm:items-center">
          <div>
            <h2 className="font-heading text-2xl font-bold text-foreground">
              Cần hỗ trợ đặt lịch đoàn hoặc sự kiện?
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Liên hệ trực tiếp với quản lý cụm sân PickleSlot qua Hotline hoặc
              Facebook.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <a
              href="tel:0905467532"
              className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-primary-hover px-5 text-sm font-bold text-white shadow-soft transition-all hover:brightness-95 dark:bg-primary dark:text-[#052E16]"
            >
              <PhoneCall size={18} weight="fill" />
              <span>Gọi 0905467532</span>
            </a>
            <a
              href="https://www.facebook.com/huy.vo.59895"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[46px] items-center gap-2 rounded-xl border border-border bg-background px-5 text-sm font-bold text-foreground transition-colors hover:bg-muted"
            >
              <FacebookLogo
                size={18}
                weight="fill"
                className="text-primary-hover dark:text-primary"
              />
              <span>Facebook chủ sân</span>
            </a>
            <Link
              href="/"
              className="inline-flex min-h-[46px] items-center gap-2 rounded-xl border border-primary/40 bg-muted px-5 text-sm font-bold text-primary-hover transition-colors hover:bg-primary/15 dark:text-primary"
            >
              <CalendarCheck size={18} weight="bold" />
              <span>Đặt sân ngay</span>
              <ArrowRight size={15} weight="bold" />
            </Link>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
