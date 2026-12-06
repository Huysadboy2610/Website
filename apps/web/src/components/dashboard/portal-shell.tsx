'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ArrowLeft, ShieldWarning, SignIn } from '@phosphor-icons/react';
import { UserRole } from '@pickleslot/shared';
import { AppShell } from '@/components/layout/app-shell';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/lib/auth-context';
import { cn } from '@/lib/cn';

export interface PortalNavItem {
  href: string;
  label: string;
  shortLabel?: string;
  icon: React.ComponentType<{
    size?: number;
    weight?: 'regular' | 'fill' | 'bold';
    className?: string;
  }>;
  matchExact?: boolean;
  badgeCount?: number;
  badgeVariant?: 'held' | 'destructive' | 'primary';
}

interface PortalShellProps {
  portalTitle: string;
  portalSubtitle: string;
  portalBadgeLabel: string;
  portalIcon: React.ComponentType<{
    size?: number;
    weight?: 'regular' | 'fill' | 'bold';
  }>;
  allowedRoles: UserRole[];
  navItems: PortalNavItem[];
  children: React.ReactNode;
}

export function PortalShell({
  portalTitle,
  portalSubtitle,
  portalBadgeLabel,
  portalIcon: PortalIcon,
  allowedRoles,
  navItems,
  children,
}: PortalShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, isLoading } = useAuth();

  const isAuthorized = Boolean(user && allowedRoles.includes(user.role));

  React.useEffect(() => {
    if (!isLoading && !user) {
      const next = encodeURIComponent(pathname || '/');
      router.replace(`/login?next=${next}`);
    }
  }, [isLoading, user, pathname, router]);

  function isActivePath(item: PortalNavItem): boolean {
    if (item.matchExact) {
      return pathname === item.href;
    }
    return pathname === item.href || pathname.startsWith(`${item.href}/`);
  }

  function renderBadge(item: PortalNavItem, isActive: boolean) {
    if (!item.badgeCount || item.badgeCount <= 0) {
      return null;
    }
    const badgeColor =
      isActive
        ? 'bg-white text-primary-hover dark:bg-[#0B1220] dark:text-primary'
        : item.badgeVariant === 'destructive'
          ? 'bg-destructive/15 text-[#B91C1C] dark:text-[#FCA5A5]'
          : item.badgeVariant === 'held'
            ? 'bg-held/20 text-[#92400E] dark:text-held'
            : 'bg-primary/15 text-primary-hover dark:text-primary';

    return (
      <span
        className={cn(
          'inline-flex min-w-[22px] items-center justify-center rounded-full px-1.5 py-0.5 text-xs font-bold leading-none',
          badgeColor,
        )}
      >
        {item.badgeCount > 99 ? '99+' : item.badgeCount}
      </span>
    );
  }

  return (
    <AppShell>
      {isLoading ? (
        <div className="grid gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
          <Skeleton className="hidden h-[420px] rounded-2xl lg:block" />
          <div className="flex flex-col gap-4">
            <Skeleton className="h-14 w-full rounded-2xl lg:hidden" />
            <Skeleton className="h-32 w-full rounded-2xl" />
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Skeleton className="h-28 rounded-2xl" />
              <Skeleton className="h-28 rounded-2xl" />
              <Skeleton className="h-28 rounded-2xl" />
              <Skeleton className="h-28 rounded-2xl" />
            </div>
          </div>
        </div>
      ) : !user ? (
        <Card className="mx-auto max-w-lg p-8 text-center">
          <div className="mx-auto flex flex-col items-center gap-3">
            <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/15 text-primary-hover dark:text-primary">
              <SignIn size={24} weight="bold" aria-hidden="true" />
            </span>
            <h1 className="font-heading text-2xl font-bold text-foreground">
              Cần đăng nhập để tiếp tục
            </h1>
            <p className="text-sm text-muted-foreground">
              Đang chuyển hướng bạn tới trang đăng nhập PickleSlot...
            </p>
            <Link
              href={`/login?next=${encodeURIComponent(pathname || '/')}`}
              className="mt-1 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-primary-hover px-5 text-sm font-semibold text-primary-foreground dark:bg-primary"
            >
              <SignIn size={18} weight="bold" aria-hidden="true" />
              <span>Đăng nhập ngay</span>
            </Link>
          </div>
        </Card>
      ) : !isAuthorized ? (
        <Card className="mx-auto max-w-lg border-destructive/40 p-8 text-center">
          <div className="mx-auto flex flex-col items-center gap-3">
            <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-destructive/15 text-[#B91C1C] dark:text-[#FCA5A5]">
              <ShieldWarning size={24} weight="fill" aria-hidden="true" />
            </span>
            <h1 className="font-heading text-2xl font-bold text-foreground">
              Không có quyền truy cập khu vực này
            </h1>
            <p className="text-sm text-muted-foreground">
              Tài khoản hiện tại ({user.email}) không có quyền mở{' '}
              <strong className="text-foreground">{portalTitle}</strong>. Vui lòng
              quay về trang phù hợp với vai trò của bạn.
            </p>
            <Link
              href="/"
              className="mt-2 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-primary-hover px-5 text-sm font-semibold text-primary-foreground dark:bg-primary"
            >
              <ArrowLeft size={18} weight="bold" aria-hidden="true" />
              <span>Quay về trang chủ</span>
            </Link>
          </div>
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[260px_minmax(0,1fr)] lg:items-start">
          {/* Desktop Sidebar */}
          <aside className="hidden lg:sticky lg:top-24 lg:block">
            <div className="rounded-2xl border border-border bg-card p-4 shadow-soft">
              <div className="flex items-start gap-3 border-b border-border pb-4">
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-hover text-primary-foreground shadow-soft dark:bg-primary">
                  <PortalIcon size={20} weight="bold" />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="truncate font-heading text-lg font-bold text-foreground">
                      {portalTitle}
                    </h2>
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {portalSubtitle}
                  </p>
                  <Badge variant="primary" className="mt-2">
                    {portalBadgeLabel}
                  </Badge>
                </div>
              </div>

              <nav
                aria-label={`Điều hướng ${portalTitle}`}
                className="mt-3 flex flex-col gap-1"
              >
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const active = isActivePath(item);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={cn(
                        'flex min-h-[44px] items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm font-semibold transition-all',
                        active
                          ? 'bg-primary-hover text-primary-foreground shadow-soft dark:bg-primary'
                          : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Icon
                          size={18}
                          weight={active ? 'fill' : 'regular'}
                          className="shrink-0"
                        />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {renderBadge(item, active)}
                    </Link>
                  );
                })}
              </nav>
            </div>
          </aside>

          {/* Main Column */}
          <div className="flex min-w-0 flex-col gap-5">
            {/* Mobile Horizontal Sub-Nav */}
            <div className="flex flex-col gap-2.5 lg:hidden">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary-hover text-primary-foreground dark:bg-primary">
                    <PortalIcon size={18} weight="bold" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-heading text-lg font-bold leading-tight text-foreground">
                      {portalTitle}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {portalSubtitle}
                    </p>
                  </div>
                </div>
                <Badge variant="primary" className="shrink-0">
                  {portalBadgeLabel}
                </Badge>
              </div>

              <nav
                aria-label={`Điều hướng di động ${portalTitle}`}
                className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0"
              >
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const active = isActivePath(item);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={cn(
                        'inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-xl border px-3.5 text-sm font-semibold transition-all',
                        active
                          ? 'border-primary bg-primary-hover text-primary-foreground shadow-soft dark:bg-primary'
                          : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground',
                      )}
                    >
                      <Icon size={16} weight={active ? 'fill' : 'regular'} />
                      <span>{item.shortLabel ?? item.label}</span>
                      {renderBadge(item, active)}
                    </Link>
                  );
                })}
              </nav>
            </div>

            {children}
          </div>
        </div>
      )}
    </AppShell>
  );
}
