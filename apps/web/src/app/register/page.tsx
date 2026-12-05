'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  CheckCircle,
  Racquet,
  Storefront,
  User,
  UserPlus,
} from '@phosphor-icons/react';
import { registerSchema, UserRole } from '@pickleslot/shared';
import { AppShell } from '@/components/layout/app-shell';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { ApiError } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { cn } from '@/lib/cn';

type PublicRegistrationRole = UserRole.CUSTOMER | UserRole.OWNER;

interface RoleOption {
  role: PublicRegistrationRole;
  title: string;
  description: string;
  icon: React.ComponentType<{ size?: number; weight?: 'regular' | 'fill' | 'bold' }>;
}

const ROLE_OPTIONS: RoleOption[] = [
  {
    role: UserRole.CUSTOMER,
    title: 'Người chơi đặt sân',
    description: 'Tìm cụm sân gần bạn, giữ chỗ theo giờ và quản lý lịch chơi.',
    icon: User,
  },
  {
    role: UserRole.OWNER,
    title: 'Chủ cụm sân',
    description: 'Đăng ký quản lý cụm sân, thiết lập giá giờ vàng và theo dõi doanh thu.',
    icon: Storefront,
  },
];

export default function RegisterPage() {
  const router = useRouter();
  const { register, user } = useAuth();
  const { pushToast } = useToast();

  const [role, setRole] = React.useState<PublicRegistrationRole>(
    UserRole.CUSTOMER,
  );
  const [fullName, setFullName] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [phone, setPhone] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [formError, setFormError] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  React.useEffect(() => {
    if (user) {
      router.replace(user.role === UserRole.OWNER ? '/owner/venues' : '/');
    }
  }, [user, router]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const parsed = registerSchema.safeParse({
      email,
      password,
      fullName,
      phone: phone.trim() || undefined,
      role,
    });

    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      if (firstIssue?.path[0] === 'password') {
        setFormError('Mật khẩu phải có ít nhất 8 ký tự.');
      } else if (firstIssue?.path[0] === 'fullName') {
        setFormError('Họ và tên phải có ít nhất 2 ký tự.');
      } else {
        setFormError('Vui lòng kiểm tra lại thông tin email và mật khẩu.');
      }
      return;
    }

    setIsSubmitting(true);
    try {
      const createdUser = await register({
        email: parsed.data.email,
        password: parsed.data.password,
        fullName: parsed.data.fullName,
        phone: parsed.data.phone,
        role,
      });

      pushToast({
        type: 'success',
        title: 'Đăng ký thành công',
        description: `Chào mừng ${createdUser.fullName} gia nhập PickleSlot.`,
      });
      router.push(
        createdUser.role === UserRole.OWNER ? '/owner/venues' : '/',
      );
    } catch (error) {
      const message =
        error instanceof ApiError
          ? error.message
          : 'Không thể tạo tài khoản lúc này. Vui lòng thử lại.';
      setFormError(message);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <AppShell>
      <div className="mx-auto max-w-2xl py-4">
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-accent-hover text-accent-foreground dark:bg-accent">
                <Racquet size={20} weight="bold" />
              </span>
              <div>
                <CardTitle>Tạo tài khoản PickleSlot</CardTitle>
                <CardDescription>
                  Chọn vai trò của bạn để bắt đầu đặt sân hoặc vận hành cụm sân.
                </CardDescription>
              </div>
            </div>
          </CardHeader>

          <CardContent>
            <form
              onSubmit={(e) => void handleSubmit(e)}
              className="flex flex-col gap-5"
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

              <fieldset className="flex flex-col gap-2">
                <legend className="text-sm font-semibold text-foreground">
                  Bạn tham gia với vai trò nào?
                </legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  {ROLE_OPTIONS.map((option) => {
                    const Icon = option.icon;
                    const selected = role === option.role;
                    return (
                      <button
                        key={option.role}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => setRole(option.role)}
                        className={cn(
                          'relative flex min-h-[112px] flex-col items-start gap-2 rounded-2xl border p-4 text-left transition-all',
                          selected
                            ? 'border-primary bg-primary/10 ring-2 ring-primary/30'
                            : 'border-border bg-card hover:border-primary/50 hover:bg-muted/60',
                        )}
                      >
                        <div className="flex w-full items-center justify-between">
                          <span
                            className={cn(
                              'inline-flex h-10 w-10 items-center justify-center rounded-xl',
                              selected
                                ? 'bg-primary-hover text-primary-foreground dark:bg-primary'
                                : 'bg-muted text-foreground',
                            )}
                          >
                            <Icon size={20} weight="bold" />
                          </span>
                          {selected ? (
                            <CheckCircle
                              size={22}
                              weight="fill"
                              className="text-primary-hover dark:text-primary"
                            />
                          ) : null}
                        </div>
                        <div>
                          <p className="font-heading text-lg font-bold text-foreground">
                            {option.title}
                          </p>
                          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                            {option.description}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              <div className="grid gap-4 sm:grid-cols-2">
                <Input
                  label="Họ và tên"
                  name="fullName"
                  type="text"
                  autoComplete="name"
                  placeholder="Nguyễn Văn An"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                />
                <Input
                  label="Số điện thoại (tùy chọn)"
                  name="phone"
                  type="tel"
                  autoComplete="tel"
                  placeholder="0901 234 567"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </div>

              <Input
                label="Email"
                name="email"
                type="email"
                autoComplete="email"
                placeholder="ban@pickleslot.vn"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />

              <Input
                label="Mật khẩu"
                name="password"
                type="password"
                autoComplete="new-password"
                placeholder="Tối thiểu 8 ký tự"
                hint="Mật khẩu tối thiểu 8 ký tự để bảo vệ tài khoản."
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />

              <Button
                type="submit"
                variant="accent"
                size="lg"
                isLoading={isSubmitting}
                className="mt-1 w-full"
              >
                <UserPlus size={20} weight="bold" />
                <span>Hoàn tất đăng ký</span>
              </Button>
            </form>

            <p className="mt-5 text-center text-sm text-muted-foreground">
              Đã có tài khoản?{' '}
              <Link
                href="/login"
                className="font-semibold text-primary-hover underline-offset-4 hover:underline dark:text-primary"
              >
                Đăng nhập
              </Link>
            </p>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
