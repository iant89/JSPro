/** Problem counts for the Problems tab and dock badge. Filled by DiagnosticService (P4-07). */
export interface DiagnosticsSlice {
  counts: { error: number; warning: number; info: number };
}

export function createDiagnosticsSlice(): DiagnosticsSlice {
  return { counts: { error: 0, warning: 0, info: 0 } };
}

/** Slice actions. Empty until P4-07 and P4-08 add diagnostic updates. */
export const diagnosticsActions = {} as const;
