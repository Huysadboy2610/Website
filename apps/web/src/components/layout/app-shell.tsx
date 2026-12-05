'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Buildings,
  CalendarCheck,
  ChartLineUp,
  Compass,
  Moon,
  Racquet,
  ShieldCheck,
  SignIn,
  SignOut,
  Storefront,
  Sun,
  Tag,
  UserCircle,
  UserPlus,
  Users,
} from '@phosphor-icons/react';
import { UserRole } from '@pickleslot/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import { useAuth } from '@/lib/auth-context';
import { cn } from '@/lib/cn';
import { useTheme } from '@/lib/theme-context';

interface NavItem {
  href: string;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ size?: number; weight?: 'regular' | 'fill' | 'bold' }>;
  matchExact?: boolean;
}

function getNavItems(role?: UserRole): NavItem[] {
  if (role === UserRole.OWNER) {
    return [
      {
        href: '/owner',
        label: 'Tổng quan',
        shortLabel: 'Tổng quan',
        icon: ChartLineUp,
        matchExact: true,
      },
      {
        href: '/owner/venues',
        label: 'Cụm sân',
        shortLabel: 'Cụm sân',
        icon: Storefront,
      },
      {
        href: '/owner/bookings',
        label: 'Đặt chỗ',
        shortLabel: 'Đặt chỗ',
        icon: CalendarCheck,
      },
      {
        href: '/owner/promotions',
        label: 'Khuyến mãi',
        shortLabel: 'Ưu đãi',
        icon: Tag,
      },
    ];
  }

  if (role === UserRole.ADMIN) {
    return [
      {
        href: '/admin',
        label: 'Tổng quan',
        shortLabel: 'Tổng quan',
        icon: ChartLineUp,
        matchExact: true,
      },
      {
        href: '/admin/venues',
        label: 'Duyệt sân',
        shortLabel: 'Duyệt sân',
        icon: Buildings,
      },
      {
        href: '/admin/users',
        label: 'Người dùng',
        shortLabel: 'Tài khoản',
        icon: Users,
      },
      {
        href: '/admin/promotions',
        label: 'Khuyến mãi',
        shortLabel: 'Ưu đãi',
        icon: Tag,
      },
    ];
  }

  return [
    {
      href: '/',
      label: 'Khám phá sân',
      shortLabel: 'Khám phá',
      icon: Compass,
      matchExact: true,
    },
    {
      href: '/my-bookings',
      label: 'Đặt chỗ của tôi',
      shortLabel: 'Đặt chỗ',
      icon: CalendarCheck,
    },
  ];
}

function getRoleLabel(role: UserRole): string {
  switch (role) {
    case UserRole.ADMIN:
      return 'Quản trị';
    case UserRole.OWNER:
      return 'Chủ sân';
    case UserRole.CUSTOMER:
    default:
      return 'Người chơi';
  }
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, isLoading, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { pushToast } = useToast();
  const [menuOpen, setMenuOpen] = React.useState(false);
  const menuRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  React.useEffect(() => {
    function handleOutsideClick(event: MouseEvent): void {
      if (
        menuRef.current &&
        !menuRef.current.contains(event.target as Node)
      ) {
        setMenuOpen(false);
      }
    }
    if (menuOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, [menuOpen]);

  const navItems = React.useMemo(() => getNavItems(user?.role), [user?.role]);

  const mobileTabs = React.useMemo<NavItem[]>(() => {
    if (user) {
      return navItems;
    }
    return [
      ...navItems,
      {
        href: '/login',
        label: 'Đăng nhập',
        shortLabel: 'Đăng nhập',
        icon: SignIn,
      },
      {
        href: '/register',
        label: 'Đăng ký',
        shortLabel: 'Đăng ký',
        icon: UserPlus,
      },
    ];
  }, [user, navItems]);

  function isActivePath(item: NavItem): boolean {
    if (item.matchExact) {
      return pathname === item.href;
    }
    return pathname === item.href || pathname.startsWith(`${item.href}/`);
  }

  async function handleLogout(): Promise<void> {
    await logout();
    setMenuOpen(false);
    pushToast({
      type: 'info',
      title: 'Đã đăng xuất',
      description: 'Hẹn gặp lại bạn trên sân PickleSlot.',
    });
    router.push('/login');
  }

  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <header className="sticky top-0 z-40 border-b border-border bg-card/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-6">
            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center gap-2.5 rounded-xl pr-2 transition-opacity hover:opacity-90"
            >
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-primary-hover text-primary-foreground shadow-soft dark:bg-primary">
                <Racquet size={22} weight="bold" />
              </span>
              <span className="font-heading text-2xl font-bold tracking-tight text-foreground">
                Pickle<span className="text-primary-hover dark:text-primary">Slot</span>
              </span>
            </Link>

            <nav
              aria-label="Điều hướng chính"
              className="hidden items-center gap-1 md:flex"
            >
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = isActivePath(item);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={cn(
                      'inline-flex min-h-[44px] items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold transition-colors',
                      active
                        ? 'bg-primary/15 text-primary-hover dark:text-primary'
                        : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                    )}
                  >
                    <Icon size={18} weight={active ? 'fill' : 'regular'} />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="icon"
              onClick={toggleTheme}
              aria-label={
                theme === 'dark'
                  ? 'Chuyển sang giao diện sáng'
                  : 'Chuyển sang giao diện tối'
              }
              title={
                theme === 'dark'
                  ? 'Chuyển sang giao diện sáng'
                  : 'Chuyển sang giao diện tối'
              }
            >
              {theme === 'dark' ? (
                <Sun size={20} weight="bold" />
              ) : (
                <Moon size={20} weight="bold" />
              )}
            </Button>

            {isLoading ? (
              <Skeleton className="h-11 w-32 rounded-xl" />
            ) : user ? (
              <div ref={menuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setMenuOpen((prev) => !prev)}
                  aria-expanded={menuOpen}
                  aria-haspopup="menu"
                  className="inline-flex min-h-[44px] items-center gap-2.5 rounded-xl border border-border bg-card px-3 py-1.5 text-left text-sm font-semibold text-foreground transition-colors hover:bg-muted"
                >
                  <UserCircle
                    size={22}
                    weight="fill"
                    className="shrink-0 text-primary-hover dark:text-primary"
                  />
                  <span className="hidden max-w-[140px] truncate sm:inline">
                    {user.fullName}
                  </span>
                  <Badge variant="primary" className="hidden sm:inline-flex">
                    {getRoleLabel(user.role)}
                  </Badge>
                </button>

                {menuOpen ? (
                  <div
                    role="menu"
                    className="absolute right-0 mt-2 w-64 rounded-2xl border border-border bg-card p-2 shadow-soft-lg"
                  >
                    <div className="border-b border-border px-3 py-2.5">
                      <p className="truncate text-sm font-bold text-foreground">
                        {user.fullName}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {user.email}
                      </p>
                      <div className="mt-2 flex items-center gap-1.5">
                        <ShieldCheck
                          size={14}
                          weight="fill"
                          className="text-primary-hover dark:text-primary"
                        />
                        <span className="text-xs font-semibold text-primary-hover dark:text-primary">
                          {getRoleLabel(user.role)}
                        </span>
                      </div>
                    </div>

                    <div className="mt-1.5 flex flex-col gap-1">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => void handleLogout()}
                        className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-semibold text-[#B91C1C] transition-colors hover:bg-destructive/10 dark:text-[#FCA5A5]"
                      >
                        <SignOut size={18} weight="bold" />
                        <span>Đăng xuất</span>
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="hidden items-center gap-2 sm:flex">
                <Link
                  href="/login"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-semibold text-foreground transition-colors hover:bg-muted"
                >
                  <SignIn size={18} />
                  <span>Đăng nhập</span>
                </Link>
                <Link
                  href="/register"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-primary-hover px-4 text-sm font-semibold text-primary-foreground shadow-soft transition-all hover:brightness-95 dark:bg-primary dark:hover:bg-primary-hover"
                >
                  <UserPlus size={18} />
                  <span>Đăng ký</span>
                </Link>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 pb-24 sm:px-6 md:pb-10 lg:px-8">
        {children}
      </main>

      <nav
        aria-label="Điều hướng di động"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 backdrop-blur-md pb-safe md:hidden"
      >
        <div
          className={cn(
            'mx-auto grid max-w-lg gap-1 px-2 pt-1.5',
            mobileTabs.length <= 2
              ? 'grid-cols-2'
              : mobileTabs.length === 3
                ? 'grid-cols-3'
                : 'grid-cols-4',
          )}
        >
          {mobileTabs.map((item) => {
            const Icon = item.icon;
            const active = isActivePath(item);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  'flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-1.5 text-[11px] font-semibold transition-colors',
                  active
                    ? 'bg-primary/15 text-primary-hover dark:text-primary'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                <Icon size={20} weight={active ? 'fill' : 'regular'} />
                <span className="truncate">{item.shortLabel}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
