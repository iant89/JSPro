import { describe, expect, it } from "vitest";
import { afterFirstPaintAndIdle, type IdleGateEnv } from "../../src/services/diagnostics/idleGate";

function fakeEnv(withIdle: boolean) {
  const frames: Array<() => void> = [];
  const idle: Array<() => void> = [];
  const timers: Array<() => void> = [];
  const env: IdleGateEnv = {
    requestAnimationFrame: (cb) => frames.push(cb),
    requestIdleCallback: withIdle ? (cb) => idle.push(cb) : undefined,
    setTimeout: (cb) => timers.push(cb),
  };
  return { env, frames, idle, timers };
}

describe("afterFirstPaintAndIdle", () => {
  it("waits for two frames and then an idle callback", async () => {
    const { env, frames, idle } = fakeEnv(true);
    let done = false;
    void afterFirstPaintAndIdle(2000, env).then(() => (done = true));
    frames.shift()?.();
    await Promise.resolve();
    expect(idle).toHaveLength(0);
    frames.shift()?.();
    await Promise.resolve();
    expect(done).toBe(false);
    idle.shift()?.();
    await Promise.resolve();
    expect(done).toBe(true);
  });

  it("falls back to a timer when requestIdleCallback is missing (Safari)", async () => {
    const { env, frames, timers } = fakeEnv(false);
    let done = false;
    void afterFirstPaintAndIdle(2000, env).then(() => (done = true));
    frames.shift()?.();
    frames.shift()?.();
    await Promise.resolve();
    expect(done).toBe(false);
    timers.shift()?.();
    await Promise.resolve();
    expect(done).toBe(true);
  });
});
