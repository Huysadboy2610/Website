import {
  applySlotUpdateToCells,
  isSelectionValidDuration,
  reconcileSelectionAfterUpdate,
  toggleSlotSelection,
  type SelectedRange,
  type SlotCell,
} from './slot-selection';

function buildDayCells(
  count = 16,
  overrides: Partial<Record<number, SlotCell['status']>> = {},
): SlotCell[] {
  const baseMs = Date.parse('2026-12-10T06:00:00.000+07:00');
  const thirtyMinMs = 30 * 60 * 1000;

  return Array.from({ length: count }, (_, idx) => {
    const startMs = baseMs + idx * thirtyMinMs;
    const endMs = startMs + thirtyMinMs;
    const startTotalMin = 6 * 60 + idx * 30;
    const endTotalMin = startTotalMin + 30;
    const fmt = (m: number) =>
      `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

    return {
      startTime: new Date(startMs).toISOString(),
      endTime: new Date(endMs).toISOString(),
      localStartTime: fmt(startTotalMin),
      localEndTime: fmt(endTotalMin),
      status: overrides[idx] ?? 'AVAILABLE',
      originalPriceVnd: 100_000,
      discountedPriceVnd: 90_000,
      activeCampaignName: 'Khai trương -10%',
    };
  });
}

describe('slot-selection pure state helpers', () => {
  const courtA = 'court-a';
  const courtB = 'court-b';

  it('selects a default 60-minute block (2 contiguous cells) when tapping an available slot with next slot available', () => {
    const cells = buildDayCells(10);
    const result = toggleSlotSelection(null, courtA, 2, cells);

    expect(result.error).toBeUndefined();
    expect(result.selection).toEqual({
      courtId: courtA,
      startIndex: 2,
      endIndex: 3,
    });
    expect(isSelectionValidDuration(result.selection)).toBe(true);
  });

  it('selects a single 30-minute cell when the next slot is unavailable (so user can tap previous slot)', () => {
    const cells = buildDayCells(10, { 4: 'BOOKED' });
    const result = toggleSlotSelection(null, courtA, 3, cells);

    expect(result.error).toBeUndefined();
    expect(result.selection).toEqual({
      courtId: courtA,
      startIndex: 3,
      endIndex: 3,
    });
    expect(isSelectionValidDuration(result.selection)).toBe(false);

    const extended = toggleSlotSelection(result.selection, courtA, 2, cells);
    expect(extended.error).toBeUndefined();
    expect(extended.selection).toEqual({
      courtId: courtA,
      startIndex: 2,
      endIndex: 3,
    });
    expect(isSelectionValidDuration(extended.selection)).toBe(true);
  });

  it('ignores non-AVAILABLE cells and preserves current selection with Vietnamese error', () => {
    const cells = buildDayCells(10, { 5: 'HELD', 6: 'BOOKED', 7: 'BLOCKED', 0: 'PAST' });
    const existing: SelectedRange = { courtId: courtA, startIndex: 2, endIndex: 3 };

    for (const blockedIdx of [0, 5, 6, 7]) {
      const res = toggleSlotSelection(existing, courtA, blockedIdx, cells);
      expect(res.selection).toEqual(existing);
      expect(res.error).toBe('Khung giờ này không khả dụng');
    }
  });

  it('extends contiguous range forward and backward on the same court', () => {
    const cells = buildDayCells(12);
    const initial: SelectedRange = { courtId: courtA, startIndex: 4, endIndex: 5 };

    const forward = toggleSlotSelection(initial, courtA, 7, cells);
    expect(forward.error).toBeUndefined();
    expect(forward.selection).toEqual({
      courtId: courtA,
      startIndex: 4,
      endIndex: 7,
    });

    const backward = toggleSlotSelection(forward.selection, courtA, 2, cells);
    expect(backward.error).toBeUndefined();
    expect(backward.selection).toEqual({
      courtId: courtA,
      startIndex: 2,
      endIndex: 7,
    });
    expect(isSelectionValidDuration(backward.selection)).toBe(true);
  });

  it('deselects when tapping an already-selected boundary cell', () => {
    const cells = buildDayCells(10);
    const current: SelectedRange = { courtId: courtA, startIndex: 2, endIndex: 4 };

    expect(toggleSlotSelection(current, courtA, 2, cells)).toEqual({
      selection: null,
    });
    expect(toggleSlotSelection(current, courtA, 4, cells)).toEqual({
      selection: null,
    });
  });

  it('switches cleanly to a new default 60-minute selection when tapping a different court', () => {
    const cells = buildDayCells(10);
    const current: SelectedRange = { courtId: courtA, startIndex: 2, endIndex: 3 };

    const switched = toggleSlotSelection(current, courtB, 5, cells);
    expect(switched.error).toBeUndefined();
    expect(switched.selection).toEqual({
      courtId: courtB,
      startIndex: 5,
      endIndex: 6,
    });
  });

  it('rejects extending across a BOOKED or HELD slot', () => {
    const cellsBooked = buildDayCells(12, { 5: 'BOOKED' });
    const current: SelectedRange = { courtId: courtA, startIndex: 2, endIndex: 3 };

    const resBooked = toggleSlotSelection(current, courtA, 7, cellsBooked);
    expect(resBooked.selection).toEqual(current);
    expect(resBooked.error).toBe('Không thể chọn khung vắt ngang giờ đã có người đặt');

    const cellsHeld = buildDayCells(12, { 4: 'HELD' });
    const resHeld = toggleSlotSelection(current, courtA, 6, cellsHeld);
    expect(resHeld.selection).toEqual(current);
    expect(resHeld.error).toBe('Không thể chọn khung vắt ngang giờ đã có người đặt');
  });

  it('rejects ranges exceeding 240 minutes (> 8 cells) while allowing exact 8 cells', () => {
    const cells = buildDayCells(14);
    const current: SelectedRange = { courtId: courtA, startIndex: 1, endIndex: 2 };

    // 1..8 inclusive = 8 cells = 240 min (valid)
    const exactMax = toggleSlotSelection(current, courtA, 8, cells);
    expect(exactMax.error).toBeUndefined();
    expect(exactMax.selection).toEqual({ courtId: courtA, startIndex: 1, endIndex: 8 });
    expect(isSelectionValidDuration(exactMax.selection)).toBe(true);

    // 1..9 inclusive = 9 cells = 270 min (invalid)
    const overMax = toggleSlotSelection(exactMax.selection, courtA, 9, cells);
    expect(overMax.selection).toEqual(exactMax.selection);
    expect(overMax.error).toBe('Mỗi đơn đặt tối đa 4 tiếng (240 phút)');
  });

  it('validates duration boundaries in isSelectionValidDuration (60-240 min)', () => {
    expect(isSelectionValidDuration(null)).toBe(false);
    expect(isSelectionValidDuration({ courtId: courtA, startIndex: 2, endIndex: 2 })).toBe(false);
    expect(isSelectionValidDuration({ courtId: courtA, startIndex: 2, endIndex: 3 })).toBe(true);
    expect(isSelectionValidDuration({ courtId: courtA, startIndex: 0, endIndex: 7 })).toBe(true);
    expect(isSelectionValidDuration({ courtId: courtA, startIndex: 0, endIndex: 8 })).toBe(false);
  });

  it('reconcileSelectionAfterUpdate clears selection and flags invalidated when a selected cell becomes HELD or BOOKED', () => {
    const current: SelectedRange = { courtId: courtA, startIndex: 2, endIndex: 4 };

    // Unrelated court update does not invalidate
    const otherCourt = reconcileSelectionAfterUpdate(
      current,
      courtB,
      buildDayCells(10, { 3: 'HELD' }),
    );
    expect(otherCourt).toEqual({ selection: current, invalidated: false });

    // Non-overlapping cell becoming HELD does not invalidate
    const nonOverlapping = reconcileSelectionAfterUpdate(
      current,
      courtA,
      buildDayCells(10, { 6: 'HELD' }),
    );
    expect(nonOverlapping).toEqual({ selection: current, invalidated: false });

    // Selected cell flipping to HELD invalidates
    const invalidated = reconcileSelectionAfterUpdate(
      current,
      courtA,
      buildDayCells(10, { 3: 'HELD' }),
    );
    expect(invalidated).toEqual({ selection: null, invalidated: true });
  });

  it('applySlotUpdateToCells maps Socket.IO booking status events onto matching 30-min cells', () => {
    const cells = buildDayCells(10);
    const nowMs = Date.parse('2026-12-10T05:00:00.000+07:00');

    const heldResult = applySlotUpdateToCells(
      cells,
      {
        status: 'PENDING_PAYMENT',
        startTime: cells[2].startTime,
        endTime: cells[3].endTime,
      },
      nowMs,
    );
    expect(heldResult.updatedIndices).toEqual([2, 3]);
    expect(heldResult.cells[2].status).toBe('HELD');
    expect(heldResult.cells[3].status).toBe('HELD');
    expect(heldResult.cells[4].status).toBe('AVAILABLE');

    const releasedResult = applySlotUpdateToCells(
      heldResult.cells,
      {
        status: 'EXPIRED',
        startTime: cells[2].startTime,
        endTime: cells[3].endTime,
      },
      nowMs,
    );
    expect(releasedResult.updatedIndices).toEqual([2, 3]);
    expect(releasedResult.cells[2].status).toBe('AVAILABLE');
    expect(releasedResult.cells[3].status).toBe('AVAILABLE');
  });
});
