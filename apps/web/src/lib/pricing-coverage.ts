export interface PricingRuleInputItem {
  startTime: string;
  endTime: string;
  pricePerHourVnd: number;
}

export interface TimeInterval {
  startTime: string;
  endTime: string;
  startMin: number;
  endMin: number;
}

export interface CoverageSegment {
  startTime: string;
  endTime: string;
  startMin: number;
  endMin: number;
  kind: 'covered' | 'gap';
  pricePerHourVnd?: number;
}

export interface PricingCoverageReport {
  openMin: number;
  closeMin: number;
  totalOperatingMinutes: number;
  coveredMinutes: number;
  coveragePercent: number;
  gaps: TimeInterval[];
  segments: CoverageSegment[];
  overlapIndices: number[];
  outOfBoundsIndices: number[];
  invalidRangeIndices: number[];
  invalidPriceIndices: number[];
  isValidForDefault: boolean;
  isValidForOverride: boolean;
}

const HH_MM_REGEX = /^(?:(?:[01]\d|2[0-3]):[0-5]\d|24:00)$/;

export function parseHhmmToMinutes(hhmm: string): number | null {
  if (typeof hhmm !== 'string' || !HH_MM_REGEX.test(hhmm)) {
    return null;
  }
  const [hourStr, minuteStr] = hhmm.split(':');
  const hours = Number.parseInt(hourStr, 10);
  const minutes = Number.parseInt(minuteStr, 10);
  const total = hours * 60 + minutes;
  if (total < 0 || total > 1440 || total % 30 !== 0) {
    return null;
  }
  return total;
}

export function formatMinutesToHhmm(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(1440, Math.round(totalMinutes)));
  const hours = Math.floor(clamped / 60);
  const minutes = clamped % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

export function generateHalfHourOptions(
  openTime: string,
  closeTime: string,
): string[] {
  const openMin = parseHhmmToMinutes(openTime);
  const closeMin = parseHhmmToMinutes(closeTime);
  if (openMin === null || closeMin === null || openMin >= closeMin) {
    return [];
  }
  const options: string[] = [];
  for (let m = openMin; m <= closeMin; m += 30) {
    options.push(formatMinutesToHhmm(m));
  }
  return options;
}

export function evaluatePricingCoverage(
  openTime: string,
  closeTime: string,
  rules: PricingRuleInputItem[],
): PricingCoverageReport {
  const openMin = parseHhmmToMinutes(openTime) ?? 360;
  const closeMin = parseHhmmToMinutes(closeTime) ?? 1320;
  const totalOperatingMinutes = Math.max(0, closeMin - openMin);

  const invalidRangeIndices: number[] = [];
  const outOfBoundsIndices: number[] = [];
  const invalidPriceIndices: number[] = [];
  const overlapIndicesSet = new Set<number>();

  interface IndexedInterval {
    index: number;
    startMin: number;
    endMin: number;
    pricePerHourVnd: number;
  }

  const validIntervals: IndexedInterval[] = [];

  rules.forEach((rule, index) => {
    const startMin = parseHhmmToMinutes(rule.startTime);
    const endMin = parseHhmmToMinutes(rule.endTime);

    if (
      !Number.isInteger(rule.pricePerHourVnd) ||
      rule.pricePerHourVnd <= 0
    ) {
      invalidPriceIndices.push(index);
    }

    if (startMin === null || endMin === null || startMin >= endMin) {
      invalidRangeIndices.push(index);
      return;
    }

    if (startMin < openMin || endMin > closeMin) {
      outOfBoundsIndices.push(index);
      return;
    }

    validIntervals.push({
      index,
      startMin,
      endMin,
      pricePerHourVnd: rule.pricePerHourVnd,
    });
  });

  const sorted = [...validIntervals].sort(
    (a, b) => a.startMin - b.startMin || a.endMin - b.endMin,
  );

  for (let i = 1; i < sorted.length; i += 1) {
    if (sorted[i].startMin < sorted[i - 1].endMin) {
      overlapIndicesSet.add(sorted[i - 1].index);
      overlapIndicesSet.add(sorted[i].index);
    }
  }

  const gaps: TimeInterval[] = [];
  const segments: CoverageSegment[] = [];
  let cursor = openMin;
  let coveredMinutes = 0;

  for (const interval of sorted) {
    if (interval.startMin > cursor) {
      gaps.push({
        startMin: cursor,
        endMin: interval.startMin,
        startTime: formatMinutesToHhmm(cursor),
        endTime: formatMinutesToHhmm(interval.startMin),
      });
      segments.push({
        startMin: cursor,
        endMin: interval.startMin,
        startTime: formatMinutesToHhmm(cursor),
        endTime: formatMinutesToHhmm(interval.startMin),
        kind: 'gap',
      });
    }

    const effectiveStart = Math.max(cursor, interval.startMin);
    if (interval.endMin > effectiveStart) {
      coveredMinutes += interval.endMin - effectiveStart;
      segments.push({
        startMin: effectiveStart,
        endMin: interval.endMin,
        startTime: formatMinutesToHhmm(effectiveStart),
        endTime: formatMinutesToHhmm(interval.endMin),
        kind: 'covered',
        pricePerHourVnd: interval.pricePerHourVnd,
      });
      cursor = interval.endMin;
    }
  }

  if (cursor < closeMin) {
    gaps.push({
      startMin: cursor,
      endMin: closeMin,
      startTime: formatMinutesToHhmm(cursor),
      endTime: formatMinutesToHhmm(closeMin),
    });
    segments.push({
      startMin: cursor,
      endMin: closeMin,
      startTime: formatMinutesToHhmm(cursor),
      endTime: formatMinutesToHhmm(closeMin),
      kind: 'gap',
    });
  }

  const coveragePercent =
    totalOperatingMinutes === 0
      ? 0
      : Math.min(
          100,
          Math.round((coveredMinutes / totalOperatingMinutes) * 1000) / 10,
        );

  const overlapIndices = Array.from(overlapIndicesSet).sort((a, b) => a - b);
  const hasAnyError =
    invalidRangeIndices.length > 0 ||
    outOfBoundsIndices.length > 0 ||
    invalidPriceIndices.length > 0 ||
    overlapIndices.length > 0;

  const isValidForOverride = rules.length > 0 && !hasAnyError;
  const isValidForDefault =
    isValidForOverride &&
    totalOperatingMinutes > 0 &&
    gaps.length === 0 &&
    coveredMinutes === totalOperatingMinutes;

  return {
    openMin,
    closeMin,
    totalOperatingMinutes,
    coveredMinutes,
    coveragePercent,
    gaps,
    segments,
    overlapIndices,
    outOfBoundsIndices,
    invalidRangeIndices,
    invalidPriceIndices,
    isValidForDefault,
    isValidForOverride,
  };
}

export function suggestNextGapRule(
  openTime: string,
  closeTime: string,
  rules: PricingRuleInputItem[],
  defaultPriceVnd = 120_000,
): PricingRuleInputItem | null {
  const report = evaluatePricingCoverage(openTime, closeTime, rules);
  if (report.gaps.length === 0) {
    return null;
  }
  const firstGap = report.gaps[0];
  return {
    startTime: firstGap.startTime,
    endTime: firstGap.endTime,
    pricePerHourVnd: defaultPriceVnd,
  };
}
