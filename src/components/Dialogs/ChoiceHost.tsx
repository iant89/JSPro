import { useEffect, useState } from "react";
import { useAppServices } from "../../app/StoreContext";
import type { ChoiceRequest } from "../../services/workspace/ChoiceGate";
import { ConfirmDialog } from "./ConfirmDialog";

interface Pending {
  request: ChoiceRequest;
  resolve: (id: string | null) => void;
}

/** Shows the question a service asked through `workspace.choices`, one at a time. */
export function ChoiceHost() {
  const { workspace } = useAppServices();
  const [queue, setQueue] = useState<Pending[]>([]);

  useEffect(() => {
    const unregister = workspace.choices.setHandler(
      (request) => new Promise<string | null>((resolve) => setQueue((q) => [...q, { request, resolve }])),
    );
    return () => {
      unregister();
      // Anything still open is cancelled, never answered on the user's behalf.
      setQueue((q) => {
        for (const p of q) p.resolve(null);
        return [];
      });
    };
  }, [workspace]);

  const current = queue[0];
  if (current === undefined) return null;
  const answer = (id: string | null) => {
    current.resolve(id);
    setQueue((q) => q.slice(1));
  };
  return (
    <ConfirmDialog
      key={queue.length}
      title={current.request.title}
      message={current.request.message}
      actions={current.request.actions}
      {...(current.request.initialFocus !== undefined ? { initialFocus: current.request.initialFocus } : {})}
      onChoose={answer}
      onCancel={() => answer(null)}
    />
  );
}
