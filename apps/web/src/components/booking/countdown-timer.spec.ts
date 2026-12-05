import {
  computeRemainingSeconds,
  formatCountdown,
  getCountdownTone,
} from './countdown-timer';

describe('countdown-timer pure helpers', () => {
  describe('computeRemainingSeconds', () => {
    it('computes whole remaining seconds using floor without negative drift', () => {
      const expiresAt = '2026-12-10T10:10:00.000Z';

      expect(
        computeRemainingSeconds(expiresAt, Date.parse('2026-12-10T10:00:00.000Z')),
      ).toBe(600);

      // Sub-second remainder floors down
      expect(
        computeRemainingSeconds(expiresAt, Date.parse('2026-12-10T10:09:58.200Z')),
      ).toBe(1);

      expect(
        computeRemainingSeconds(expiresAt, Date.parse('2026-12-10T10:09:59.500Z')),
      ).toBe(0);
    });

    it('clamps to 0 when current time is at or past expiresAt', () => {
      const expiresAt = '2026-12-10T10:10:00.000Z';

      expect(
        computeRemainingSeconds(expiresAt, Date.parse('2026-12-10T10:10:00.000Z')),
      ).toBe(0);

      expect(
        computeRemainingSeconds(expiresAt, Date.parse('2026-12-10T10:15:30.000Z')),
      ).toBe(0);
    });

    it('returns 0 safely for invalid ISO timestamps or non-finite nowMs', () => {
      expect(computeRemainingSeconds('not-a-date', Date.now())).toBe(0);
      expect(computeRemainingSeconds('2026-12-10T10:10:00.000Z', Number.NaN)).toBe(
        0,
      );
    });
  });

  describe('formatCountdown', () => {
    it('formats seconds as zero-padded MM:SS', () => {
      expect(formatCountdown(600)).toBe('10:00');
      expect(formatCountdown(119)).toBe('01:59');
      expect(formatCountdown(65)).toBe('01:05');
      expect(formatCountdown(9)).toBe('00:09');
      expect(formatCountdown(0)).toBe('00:00');
    });

    it('handles negative, fractional, or invalid values safely', () => {
      expect(formatCountdown(-15)).toBe('00:00');
      expect(formatCountdown(59.9)).toBe('00:59');
      expect(formatCountdown(Number.NaN)).toBe('00:00');
    });
  });

  describe('getCountdownTone', () => {
    it('returns expired at 0, warning below 120s, and normal at or above 120s', () => {
      expect(getCountdownTone(0)).toBe('expired');
      expect(getCountdownTone(-1)).toBe('expired');
      expect(getCountdownTone(1)).toBe('warning');
      expect(getCountdownTone(119)).toBe('warning');
      expect(getCountdownTone(120)).toBe('normal');
      expect(getCountdownTone(600)).toBe('normal');
    });
  });
});
