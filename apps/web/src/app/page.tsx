'use client';

import Link from 'next/link';
import {
  CalendarCheck,
  ClockCountdown,
  Compass,
  Lightning,
  Racquet,
  ShieldCheck,
  SignIn,
  Storefront,
} from '@phosphor-icons/react';
import { UserRole } from '@pickleslot/shared';
import { AppShell } from '@/components/layout/app-shell';
import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/lib/auth-context';

export default function HomePage() {
  const { user, isLoading } = useAuth();

  return (
    <AppShell>
      <div className="flex flex-col gap-6">
        <section className="rounded-3xl border border-border bg-card p-6 shadow-soft sm:p-8">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div className="max-w-2xl space-y-3">
              <Badge variant="primary" className="w-fit">
                <Lightning size={14} weight="fill" />
                <span>Cập nhật sân trống theo thời gian thực</span>
              </Badge>
              <h1 className="font-heading text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
                Đặt sân Pickleball nhanh chóng, giữ chỗ tức thì
              </h1>
              <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
                Khám phá cụm sân chuẩn thi đấu, xem lịch trống trực tiếp theo khung
                giờ và nhận xác nhận đặt sân ngay lập tức.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {isLoading ? (
                <Skeleton className="h-12 w-44 rounded-2xl" />
              ) : user ? (
                <Link
                  href={
                    user.role === UserRole.ADMIN
                      ? '/admin'
                      : user.role === UserRole.OWNER
                        ? '/owner/venues'
                        : '/bookings'
                  }
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-2xl bg-accent-hover px-6 text-sm font-semibold text-accent-foreground shadow-soft transition-all hover:brightness-95 dark:bg-accent dark:hover:bg-accent-hover"
                >
                  {user.role === UserRole.OWNER ? (
                    <Storefront size={20} weight="bold" />
                  ) : user.role === UserRole.ADMIN ? (
                    <ShieldCheck size={20} weight="bold" />
                  ) : (
                    <CalendarCheck size={20} weight="bold" />
                  )}
                  <span>
                    {user.role === UserRole.OWNER
                      ? 'Quản lý cụm sân'
                      : user.role === UserRole.ADMIN
                        ? 'Bảng điều khiển Admin'
                        : 'Xem đặt chỗ của tôi'}
                  </span>
                </Link>
              ) : (
                <>
                  <Link
                    href="/login"
                    className="inline-flex min-h-[48px] items-center gap-2 rounded-2xl bg-primary-hover px-6 text-sm font-semibold text-primary-foreground shadow-soft transition-all hover:brightness-95 dark:bg-primary dark:hover:bg-primary-hover"
                  >
                    <SignIn size={20} weight="bold" />
                    <span>Đăng nhập để đặt sân</span>
                  </Link>
                  <Link
                    href="/register"
                    className="inline-flex min-h-[48px] items-center gap-2 rounded-2xl border border-border bg-card px-5 text-sm font-semibold text-foreground transition-colors hover:bg-muted"
                  >
                    <Racquet size={20} />
                    <span>Tạo tài khoản</span>
                  </Link>
                </>
              )}
            </div>
          </div>
        </section>

        <section className="grid gap-4 sm:grid-cols-3">
          <Card>
            <CardHeader>
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent/15 text-accent-hover dark:text-accent">
                <Compass size={22} weight="bold" />
              </div>
              <CardTitle className="mt-2">Tìm sân theo khu vực</CardTitle>
              <CardDescription>
                Lọc cụm sân theo quận/huyện, loại mặt sân trong nhà hoặc ngoài trời.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Badge variant="available">Sẵn sàng khám phá</Badge>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-held/15 text-[#92400E] dark:text-held">
                <ClockCountdown size={22} weight="bold" />
              </div>
              <CardTitle className="mt-2">Giữ chỗ 10 phút an toàn</CardTitle>
              <CardDescription>
                Khóa khung giờ chống đặt trùng và đồng bộ trạng thái ngay lập tức qua WebSocket.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Badge variant="held">Chống trùng lịch</Badge>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/15 text-primary-hover dark:text-primary">
                <Storefront size={22} weight="bold" />
              </div>
              <CardTitle className="mt-2">Dành cho chủ cụm sân</CardTitle>
              <CardDescription>
                Thiết lập bảng giá theo khung giờ cao điểm, mã ưu đãi và theo dõi doanh thu.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Badge variant="primary">Quản trị toàn diện</Badge>
            </CardContent>
          </Card>
        </section>
      </div>
    </AppShell>
  );
}
