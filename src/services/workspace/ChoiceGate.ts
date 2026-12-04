export interface ChoiceAction {
  id: string;
  label: string;
  tone?: "default" | "primary" | "danger";
}

export interface ChoiceRequest {
  title: string;
  message: string;
  actions: readonly ChoiceAction[];
  /** Action id that gets initial focus. Defaults to Cancel. */
  initialFocus?: string;
}

/** Resolves the chosen action id, or null when the user cancelled. */
export type ChoiceHandler = (request: ChoiceRequest) => Promise<string | null>;

/**
 * Lets services ask the user a question before the dialog UI is mounted.
 * With no handler the answer is always "cancelled": nothing is ever decided on the user's behalf.
 */
export class ChoiceGate {
  private handler: ChoiceHandler | null = null;

  setHandler(handler: ChoiceHandler): () => void {
    this.handler = handler;
    return () => {
      if (this.handler === handler) this.handler = null;
    };
  }

  readonly choose = async (request: ChoiceRequest): Promise<string | null> => {
    if (this.handler === null) return null;
    try {
      const id = await this.handler(request);
      return id !== null && request.actions.some((a) => a.id === id) ? id : null;
    } catch {
      return null;
    }
  };
}
