import type { ConsoleEntry, RuntimeError } from "../execution";
import type { ProtocolMessage } from "./common";

/**
 * Preview iframe -> main thread. The iframe has an opaque origin, so every
 * message carries the per-render token issued by PreviewService; messages with
 * a stale or unknown token are ignored.
 */

interface PreviewMessage<T extends string> extends ProtocolMessage<T> {
  source: "jspro-preview";
  renderToken: string;
}

export interface PreviewConsoleMessage extends PreviewMessage<"previewConsole"> {
  entry: Omit<ConsoleEntry, "runId" | "origin">;
}

export interface PreviewErrorMessage extends PreviewMessage<"previewError"> {
  error: RuntimeError;
}

export interface PreviewLoadedMessage extends PreviewMessage<"previewLoaded"> {}

export type PreviewToHostMessage = PreviewConsoleMessage | PreviewErrorMessage | PreviewLoadedMessage;

export function isPreviewToHostMessage(data: unknown): data is PreviewToHostMessage {
  if (typeof data !== "object" || data === null) return false;
  const candidate = data as Partial<PreviewMessage<string>>;
  return (
    candidate.source === "jspro-preview" &&
    typeof candidate.renderToken === "string" &&
    (candidate.type === "previewConsole" ||
      candidate.type === "previewError" ||
      candidate.type === "previewLoaded")
  );
}
