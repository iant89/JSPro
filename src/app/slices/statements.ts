/** Statement navigation state for the Statements tab. Filled by statement analysis (P4-09). */
export interface StatementsSlice {
  count: number;
  activeIndex: number | null;
}

export function createStatementsSlice(): StatementsSlice {
  return { count: 0, activeIndex: null };
}

/** Slice actions. Empty until P4-09 adds First/Prev/Next/Last navigation. */
export const statementsActions = {} as const;
