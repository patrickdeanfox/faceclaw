/**
 * Per-app logs for the app SDK: what an app printed, the errors it threw, the
 * drawing calls that were skipped and the SDK calls that were refused. Kept in
 * memory by package ID, so the log of an app that failed at start-up is still
 * there after its window is gone. Read by the assistant tools
 * (assistant/sdk-tools.ts), which is how a model finds out why its app broke.
 */

/** Lines kept per app; older lines are dropped first. */
export const SDK_LOG_MAX_LINES = 200;
/** A longer line is cut to this many characters. */
export const SDK_LOG_MAX_LINE_LENGTH = 500;

/** Keep in sync with the levels sent by sdk/shim.ts. */
export type SdkLogLevel = "error" | "warn" | "info";

export type SdkLogEntry = { time: number; level: SdkLogLevel; text: string };

const logs = new Map<string, SdkLogEntry[]>();

export function isSdkLogLevel(value: unknown): value is SdkLogLevel {
  return value === "error" || value === "warn" || value === "info";
}

export function appendSdkLog(packageId: string, level: SdkLogLevel, text: string, time: number): void {
  let entries = logs.get(packageId);
  if (!entries) {
    entries = [];
    logs.set(packageId, entries);
  }
  entries.push({ time, level, text: text.slice(0, SDK_LOG_MAX_LINE_LENGTH) });
  if (entries.length > SDK_LOG_MAX_LINES) entries.splice(0, entries.length - SDK_LOG_MAX_LINES);
}

export function readSdkLog(packageId: string): readonly SdkLogEntry[] {
  return logs.get(packageId) ?? [];
}

export function clearSdkLog(packageId: string): void {
  logs.delete(packageId);
}

/** Package IDs that have any log lines. */
export function sdkLogPackageIds(): string[] {
  return Array.from(logs.keys());
}

/** One line per entry: seconds before `now`, level, text. Newest last. */
export function formatSdkLog(entries: readonly SdkLogEntry[], now: number): string {
  return entries
    .map((entry) => `[-${Math.max(0, Math.round((now - entry.time) / 1000))}s ${entry.level}] ${entry.text}`)
    .join("\n");
}
