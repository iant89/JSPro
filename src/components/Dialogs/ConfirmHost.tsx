import { useEffect, useRef, useState } from "react";
import { useAppServices } from "../../app/StoreContext";
import type { ConfirmRequest } from "../../services/files/confirm";
import { ConfirmDialog } from "./ConfirmDialog";

interface Pending {
  request: ConfirmRequest;
  resolve: (ok: boolean) => void;
}

function describe(request: ConfirmRequest): { title: string; message: string } {
  switch (request.kind) {
    case "delete-file":
      return { title: `Delete ${request.name}?`, message: `"${request.path}" will be permanently deleted. This can't be undone.` };
    case "delete-folder": {
      const n = request.descendantCount;
      const inside = n === 0 ? "It is empty." : `It contains ${n} ${n === 1 ? "item" : "items"}, which will be deleted too.`;
      return { title: `Delete folder ${request.name}?`, message: `"${request.path}" will be permanently deleted. ${inside} This can't be undone.` };
    }
    case "delete-project":
      return {
        title: `Delete project ${request.name}?`,
        message: `The project and its ${request.fileCount} ${request.fileCount === 1 ? "file" : "files"} will be permanently deleted. This can't be undone.`,
      };
    case "clear-timeline": {
      const n = request.eventCount;
      return {
        title: "Clear the timeline?",
        message: `${n} ${n === 1 ? "event" : "events"} of this project's diagnostic history will be permanently deleted. This can't be undone.`,
      };
    }
  }
}

/**
 * Registers the FileService/ProjectService confirmation handler and shows a ConfirmDialog for
 * each destructive request. Only one question is shown at a time; a second request while one is
 * open is declined. Unmounting declines the open question.
 */
export function ConfirmHost() {
  const { workspace } = useAppServices();
  const [pending, setPending] = useState<Pending | null>(null);
  const pendingRef = useRef<Pending | null>(null);

  useEffect(() => {
    const remove = workspace.confirmations.setHandler(
      (request) =>
        new Promise<boolean>((resolve) => {
          if (pendingRef.current !== null) {
            resolve(false);
            return;
          }
          const next = { request, resolve };
          pendingRef.current = next;
          setPending(next);
        }),
    );
    return () => {
      remove();
      pendingRef.current?.resolve(false);
      pendingRef.current = null;
    };
  }, [workspace]);

  if (pending === null) return null;
  const { title, message } = describe(pending.request);
  const settle = (ok: boolean) => {
    pending.resolve(ok);
    pendingRef.current = null;
    setPending(null);
  };
  return (
    <ConfirmDialog
      title={title}
      message={message}
      actions={[{ id: "delete", label: pending.request.kind === "clear-timeline" ? "Clear" : "Delete", tone: "danger" }]}
      onChoose={() => settle(true)}
      onCancel={() => settle(false)}
    />
  );
}
