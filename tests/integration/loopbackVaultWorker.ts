import type { VaultReply, VaultRequest } from "../../src/types/protocol/vault";
import { VaultEngine, type VaultEngineDeps } from "../../src/services/vault/vaultEngine";
import type { VaultWorkerLike } from "../../src/services/vault/VaultClient";

/**
 * Runs a VaultEngine in-process behind the worker interface, cloning every message the way
 * `postMessage` does. Used by tests (and any environment without module workers) so the client's
 * real code paths run without a real Worker.
 */
export class LoopbackVaultWorker implements VaultWorkerLike {
  onmessage: ((e: MessageEvent<VaultReply>) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  readonly engine: VaultEngine;
  private terminated = false;

  constructor(deps: VaultEngineDeps = {}, private readonly log?: (direction: "to" | "from", message: unknown) => void) {
    this.engine = new VaultEngine(deps);
  }

  postMessage(message: VaultRequest): void {
    if (this.terminated) return;
    const cloned = structuredClone(message);
    this.log?.("to", cloned);
    void this.engine.handle(cloned).then((reply) => {
      if (this.terminated || reply === null) return;
      const out = structuredClone(reply);
      this.log?.("from", out);
      this.onmessage?.({ data: out } as MessageEvent<VaultReply>);
    });
  }

  terminate(): void {
    this.terminated = true;
  }
}
