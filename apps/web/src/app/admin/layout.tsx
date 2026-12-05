'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Buildings,
  ChartLineUp,
  Scales,
  ShieldCheck,
  Tag,
  Users,
} from '@phosphor-icons/react';
import { UserRole } from '@pickleslot/shared';
import {
  PortalShell,
  type PortalNavItem,
} from '@/components/dashboard/portal-shell';
import { apiFetch } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import type { AdminAnalyticsResponse } from '@/lib/dashboard-types';

export default function AdminPortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user } = useAuth();
  const isAdmin = user?.role === UserRole.ADMIN;

  const summaryQuery = useQuery({
    queryKey: ['admin-analytics-badges'],
    queryFn: () => apiFetch<AdminAnalyticsResponse>('/api/admin/analytics'),
    enabled: isAdmin,
    refetchInterval: 30_000,
  });

  const pendingVenuesCount = summaryQuery.data?.pendingVenuesCount ?? 0;
  const unresolvedLatePaymentsCount =
    summaryQuery.data?.unresolvedLatePaymentsCount ?? 0;

  const navItems = React.useMemo<PortalNavItem[]>(
    () => [
      {
        href: '/admin',
        label: 'Tổng quan nền tảng',
        shortLabel: 'Tổng quan',
        icon: ChartLineUp,
        matchExact: true,
      },
      {
        href: '/admin/venues',
        label: 'Duyệt cụm sân',
        shortLabel: 'Duyệt sân',
        icon: Buildings,
        badgeCount: pendingVenuesCount,
        badgeVariant: 'held',
      },
      {
        href: '/admin/users',
        label: 'Quản lý người dùng',
        shortLabel: 'Người dùng',
        icon: Users,
      },
      {
        href: '/admin/promotions',
        label: 'Khuyến mãi toàn sàn',
        shortLabel: 'Ưu đãi',
        icon: Tag,
      },
      {
        href: '/admin/reconciliation',
        label: 'Đối soát hoàn tiền',
        shortLabel: 'Đối soát',
        icon: Scales,
        badgeCount: unresolvedLatePaymentsCount,
        badgeVariant: 'destructive',
      },
    ],
    [pendingVenuesCount, unresolvedLatePaymentsCount],
  );

  return (
    <PortalShell
      portalTitle="Quản trị PickleSlot"
      portalSubtitle="Duyệt cụm sân, người dùng & đối soát tài chính"
      portalBadgeLabel="Quản trị viên"
      portalIcon={ShieldCheck}
      allowedRoles={[UserRole.ADMIN]}
      navItems={navItems}
    >
      {children}
    </PortalShell>
  );
}
