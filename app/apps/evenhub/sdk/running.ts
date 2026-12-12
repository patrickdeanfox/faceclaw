/**
 * The SDK apps that are running now, by package ID, so the assistant tools
 * (assistant/sdk-tools.ts) can look at one and send it input. A session adds
 * its host when the app first calls the SDK and removes it when it closes.
 */
import type { SdkHost } from "./host";

const running = new Map<string, SdkHost>();

export function registerRunningSdkApp(packageId: string, host: SdkHost): void {
  running.set(packageId, host);
}

export function unregisterRunningSdkApp(packageId: string, host: SdkHost): void {
  if (running.get(packageId) === host) running.delete(packageId);
}

export function runningSdkApp(packageId: string): SdkHost | null {
  return running.get(packageId) ?? null;
}

export function runningSdkPackageIds(): string[] {
  return Array.from(running.keys());
}
