export interface IdleGateEnv {
  requestAnimationFrame(cb: () => void): unknown;
  requestIdleCallback?(cb: () => void, opts: { timeout: number }): unknown;
  setTimeout(cb: () => void, ms: number): unknown;
}

const defaultEnv = (): IdleGateEnv => ({
  requestAnimationFrame: (cb) => window.requestAnimationFrame(() => cb()),
  requestIdleCallback:
    typeof window.requestIdleCallback === "function"
      ? (cb, opts) => window.requestIdleCallback(() => cb(), opts)
      : undefined,
  setTimeout: (cb, ms) => window.setTimeout(cb, ms),
});

/**
 * Resolves after the first frames have painted and the browser is idle, so the Compiler worker
 * (about 5.9 MB with lib.dom) is never fetched or parsed while the app is booting. Safari has no
 * requestIdleCallback, so it falls back to a short timer. Never rejects and never waits longer than
 * `maxWaitMs` once the frames have painted.
 */
export function afterFirstPaintAndIdle(maxWaitMs = 2000, env: IdleGateEnv = defaultEnv()): Promise<void> {
  return new Promise<void>((resolve) => {
    env.requestAnimationFrame(() => {
      // Two frames: the first commits React's render, the second is after it has been painted.
      env.requestAnimationFrame(() => {
        if (env.requestIdleCallback !== undefined) env.requestIdleCallback(() => resolve(), { timeout: maxWaitMs });
        else env.setTimeout(() => resolve(), 200);
      });
    });
  });
}
