import { DiscountType } from '@pickleslot/shared';

export type DiscountTypeLike = DiscountType | `${DiscountType}`;

export interface DiscountPromoInput {
  discountType: DiscountTypeLike;
  discountValue: number;
  maxDiscountVnd: number | null;
}

export interface AutoCampaignCandidate extends DiscountPromoInput {
  id: string;
  venueId: string | null;
  minBookingAmountVnd: number;
  createdAt: Date;
}

export function computeDiscountVnd(
  subtotalVnd: number,
  promo: DiscountPromoInput,
): number {
  const safeSubtotal = Math.max(0, Math.floor(subtotalVnd));
  if (safeSubtotal === 0 || promo.discountValue <= 0) {
    return 0;
  }

  let discount: number;
  if (promo.discountType === DiscountType.PERCENTAGE) {
    const raw = Math.floor((safeSubtotal * promo.discountValue) / 100);
    discount =
      promo.maxDiscountVnd !== null
        ? Math.min(raw, Math.max(0, Math.floor(promo.maxDiscountVnd)))
        : raw;
  } else {
    discount = Math.floor(promo.discountValue);
  }

  return Math.max(0, Math.min(discount, safeSubtotal));
}

export function selectBestAutoCampaign<T extends AutoCampaignCandidate>(
  subtotalVnd: number,
  campaigns: T[],
): { campaign: T; discountAmountVnd: number } | null {
  let best: { campaign: T; discountAmountVnd: number } | null = null;

  for (const campaign of campaigns) {
    if (subtotalVnd < campaign.minBookingAmountVnd) {
      continue;
    }

    const discountAmountVnd = computeDiscountVnd(subtotalVnd, campaign);
    if (discountAmountVnd <= 0) {
      continue;
    }

    if (!best) {
      best = { campaign, discountAmountVnd };
      continue;
    }

    if (discountAmountVnd !== best.discountAmountVnd) {
      if (discountAmountVnd > best.discountAmountVnd) {
        best = { campaign, discountAmountVnd };
      }
      continue;
    }

    const candidateIsVenue = campaign.venueId !== null;
    const bestIsVenue = best.campaign.venueId !== null;
    if (candidateIsVenue !== bestIsVenue) {
      if (candidateIsVenue) {
        best = { campaign, discountAmountVnd };
      }
      continue;
    }

    const candidateCreatedAt = campaign.createdAt.getTime();
    const bestCreatedAt = best.campaign.createdAt.getTime();
    if (candidateCreatedAt !== bestCreatedAt) {
      if (candidateCreatedAt > bestCreatedAt) {
        best = { campaign, discountAmountVnd };
      }
      continue;
    }

    if (campaign.id < best.campaign.id) {
      best = { campaign, discountAmountVnd };
    }
  }

  return best;
}
