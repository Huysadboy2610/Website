'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  BookOpenText,
  Buildings,
  CalendarCheck,
  ChartLineUp,
  FacebookLogo,
  House,
  MapPin,
  Moon,
  PhoneCall,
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
import { SupportChatbot } from '@/components/chat/support-chatbot';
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
  const baseItems: NavItem[] = [
    {
      href: '/',
      label: 'Trang chủ',
      shortLabel: 'Trang chủ',
      icon: House,
      matchExact: true,
    },
    {
      href: '/huong-dan',
      label: 'Hướng dẫn',
      shortLabel: 'Hướng dẫn',
      icon: BookOpenText,
    },
    {
      href: '/my-bookings',
      label: 'Lịch của tôi',
      shortLabel: 'Lịch đặt',
      icon: CalendarCheck,
    },
  ];

  if (role === UserRole.OWNER) {
    return [
      ...baseItems,
      {
        href: '/owner',
        label: 'Chủ sân',
        shortLabel: 'Chủ sân',
        icon: Storefront,
      },
    ];
  }

  if (role === UserRole.ADMIN) {
    return [
      ...baseItems,
      {
        href: '/admin',
        label: 'Admin',
        shortLabel: 'Admin',
        icon: Buildings,
      },
    ];
  }

  return baseItems;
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
      return navItems.slice(0, 4);
    }
    return [
      ...navItems.slice(0, 3),
      {
        href: '/login',
        label: 'Đăng nhập',
        shortLabel: 'Đăng nhập',
        icon: SignIn,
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
      <header className="sticky top-0 z-40 border-b border-border bg-card/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-6">
            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center gap-2.5 rounded-xl pr-2 transition-opacity hover:opacity-90"
            >
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-primary-hover text-primary-foreground shadow-soft dark:bg-primary dark:text-[#052E16]">
                <Racquet size={22} weight="bold" />
              </span>
              <span className="font-heading text-2xl font-bold tracking-tight text-foreground">
                Pickle
                <span className="text-primary-hover dark:text-primary">Slot</span>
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
                      {user.role === UserRole.OWNER ? (
                        <Link
                          href="/owner"
                          role="menuitem"
                          className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-semibold text-foreground transition-colors hover:bg-muted"
                        >
                          <ChartLineUp size={18} weight="bold" />
                          <span>Bảng điều khiển Chủ sân</span>
                        </Link>
                      ) : null}
                      {user.role === UserRole.ADMIN ? (
                        <Link
                          href="/admin"
                          role="menuitem"
                          className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-semibold text-foreground transition-colors hover:bg-muted"
                        >
                          <Users size={18} weight="bold" />
                          <span>Bảng điều khiển Admin</span>
                        </Link>
                      ) : null}
                      <Link
                        href="/my-bookings"
                        role="menuitem"
                        className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-semibold text-foreground transition-colors hover:bg-muted"
                      >
                        <Tag size={18} weight="bold" />
                        <span>Lịch đặt của tôi</span>
                      </Link>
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
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-primary-hover px-4 text-sm font-semibold text-primary-foreground shadow-soft transition-all hover:brightness-95 dark:bg-primary dark:text-[#052E16] dark:hover:bg-primary-hover"
                >
                  <UserPlus size={18} />
                  <span>Đăng ký</span>
                </Link>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
        {children}
      </main>

      {/* Global Green & White Footer */}
      <footer className="mt-8 border-t border-border bg-card pb-24 md:pb-8">
        <div className="mx-auto grid max-w-7xl gap-6 px-4 py-8 sm:px-6 md:grid-cols-3 lg:px-8">
          <div className="flex flex-col gap-2.5">
            <Link href="/" className="inline-flex w-fit items-center gap-2.5">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-primary-hover text-primary-foreground dark:bg-primary dark:text-[#052E16]">
                <Racquet size={20} weight="bold" />
              </span>
              <span className="font-heading text-xl font-bold tracking-tight text-foreground">
                Pickle
                <span className="text-primary-hover dark:text-primary">Slot</span>
              </span>
            </Link>
            <p className="max-w-xs text-xs leading-relaxed text-muted-foreground sm:text-sm">
              Hệ thống đặt sân Pickleball trực tuyến theo thời gian thực — 9 sân
              chuẩn USAPA (Thường, VIP &amp; Luxury) giữ chỗ tức thì không trùng
              lịch.
            </p>
            <p className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <MapPin
                size={15}
                weight="fill"
                aria-hidden="true"
                className="shrink-0 text-primary-hover dark:text-primary"
              />
              <span>28 Xuân Thủy, Thảo Điền, TP. Thủ Đức, TP.HCM</span>
            </p>
          </div>

          <div className="flex flex-col gap-2.5">
            <h2 className="font-heading text-base font-bold uppercase tracking-wide text-foreground">
              Liên kết nhanh
            </h2>
            <ul className="flex flex-col gap-1.5 text-sm font-medium text-muted-foreground">
              <li>
                <Link
                  href="/"
                  className="inline-flex items-center gap-1.5 transition-colors hover:text-primary-hover dark:hover:text-primary"
                >
                  Trang chủ &amp; Danh sách 9 sân
                </Link>
              </li>
              <li>
                <Link
                  href="/huong-dan"
                  className="inline-flex items-center gap-1.5 transition-colors hover:text-primary-hover dark:hover:text-primary"
                >
                  Hướng dẫn đặt sân &amp; Bảng giá 3 hạng
                </Link>
              </li>
              <li>
                <Link
                  href="/my-bookings"
                  className="inline-flex items-center gap-1.5 transition-colors hover:text-primary-hover dark:hover:text-primary"
                >
                  Lịch đặt của tôi
                </Link>
              </li>
            </ul>
          </div>

          <div className="flex flex-col gap-3">
            <h2 className="font-heading text-base font-bold uppercase tracking-wide text-foreground">
              Liên hệ đặt sân &amp; Hỗ trợ
            </h2>
            <div className="flex flex-col gap-2">
              <a
                href="tel:0905467532"
                className="inline-flex min-h-[44px] w-fit items-center gap-2.5 rounded-xl border border-primary/35 bg-muted px-4 py-2 text-sm font-bold text-primary-hover transition-colors hover:bg-primary/15 dark:text-primary"
              >
                <PhoneCall size={18} weight="fill" aria-hidden="true" />
                <span>Hotline: 0905467532</span>
              </a>
              <a
                href="https://www.facebook.com/huy.vo.59895"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] w-fit items-center gap-2.5 rounded-xl border border-border bg-background px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:border-primary/50 hover:bg-muted"
              >
                <FacebookLogo
                  size={18}
                  weight="fill"
                  aria-hidden="true"
                  className="text-primary-hover dark:text-primary"
                />
                <span>Facebook: Huy Vo (PickleSlot)</span>
              </a>
            </div>
          </div>
        </div>
        <div className="border-t border-border/70 px-4 py-3 text-center text-xs text-muted-foreground">
          © {new Date().getFullYear()} PickleSlot. Mở cửa 06:00 – 22:00 hàng ngày.
        </div>
      </footer>

      {/* Floating Smart Customer Support Chatbot */}
      <SupportChatbot />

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
