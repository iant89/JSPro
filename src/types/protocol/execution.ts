import type { ExecutionTrace } from "../debugger";
import type { ConsoleEntry, RunResult, RuntimeError } from "../execution";
import type { RunId } from "../ids";
import type { ProtocolMessage } from "./common";
import type { TranspiledModule } from "./compiler";

/**
 * Main thread <-> Execution worker. A fresh worker is created per run and
 * terminated on Stop or completion. It never loads `typescript`.
 */

export interface RunRequest extends ProtocolMessage<"run"> {
  runId: RunId;
  modules: TranspiledModule[];
  entryPath: string;
  /** Present only for record-and-replay runs. */
  trace?: { stepLimit: number };
}

export type ExecutionRequest = RunRequest;

export interface ReadyEvent extends ProtocolMessage<"ready"> {
  runId: RunId;
}

export interface ConsoleEvent extends ProtocolMessage<"console"> {
  entry: ConsoleEntry;
}

export interface RuntimeErrorEvent extends ProtocolMessage<"runtimeError"> {
  runId: RunId;
  error: RuntimeError;
}

export interface RunFinishedEvent extends ProtocolMessage<"runFinished"> {
  result: RunResult;
  trace?: ExecutionTrace;
}

export type ExecutionEvent = ReadyEvent | ConsoleEvent | RuntimeErrorEvent | RunFinishedEvent;
