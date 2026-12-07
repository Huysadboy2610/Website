export type CourtTierKey = 'STANDARD' | 'VIP' | 'LUXURY';

export interface CourtTierInfo {
  key: CourtTierKey;
  label: string;
  shortLabel: string;
  perkTitle: string;
  perkDescription: string;
  surfaceLabel: string;
  priceRangeLabel: string;
}

export const COURT_TIERS: Record<CourtTierKey, CourtTierInfo> = {
  STANDARD: {
    key: 'STANDARD',
    label: 'Hạng Thường',
    shortLabel: 'Sân Thường',
    perkTitle: 'Mặt sân tiêu chuẩn thi đấu USAPA',
    perkDescription: 'Sân ngoài trời thoáng đãng, độ bám cao, đèn chiếu sáng chuẩn.',
    surfaceLabel: 'Ngoài trời (Outdoor)',
    priceRangeLabel: '160.000đ – 280.000đ/giờ',
  },
  VIP: {
    key: 'VIP',
    label: 'Hạng VIP',
    shortLabel: 'Sân VIP',
    perkTitle: 'Phục vụ nước uống miễn phí',
    perkDescription:
      'Mái che cao cấp chống nắng mưa, đèn LED chống chói & phục vụ nước uống miễn phí.',
    surfaceLabel: 'Có mái che (Covered)',
    priceRangeLabel: '220.000đ – 340.000đ/giờ',
  },
  LUXURY: {
    key: 'LUXURY',
    label: 'Hạng Luxury',
    shortLabel: 'Sân Luxury',
    perkTitle: 'Phục vụ nước uống & trái cây tươi',
    perkDescription:
      'Sân trong nhà điều hòa mát lạnh, lounge riêng biệt, phục vụ nước uống & trái cây tươi.',
    surfaceLabel: 'Trong nhà điều hòa (Indoor)',
    priceRangeLabel: '300.000đ – 420.000đ/giờ',
  },
};

export function inferCourtTier(court: {
  name: string;
  surfaceType?: string;
}): CourtTierInfo {
  const lower = court.name.toLowerCase();
  if (lower.includes('luxury') || court.surfaceType === 'INDOOR') {
    return COURT_TIERS.LUXURY;
  }
  if (lower.includes('vip') || court.surfaceType === 'COVERED') {
    return COURT_TIERS.VIP;
  }
  return COURT_TIERS.STANDARD;
}
