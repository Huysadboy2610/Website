import {
  evaluatePricingCoverage,
  formatMinutesToHhmm,
  generateHalfHourOptions,
  parseHhmmToMinutes,
  suggestNextGapRule,
} from './pricing-coverage';

describe('pricing-coverage helper', () => {
  it('parses and formats 30-minute boundary HH:MM strings including 24:00', () => {
    expect(parseHhmmToMinutes('06:00')).toBe(360);
    expect(parseHhmmToMinutes('06:30')).toBe(390);
    expect(parseHhmmToMinutes('24:00')).toBe(1440);
    expect(parseHhmmToMinutes('06:15')).toBeNull();
    expect(parseHhmmToMinutes('25:00')).toBeNull();
    expect(formatMinutesToHhmm(1440)).toBe('24:00');
    expect(formatMinutesToHhmm(390)).toBe('06:30');
  });

  it('reports 100% coverage when contiguous rules fill [openTime, closeTime)', () => {
    const report = evaluatePricingCoverage('06:00', '22:00', [
      { startTime: '06:00', endTime: '17:00', pricePerHourVnd: 120000 },
      { startTime: '17:00', endTime: '22:00', pricePerHourVnd: 180000 },
    ]);

    expect(report.coveragePercent).toBe(100);
    expect(report.gaps).toHaveLength(0);
    expect(report.overlapIndices).toHaveLength(0);
    expect(report.isValidForDefault).toBe(true);
    expect(report.isValidForOverride).toBe(true);
    expect(report.segments.every((seg) => seg.kind === 'covered')).toBe(true);
  });

  it('detects gaps accurately and blocks venue-default save while allowing court override', () => {
    const report = evaluatePricingCoverage('06:00', '22:00', [
      { startTime: '06:00', endTime: '12:00', pricePerHourVnd: 100000 },
      { startTime: '18:00', endTime: '22:00', pricePerHourVnd: 180000 },
    ]);

    expect(report.coveredMinutes).toBe(600);
    expect(report.totalOperatingMinutes).toBe(960);
    expect(report.coveragePercent).toBe(62.5);
    expect(report.gaps).toEqual([
      {
        startMin: 720,
        endMin: 1080,
        startTime: '12:00',
        endTime: '18:00',
      },
    ]);
    expect(report.isValidForDefault).toBe(false);
    expect(report.isValidForOverride).toBe(true);
  });

  it('detects overlapping rules, out-of-bounds rules, and invalid prices', () => {
    const report = evaluatePricingCoverage('06:00', '22:00', [
      { startTime: '06:00', endTime: '14:00', pricePerHourVnd: 120000 },
      { startTime: '13:00', endTime: '22:00', pricePerHourVnd: 160000 },
      { startTime: '21:00', endTime: '23:00', pricePerHourVnd: 0 },
    ]);

    expect(report.overlapIndices).toEqual([0, 1]);
    expect(report.outOfBoundsIndices).toEqual([2]);
    expect(report.invalidPriceIndices).toEqual([2]);
    expect(report.isValidForDefault).toBe(false);
    expect(report.isValidForOverride).toBe(false);
  });

  it('suggests the first gap interval and generates half-hour options', () => {
    const suggested = suggestNextGapRule(
      '06:00',
      '22:00',
      [{ startTime: '06:00', endTime: '17:00', pricePerHourVnd: 120000 }],
      180000,
    );
    expect(suggested).toEqual({
      startTime: '17:00',
      endTime: '22:00',
      pricePerHourVnd: 180000,
    });

    const options = generateHalfHourOptions('06:00', '07:30');
    expect(options).toEqual(['06:00', '06:30', '07:00', '07:30']);
  });
});
