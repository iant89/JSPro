/** What a destructive operation is about to remove. The UI turns this into a dialog. */
export type ConfirmRequest =
  | { kind: "delete-file"; name: string; path: string }
  | { kind: "delete-folder"; name: string; path: string; descendantCount: number }
  | { kind: "delete-project"; name: string; fileCount: number }
  | { kind: "clear-timeline"; eventCount: number };

/** Resolves true to proceed. Anything else (false, a rejection) cancels the operation. */
export type ConfirmHandler = (request: ConfirmRequest) => Promise<boolean>;

/**
 * Indirection so services can be built before the dialog UI exists (P3-07 registers it).
 * With no handler registered every destructive operation is declined: never delete unconfirmed.
 */
export class ConfirmationGate {
  private handler: ConfirmHandler | null = null;

  /** Registers the handler. Returns a function that removes it again. */
  setHandler(handler: ConfirmHandler): () => void {
    this.handler = handler;
    return () => {
      if (this.handler === handler) this.handler = null;
    };
  }

  readonly confirm: ConfirmHandler = async (request) => {
    if (this.handler === null) return false;
    try {
      return (await this.handler(request)) === true;
    } catch {
      return false;
    }
  };
}
