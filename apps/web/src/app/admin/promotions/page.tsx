'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { PromotionManager } from '@/components/dashboard/promotion-manager';
import { apiFetch } from '@/lib/api-client';
import type { AdminVenueRecord } from '@/lib/dashboard-types';

export default function AdminPromotionsPage() {
  const venuesQuery = useQuery({
    queryKey: ['admin-venues', 'ALL'],
    queryFn: () => apiFetch<AdminVenueRecord[]>('/api/admin/venues'),
  });

  const venueOptions = React.useMemo(
    () => (venuesQuery.data ?? []).map((v) => ({ id: v.id, name: v.name })),
    [venuesQuery.data],
  );

  return (
    <PromotionManager
      mode="admin"
      venues={venueOptions}
      isVenuesLoading={venuesQuery.isLoading}
    />
  );
}
