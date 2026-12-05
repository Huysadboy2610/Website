export type SlotStatus = 'AVAILABLE' | 'HELD' | 'BOOKED' | 'BLOCKED' | 'PAST';

export interface SlotCell {
  startTime: string;
  endTime: string;
  localStartTime: string;
  localEndTime: string;
  status: SlotStatus;
  originalPriceVnd: number;
  discountedPriceVnd: number;
  activeCampaignName: string | null;
}

export interface SelectedRange {
  courtId: string;
  startIndex: number;
  endIndex: number;
}

export interface ToggleSlotResult {
  selection: SelectedRange | null;
  error?: string;
}

export interface ReconcileSelectionResult {
  selection: SelectedRange | null;
  invalidated: boolean;
}

export interface SlotUpdatePayload {
  status: string;
  startTime: string;
  endTime: string;
}

export const MIN_SLOT_CELLS = 2; // 60 minutes
export const MAX_SLOT_CELLS = 8; // 240 minutes

export function isSelectionValidDuration(
  selection: SelectedRange | null,
): boolean {
  if (!selection) {
    return false;
  }
  const count = selection.endIndex - selection.startIndex + 1;
  return count >= MIN_SLOT_CELLS && count <= MAX_SLOT_CELLS;
}

export function toggleSlotSelection(
  current: SelectedRange | null,
  courtId: string,
  tappedIndex: number,
  courtCells: SlotCell[],
): ToggleSlotResult {
  if (
    tappedIndex < 0 ||
    tappedIndex >= courtCells.length ||
    courtCells[tappedIndex]?.status !== 'AVAILABLE'
  ) {
    return {
      selection: current,
      error: 'Khung giờ này không khả dụng',
    };
  }

  // Starting a fresh selection or switching to a different court
  if (!current || current.courtId !== courtId) {
    const nextCell = courtCells[tappedIndex + 1];
    if (nextCell && nextCell.status === 'AVAILABLE') {
      return {
        selection: {
          courtId,
          startIndex: tappedIndex,
          endIndex: tappedIndex + 1,
        },
      };
    }

    return {
      selection: {
        courtId,
        startIndex: tappedIndex,
        endIndex: tappedIndex,
      },
    };
  }

  // Tapping an already-selected boundary deselects
  if (tappedIndex === current.startIndex || tappedIndex === current.endIndex) {
    return { selection: null };
  }

  // Tapping inside an existing range shrinks the end to tappedIndex
  if (tappedIndex > current.startIndex && tappedIndex < current.endIndex) {
    return {
      selection: {
        courtId,
        startIndex: current.startIndex,
        endIndex: tappedIndex,
      },
    };
  }

  const min = Math.min(current.startIndex, tappedIndex);
  const max = Math.max(current.endIndex, tappedIndex);

  for (let idx = min; idx <= max; idx += 1) {
    if (courtCells[idx]?.status !== 'AVAILABLE') {
      return {
        selection: current,
        error: 'Không thể chọn khung vắt ngang giờ đã có người đặt',
      };
    }
  }

  if (max - min + 1 > MAX_SLOT_CELLS) {
    return {
      selection: current,
      error: 'Mỗi đơn đặt tối đa 4 tiếng (240 phút)',
    };
  }

  return {
    selection: {
      courtId,
      startIndex: min,
      endIndex: max,
    },
  };
}

export function reconcileSelectionAfterUpdate(
  current: SelectedRange | null,
  courtId: string,
  updatedCells: SlotCell[],
): ReconcileSelectionResult {
  if (!current || current.courtId !== courtId) {
    return {
      selection: current,
      invalidated: false,
    };
  }

  for (let idx = current.startIndex; idx <= current.endIndex; idx += 1) {
    if (updatedCells[idx]?.status !== 'AVAILABLE') {
      return {
        selection: null,
        invalidated: true,
      };
    }
  }

  return {
    selection: current,
    invalidated: false,
  };
}

export function applySlotUpdateToCells(
  cells: SlotCell[],
  event: SlotUpdatePayload,
  nowMs = Date.now(),
): { cells: SlotCell[]; updatedIndices: number[] } {
  const eventStartMs = Date.parse(event.startTime);
  const eventEndMs = Date.parse(event.endTime);

  if (Number.isNaN(eventStartMs) || Number.isNaN(eventEndMs)) {
    return { cells, updatedIndices: [] };
  }

  const updatedIndices: number[] = [];
  const nextCells = cells.map((cell, index) => {
    const cellStartMs = Date.parse(cell.startTime);
    const cellEndMs = Date.parse(cell.endTime);

    if (!(cellStartMs < eventEndMs && cellEndMs > eventStartMs)) {
      return cell;
    }

    let nextStatus: SlotStatus = cell.status;
    if (event.status === 'PENDING_PAYMENT') {
      nextStatus = 'HELD';
    } else if (event.status === 'CONFIRMED') {
      nextStatus = 'BOOKED';
    } else if (event.status === 'EXPIRED' || event.status === 'CANCELLED') {
      if (cell.status !== 'BLOCKED') {
        nextStatus = cellStartMs <= nowMs ? 'PAST' : 'AVAILABLE';
      }
    }

    if (nextStatus !== cell.status) {
      updatedIndices.push(index);
      return { ...cell, status: nextStatus };
    }

    return cell;
  });

  return { cells: nextCells, updatedIndices };
}
