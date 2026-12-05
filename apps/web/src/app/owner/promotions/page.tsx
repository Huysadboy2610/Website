'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { PromotionManager } from '@/components/dashboard/promotion-manager';
import { apiFetch } from '@/lib/api-client';
import type { OwnerVenueRecord } from '@/lib/dashboard-types';

export default function OwnerPromotionsPage() {
  const venuesQuery = useQuery({
    queryKey: ['owner-venues'],
    queryFn: () => apiFetch<OwnerVenueRecord[]>('/api/owner/venues'),
  });

  const venueOptions = React.useMemo(
    () => (venuesQuery.data ?? []).map((v) => ({ id: v.id, name: v.name })),
    [venuesQuery.data],
  );

  return (
    <PromotionManager
      mode="owner"
      venues={venueOptions}
      isVenuesLoading={venuesQuery.isLoading}
    />
  );
}
