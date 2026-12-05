'use client';

import * as React from 'react';
import {
  CalendarCheck,
  ChartLineUp,
  CurrencyCircleDollar,
  LockKey,
  Storefront,
  Tag,
} from '@phosphor-icons/react';
import { UserRole } from '@pickleslot/shared';
import {
  PortalShell,
  type PortalNavItem,
} from '@/components/dashboard/portal-shell';

const OWNER_NAV_ITEMS: PortalNavItem[] = [
  {
    href: '/owner',
    label: 'Tổng quan doanh thu',
    shortLabel: 'Tổng quan',
    icon: ChartLineUp,
    matchExact: true,
  },
  {
    href: '/owner/venues',
    label: 'Cụm sân & Sân con',
    shortLabel: 'Cụm sân',
    icon: Storefront,
  },
  {
    href: '/owner/pricing',
    label: 'Bảng giá khung giờ',
    shortLabel: 'Bảng giá',
    icon: CurrencyCircleDollar,
  },
  {
    href: '/owner/blocks',
    label: 'Chặn giờ sân',
    shortLabel: 'Chặn giờ',
    icon: LockKey,
  },
  {
    href: '/owner/promotions',
    label: 'Khuyến mãi',
    shortLabel: 'Ưu đãi',
    icon: Tag,
  },
  {
    href: '/owner/bookings',
    label: 'Đơn đặt sân',
    shortLabel: 'Đặt chỗ',
    icon: CalendarCheck,
  },
];

export default function OwnerPortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <PortalShell
      portalTitle="Kênh Chủ Sân"
      portalSubtitle="Vận hành cụm sân, bảng giá và doanh thu"
      portalBadgeLabel="Chủ sân"
      portalIcon={Storefront}
      allowedRoles={[UserRole.OWNER, UserRole.ADMIN]}
      navItems={OWNER_NAV_ITEMS}
    >
      {children}
    </PortalShell>
  );
}
