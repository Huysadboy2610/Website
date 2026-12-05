import { DiscountType } from '@pickleslot/shared';
import {
  AutoCampaignCandidate,
  computeDiscountVnd,
  selectBestAutoCampaign,
} from './discount-calculator';

describe('discount-calculator', () => {
  describe('computeDiscountVnd', () => {
    it('computes PERCENTAGE discount without cap using integer floor', () => {
      expect(
        computeDiscountVnd(200_000, {
          discountType: DiscountType.PERCENTAGE,
          discountValue: 15,
          maxDiscountVnd: null,
        }),
      ).toBe(30_000);

      expect(
        computeDiscountVnd(100_005, {
          discountType: DiscountType.PERCENTAGE,
          discountValue: 15,
          maxDiscountVnd: null,
        }),
      ).toBe(15_000);
    });

    it('caps PERCENTAGE discount at maxDiscountVnd when exceeded', () => {
      expect(
        computeDiscountVnd(400_000, {
          discountType: DiscountType.PERCENTAGE,
          discountValue: 20,
          maxDiscountVnd: 50_000,
        }),
      ).toBe(50_000);

      expect(
        computeDiscountVnd(150_000, {
          discountType: DiscountType.PERCENTAGE,
          discountValue: 20,
          maxDiscountVnd: 50_000,
        }),
      ).toBe(30_000);
    });

    it('caps PERCENTAGE discount at subtotalVnd', () => {
      expect(
        computeDiscountVnd(20_000, {
          discountType: DiscountType.PERCENTAGE,
          discountValue: 120,
          maxDiscountVnd: null,
        }),
      ).toBe(20_000);
    });

    it('computes FIXED_VND discount and caps it at subtotalVnd', () => {
      expect(
        computeDiscountVnd(200_000, {
          discountType: DiscountType.FIXED_VND,
          discountValue: 50_000,
          maxDiscountVnd: null,
        }),
      ).toBe(50_000);

      expect(
        computeDiscountVnd(160_000, {
          discountType: DiscountType.FIXED_VND,
          discountValue: 250_000,
          maxDiscountVnd: null,
        }),
      ).toBe(160_000);
    });

    it('returns 0 for zero or negative subtotal/discount values', () => {
      expect(
        computeDiscountVnd(0, {
          discountType: DiscountType.FIXED_VND,
          discountValue: 50_000,
          maxDiscountVnd: null,
        }),
      ).toBe(0);

      expect(
        computeDiscountVnd(-10_000, {
          discountType: DiscountType.PERCENTAGE,
          discountValue: 20,
          maxDiscountVnd: 50_000,
        }),
      ).toBe(0);

      expect(
        computeDiscountVnd(200_000, {
          discountType: DiscountType.FIXED_VND,
          discountValue: 0,
          maxDiscountVnd: null,
        }),
      ).toBe(0);
    });
  });

  describe('selectBestAutoCampaign', () => {
    const baseDate = new Date('2026-12-01T00:00:00.000Z');

    const makeCampaign = (
      overrides: Partial<AutoCampaignCandidate> & { id: string },
    ): AutoCampaignCandidate => ({
      venueId: null,
      discountType: DiscountType.FIXED_VND,
      discountValue: 20_000,
      maxDiscountVnd: null,
      minBookingAmountVnd: 0,
      createdAt: baseDate,
      ...overrides,
    });

    it('returns null when there are no eligible campaigns', () => {
      expect(selectBestAutoCampaign(200_000, [])).toBeNull();

      const highMin = makeCampaign({
        id: 'c-min',
        minBookingAmountVnd: 300_000,
        discountValue: 50_000,
      });
      expect(selectBestAutoCampaign(200_000, [highMin])).toBeNull();
    });

    it('filters by minBookingAmountVnd and picks the highest discountAmountVnd', () => {
      const campaigns = [
        makeCampaign({
          id: 'c-low',
          discountType: DiscountType.PERCENTAGE,
          discountValue: 10,
          maxDiscountVnd: 50_000,
          minBookingAmountVnd: 0,
        }),
        makeCampaign({
          id: 'c-ineligible',
          discountType: DiscountType.FIXED_VND,
          discountValue: 100_000,
          minBookingAmountVnd: 500_000,
        }),
        makeCampaign({
          id: 'c-best',
          discountType: DiscountType.PERCENTAGE,
          discountValue: 25,
          maxDiscountVnd: 45_000,
          minBookingAmountVnd: 200_000,
        }),
      ];

      const result = selectBestAutoCampaign(200_000, campaigns);
      expect(result).not.toBeNull();
      expect(result!.campaign.id).toBe('c-best');
      expect(result!.discountAmountVnd).toBe(45_000);
    });

    it('breaks equal discount ties by preferring venue-specific over platform-wide', () => {
      const platformCampaign = makeCampaign({
        id: 'a-platform-newer',
        venueId: null,
        discountType: DiscountType.FIXED_VND,
        discountValue: 40_000,
        createdAt: new Date('2026-12-05T00:00:00.000Z'),
      });
      const venueCampaign = makeCampaign({
        id: 'z-venue-older',
        venueId: 'venue-1',
        discountType: DiscountType.PERCENTAGE,
        discountValue: 20,
        maxDiscountVnd: 40_000,
        createdAt: new Date('2026-12-01T00:00:00.000Z'),
      });

      const result1 = selectBestAutoCampaign(200_000, [platformCampaign, venueCampaign]);
      expect(result1?.campaign.id).toBe('z-venue-older');

      const result2 = selectBestAutoCampaign(200_000, [venueCampaign, platformCampaign]);
      expect(result2?.campaign.id).toBe('z-venue-older');
    });

    it('breaks equal discount and scope ties by newest createdAt desc, then id asc', () => {
      const older = makeCampaign({
        id: '00000000-0000-0000-0000-000000000001',
        venueId: 'venue-1',
        discountValue: 30_000,
        createdAt: new Date('2026-12-01T00:00:00.000Z'),
      });
      const newerB = makeCampaign({
        id: '00000000-0000-0000-0000-000000000003',
        venueId: 'venue-1',
        discountValue: 30_000,
        createdAt: new Date('2026-12-04T00:00:00.000Z'),
      });
      const newerA = makeCampaign({
        id: '00000000-0000-0000-0000-000000000002',
        venueId: 'venue-1',
        discountValue: 30_000,
        createdAt: new Date('2026-12-04T00:00:00.000Z'),
      });

      expect(selectBestAutoCampaign(200_000, [older, newerB])?.campaign.id).toBe(
        newerB.id,
      );
      expect(selectBestAutoCampaign(200_000, [newerB, older, newerA])?.campaign.id).toBe(
        newerA.id,
      );
    });
  });
});
