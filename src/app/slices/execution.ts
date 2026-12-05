import type { ExecutionStatus } from "../../types/execution";

/** Run lifecycle state. Owned by ExecutionService (P4-04); feature work adds actions here. */
export interface ExecutionSlice {
  status: ExecutionStatus;
  lastDurationMs: number | null;
}

export function createExecutionSlice(): ExecutionSlice {
  return { status: "Idle", lastDurationMs: null };
}

/** Slice actions. Empty until P4-04 adds the run lifecycle transitions. */
export const executionActions = {} as const;
