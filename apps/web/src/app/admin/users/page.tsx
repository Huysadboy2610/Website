'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowFatLinesUp,
  CheckCircle,
  EnvelopeSimple,
  MagnifyingGlass,
  PauseCircle,
  Phone,
  PlayCircle,
  Users,
} from '@phosphor-icons/react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import { ApiError, apiFetch } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { cn } from '@/lib/cn';
import {
  formatShortDateVi,
  getRoleMeta,
  type AdminUserRecord,
  type UserRoleValue,
} from '@/lib/dashboard-types';

type RoleFilter = 'ALL' | UserRoleValue;

const ROLE_TABS: Array<{ key: RoleFilter; label: string }> = [
  { key: 'ALL', label: 'Tất cả' },
  { key: 'CUSTOMER', label: 'Người chơi' },
  { key: 'OWNER', label: 'Chủ sân' },
  { key: 'ADMIN', label: 'Quản trị viên' },
];

export default function AdminUsersPage() {
  const queryClient = useQueryClient();
  const { user: currentUser } = useAuth();
  const { pushToast } = useToast();

  const [roleFilter, setRoleFilter] = React.useState<RoleFilter>('ALL');
  const [searchInput, setSearchInput] = React.useState('');
  const [debouncedSearch, setDebouncedSearch] = React.useState('');

  React.useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const usersQuery = useQuery({
    queryKey: ['admin-users', roleFilter, debouncedSearch],
    queryFn: () => {
      const params = new URLSearchParams();
      if (roleFilter !== 'ALL') params.set('role', roleFilter);
      if (debouncedSearch) params.set('search', debouncedSearch);
      const qs = params.toString();
      return apiFetch<AdminUserRecord[]>(`/api/admin/users${qs ? `?${qs}` : ''}`);
    },
  });

  const updateUserMutation = useMutation({
    mutationFn: ({
      userId,
      body,
    }: {
      userId: string;
      action: 'toggleActive' | 'promoteOwner';
      body: { isActive?: boolean; role?: 'OWNER' };
    }) =>
      apiFetch<AdminUserRecord>(
        `/api/admin/users/${encodeURIComponent(userId)}`,
        {
          method: 'PATCH',
          body,
        },
      ),
    onSuccess: (updated, variables) => {
      if (variables.action === 'promoteOwner') {
        pushToast({
          type: 'success',
          title: 'Đã nâng cấp lên Chủ sân',
          description: `${updated.fullName} (${updated.email}) hiện có quyền truy cập Kênh Chủ Sân.`,
        });
      } else {
        pushToast({
          type: 'success',
          title: updated.isActive
            ? 'Đã mở khóa tài khoản'
            : 'Đã khóa tài khoản',
          description: `${updated.fullName} (${updated.email})`,
        });
      }
      void queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
    onError: (error) => {
      pushToast({
        type: 'error',
        title: 'Không thể cập nhật tài khoản',
        description:
          error instanceof ApiError ? error.message : 'Vui lòng thử lại.',
      });
    },
  });

  const users = usersQuery.data ?? [];

  return (
    <div className="flex flex-col gap-5">
      {/* Header & Search */}
      <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-soft">
        <div>
          <h1 className="font-heading text-2xl font-bold text-foreground sm:text-3xl">
            Quản lý người dùng
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Tìm kiếm tài khoản theo họ tên/email, khóa hoặc mở khóa đăng nhập, và nâng cấp người chơi lên Chủ sân chỉ với 1 lần nhấn.
          </p>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 sm:max-w-md">
            <MagnifyingGlass
              size={18}
              weight="bold"
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground"
            />
            <input
              type="search"
              aria-label="Tìm người dùng theo tên hoặc email"
              placeholder="Tìm theo họ tên hoặc email..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-border bg-card pl-10 pr-4 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
          </div>

          <div
            role="tablist"
            aria-label="Lọc vai trò người dùng"
            className="flex gap-2 overflow-x-auto pb-1"
          >
            {ROLE_TABS.map((tab) => {
              const active = roleFilter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setRoleFilter(tab.key)}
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
        </div>
      </div>

      {/* Users List */}
      {usersQuery.isLoading ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-24 w-full rounded-2xl" />
          <Skeleton className="h-24 w-full rounded-2xl" />
        </div>
      ) : usersQuery.isError ? (
        <Card className="border-destructive/40 p-6 text-center">
          <p className="text-sm font-semibold text-foreground">
            Không thể tải danh sách người dùng.
          </p>
          <Button
            variant="outline"
            className="mt-3"
            onClick={() => void usersQuery.refetch()}
          >
            Thử lại
          </Button>
        </Card>
      ) : users.length === 0 ? (
        <Card className="p-8 text-center">
          <div className="mx-auto flex max-w-md flex-col items-center gap-2">
            <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
              <Users size={24} weight="bold" />
            </span>
            <p className="font-heading text-xl font-bold text-foreground">
              Không tìm thấy tài khoản phù hợp
            </p>
            <p className="text-sm text-muted-foreground">
              Thử đổi từ khóa tìm kiếm hoặc chọn bộ lọc vai trò khác.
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
                    <th className="px-4 py-3 font-semibold">Người dùng</th>
                    <th className="px-4 py-3 font-semibold">Vai trò</th>
                    <th className="px-4 py-3 font-semibold">Trạng thái</th>
                    <th className="px-4 py-3 font-semibold">Ngày tham gia</th>
                    <th className="px-4 py-3 text-right font-semibold">
                      Thao tác
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {users.map((item) => {
                    const roleMeta = getRoleMeta(item.role);
                    const isSelf = currentUser?.id === item.id;
                    const isMutating =
                      updateUserMutation.isPending &&
                      updateUserMutation.variables?.userId === item.id;

                    return (
                      <tr
                        key={item.id}
                        className="transition-colors hover:bg-muted/30"
                      >
                        <td className="px-4 py-3.5 align-top">
                          <p className="font-semibold text-foreground">
                            {item.fullName}{' '}
                            {isSelf ? (
                              <span className="text-xs font-normal text-muted-foreground">
                                (Bạn)
                              </span>
                            ) : null}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {item.email}
                          </p>
                          {item.phone ? (
                            <p className="text-xs text-muted-foreground">
                              {item.phone}
                            </p>
                          ) : null}
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <Badge variant={roleMeta.variant}>
                            {roleMeta.label}
                          </Badge>
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <Badge
                            variant={item.isActive ? 'available' : 'destructive'}
                          >
                            {item.isActive ? (
                              <>
                                <CheckCircle size={12} weight="fill" />
                                <span>Đang hoạt động</span>
                              </>
                            ) : (
                              <span>Đã khóa</span>
                            )}
                          </Badge>
                        </td>
                        <td className="px-4 py-3.5 align-top text-xs text-muted-foreground">
                          {formatShortDateVi(item.createdAt)}
                        </td>
                        <td className="px-4 py-3.5 align-top text-right">
                          <div className="flex flex-wrap justify-end gap-2">
                            {item.role === 'CUSTOMER' ? (
                              <Button
                                variant="primary"
                                size="sm"
                                isLoading={
                                  isMutating &&
                                  updateUserMutation.variables?.action ===
                                    'promoteOwner'
                                }
                                onClick={() =>
                                  updateUserMutation.mutate({
                                    userId: item.id,
                                    action: 'promoteOwner',
                                    body: { role: 'OWNER' },
                                  })
                                }
                              >
                                <ArrowFatLinesUp size={16} weight="bold" />
                                <span>Nâng lên Chủ sân</span>
                              </Button>
                            ) : null}

                            <Button
                              variant={item.isActive ? 'outline' : 'accent'}
                              size="sm"
                              disabled={isSelf}
                              isLoading={
                                isMutating &&
                                updateUserMutation.variables?.action ===
                                  'toggleActive'
                              }
                              onClick={() =>
                                updateUserMutation.mutate({
                                  userId: item.id,
                                  action: 'toggleActive',
                                  body: { isActive: !item.isActive },
                                })
                              }
                            >
                              {item.isActive ? (
                                <>
                                  <PauseCircle size={16} weight="bold" />
                                  <span>Khóa</span>
                                </>
                              ) : (
                                <>
                                  <PlayCircle size={16} weight="bold" />
                                  <span>Mở khóa</span>
                                </>
                              )}
                            </Button>
                          </div>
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
            {users.map((item) => {
              const roleMeta = getRoleMeta(item.role);
              const isSelf = currentUser?.id === item.id;
              const isMutating =
                updateUserMutation.isPending &&
                updateUserMutation.variables?.userId === item.id;

              return (
                <Card key={item.id}>
                  <CardContent className="flex flex-col gap-3 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-foreground">
                          {item.fullName} {isSelf ? '(Bạn)' : ''}
                        </p>
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          <Badge variant={roleMeta.variant}>
                            {roleMeta.label}
                          </Badge>
                          <Badge
                            variant={item.isActive ? 'available' : 'destructive'}
                          >
                            {item.isActive ? 'Đang hoạt động' : 'Đã khóa'}
                          </Badge>
                        </div>
                      </div>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {formatShortDateVi(item.createdAt)}
                      </span>
                    </div>

                    <div className="flex flex-col gap-1 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5">
                        <EnvelopeSimple size={13} />
                        <span className="truncate">{item.email}</span>
                      </span>
                      {item.phone ? (
                        <span className="inline-flex items-center gap-1.5">
                          <Phone size={13} />
                          <span>{item.phone}</span>
                        </span>
                      ) : null}
                    </div>

                    <div className="flex flex-col gap-2 border-t border-border pt-3">
                      {item.role === 'CUSTOMER' ? (
                        <Button
                          variant="primary"
                          size="sm"
                          className="w-full"
                          isLoading={
                            isMutating &&
                            updateUserMutation.variables?.action ===
                              'promoteOwner'
                          }
                          onClick={() =>
                            updateUserMutation.mutate({
                              userId: item.id,
                              action: 'promoteOwner',
                              body: { role: 'OWNER' },
                            })
                          }
                        >
                          <ArrowFatLinesUp size={16} weight="bold" />
                          <span>Nâng lên Chủ sân</span>
                        </Button>
                      ) : null}

                      <Button
                        variant={item.isActive ? 'outline' : 'accent'}
                        size="sm"
                        className="w-full"
                        disabled={isSelf}
                        isLoading={
                          isMutating &&
                          updateUserMutation.variables?.action === 'toggleActive'
                        }
                        onClick={() =>
                          updateUserMutation.mutate({
                            userId: item.id,
                            action: 'toggleActive',
                            body: { isActive: !item.isActive },
                          })
                        }
                      >
                        {item.isActive ? (
                          <>
                            <PauseCircle size={16} weight="bold" />
                            <span>Khóa tài khoản</span>
                          </>
                        ) : (
                          <>
                            <PlayCircle size={16} weight="bold" />
                            <span>Mở khóa tài khoản</span>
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
