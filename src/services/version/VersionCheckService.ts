export const VERSION_CHECK_INTERVAL_MS = 60_000;

export interface VersionCheckOptions {
  /** Build id of the running page. */
  currentVersion: string;
  /** URL of version.json. A cache-busting query is added per request. */
  url: string;
  /** Called once per newly detected build id. */
  onUpdate: (version: string) => void;
  /** Build id already offered to the user (e.g. before a reload that still served cached HTML). Not reported again. */
  alreadyOffered?: string | null;
  intervalMs?: number;
  fetchFn?: typeof fetch;
}

/**
 * Polls `version.json` and reports when the deployed build differs from the running one.
 * Pauses while the tab is hidden (and checks again as soon as it becomes visible), and treats
 * network or parse failures as "no news": being offline never surfaces an error.
 */
export class VersionCheckService {
  private timer: ReturnType<typeof setInterval> | null = null;
  private inFlight: AbortController | null = null;
  private lastReported: string | null;
  private readonly intervalMs: number;
  private readonly fetchFn: typeof fetch;

  constructor(private readonly options: VersionCheckOptions) {
    this.lastReported = options.alreadyOffered ?? null;
    this.intervalMs = options.intervalMs ?? VERSION_CHECK_INTERVAL_MS;
    this.fetchFn = options.fetchFn ?? ((...args) => fetch(...args));
  }

  start(): void {
    if (this.timer !== null) return;
    document.addEventListener("visibilitychange", this.onVisibility);
    this.timer = setInterval(() => void this.check(), this.intervalMs);
    if (!document.hidden) void this.check();
  }

  stop(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.inFlight?.abort();
    this.inFlight = null;
    document.removeEventListener("visibilitychange", this.onVisibility);
  }

  /** One check. Resolves to the newer build id when one was reported, otherwise null. */
  async check(): Promise<string | null> {
    if (document.hidden || this.inFlight !== null) return null;
    const controller = new AbortController();
    this.inFlight = controller;
    try {
      const separator = this.options.url.includes("?") ? "&" : "?";
      const response = await this.fetchFn(`${this.options.url}${separator}t=${Date.now()}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response.ok) return null;
      const data: unknown = await response.json();
      const version = readVersion(data);
      if (version === null || version === this.options.currentVersion || version === this.lastReported) return null;
      this.lastReported = version;
      this.options.onUpdate(version);
      return version;
    } catch {
      return null;
    } finally {
      if (this.inFlight === controller) this.inFlight = null;
    }
  }

  private readonly onVisibility = () => {
    if (!document.hidden) void this.check();
  };
}

function readVersion(data: unknown): string | null {
  if (typeof data !== "object" || data === null) return null;
  const version = (data as Record<string, unknown>).version;
  return typeof version === "string" && version.length > 0 && version.length <= 100 ? version : null;
}
