'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  EnvelopeSimple,
  Lightning,
  LockKey,
  Racquet,
  ShieldCheck,
  SignIn,
  Storefront,
  User,
} from '@phosphor-icons/react';
import { loginSchema, UserRole } from '@pickleslot/shared';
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
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import { ApiError } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { getSafeNextPath } from '@/lib/booking-types';

interface DemoAccount {
  label: string;
  roleLabel: string;
  email: string;
  password: string;
  role: UserRole;
  icon: React.ComponentType<{ size?: number; weight?: 'regular' | 'fill' | 'bold' }>;
}

const DEMO_ACCOUNTS: DemoAccount[] = [
  {
    label: 'Người chơi mẫu',
    roleLabel: 'CUSTOMER',
    email: 'player1@pickleslot.vn',
    password: 'Password123!',
    role: UserRole.CUSTOMER,
    icon: User,
  },
  {
    label: 'Chủ cụm sân mẫu',
    roleLabel: 'OWNER',
    email: 'owner1@pickleslot.vn',
    password: 'Password123!',
    role: UserRole.OWNER,
    icon: Storefront,
  },
  {
    label: 'Quản trị viên mẫu',
    roleLabel: 'ADMIN',
    email: 'admin@pickleslot.vn',
    password: 'Password123!',
    role: UserRole.ADMIN,
    icon: ShieldCheck,
  },
];

function resolvePostLoginRoute(role: UserRole): string {
  switch (role) {
    case UserRole.ADMIN:
      return '/admin';
    case UserRole.OWNER:
      return '/owner/venues';
    case UserRole.CUSTOMER:
    default:
      return '/';
  }
}

function resolveLoginRedirectTarget(
  role: UserRole,
  safeNext: string | null,
): string {
  if (
    safeNext &&
    !safeNext.startsWith('/login') &&
    !safeNext.startsWith('/register')
  ) {
    return safeNext;
  }
  return resolvePostLoginRoute(role);
}

function LoginPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { login, user } = useAuth();
  const { pushToast } = useToast();

  const safeNext = getSafeNextPath(searchParams.get('next'));

  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [formError, setFormError] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  React.useEffect(() => {
    if (user) {
      router.replace(resolveLoginRedirectTarget(user.role, safeNext));
    }
  }, [user, router, safeNext]);

  function handleQuickFill(account: DemoAccount): void {
    setEmail(account.email);
    setPassword(account.password);
    setFormError(null);
    pushToast({
      type: 'info',
      title: `Đã điền ${account.label}`,
      description: `${account.email} — Nhấn Đăng nhập để tiếp tục.`,
    });
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      setFormError('Vui lòng nhập email hợp lệ và mật khẩu.');
      return;
    }

    setIsSubmitting(true);
    try {
      const signedInUser = await login({
        email: parsed.data.email,
        password: parsed.data.password,
      });
      pushToast({
        type: 'success',
        title: 'Đăng nhập thành công',
        description: `Chào mừng ${signedInUser.fullName} quay trở lại.`,
      });
      router.push(resolveLoginRedirectTarget(signedInUser.role, safeNext));
    } catch (error) {
      const message =
        error instanceof ApiError
          ? error.message
          : 'Không thể kết nối máy chủ. Vui lòng thử lại.';
      setFormError(message);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <AppShell>
      <div className="mx-auto grid max-w-4xl gap-6 py-4 lg:grid-cols-12 lg:items-start">
        <Card className="lg:col-span-7">
          <CardHeader>
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-primary-hover text-primary-foreground dark:bg-primary">
                <Racquet size={20} weight="bold" />
              </span>
              <div>
                <CardTitle>Đăng nhập PickleSlot</CardTitle>
                <CardDescription>
                  Truy cập lịch đặt sân trực tuyến và quản lý chỗ của bạn.
                </CardDescription>
              </div>
            </div>
          </CardHeader>

          <CardContent>
            <form
              onSubmit={(e) => void handleSubmit(e)}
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

              <div className="relative">
                <Input
                  label="Email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder="player1@pickleslot.vn"
                  className="pr-10"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
                <EnvelopeSimple
                  size={18}
                  aria-hidden="true"
                  className="pointer-events-none absolute right-3.5 top-[38px] text-muted-foreground"
                />
              </div>

              <div className="relative">
                <Input
                  label="Mật khẩu"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  placeholder="Nhập mật khẩu của bạn"
                  className="pr-10"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <LockKey
                  size={18}
                  aria-hidden="true"
                  className="pointer-events-none absolute right-3.5 top-[38px] text-muted-foreground"
                />
              </div>

              <Button
                type="submit"
                variant="primary"
                size="lg"
                isLoading={isSubmitting}
                className="mt-1 w-full"
              >
                <SignIn size={20} weight="bold" />
                <span>Đăng nhập</span>
              </Button>
            </form>

            <p className="mt-5 text-center text-sm text-muted-foreground">
              Chưa có tài khoản?{' '}
              <Link
                href="/register"
                className="font-semibold text-primary-hover underline-offset-4 hover:underline dark:text-primary"
              >
                Đăng ký ngay
              </Link>
            </p>
          </CardContent>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-lg sm:text-xl">
                Tài khoản demo nhanh
              </CardTitle>
              <Badge variant="primary">
                <Lightning size={12} weight="fill" />
                <span>1-Click</span>
              </Badge>
            </div>
            <CardDescription>
              Chọn nhanh một vai trò để điền sẵn email và mật khẩu mẫu (
              <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
                Password123!
              </code>
              ).
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2.5">
            {DEMO_ACCOUNTS.map((account) => {
              const Icon = account.icon;
              return (
                <button
                  key={account.email}
                  type="button"
                  onClick={() => handleQuickFill(account)}
                  className="flex min-h-[56px] w-full items-center justify-between gap-3 rounded-xl border border-border bg-muted/60 px-3.5 py-2.5 text-left transition-colors hover:border-primary/60 hover:bg-muted"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-card text-primary-hover shadow-sm dark:text-primary">
                      <Icon size={20} weight="bold" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {account.label}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {account.email}
                      </p>
                    </div>
                  </div>
                  <Badge variant="outline" className="shrink-0">
                    {account.roleLabel}
                  </Badge>
                </button>
              );
            })}
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}

function LoginPageFallback() {
  return (
    <AppShell>
      <div className="mx-auto grid max-w-4xl gap-6 py-4 lg:grid-cols-12">
        <Skeleton className="h-[420px] rounded-2xl lg:col-span-7" />
        <Skeleton className="h-[320px] rounded-2xl lg:col-span-5" />
      </div>
    </AppShell>
  );
}

export default function LoginPage() {
  return (
    <React.Suspense fallback={<LoginPageFallback />}>
      <LoginPageContent />
    </React.Suspense>
  );
}
