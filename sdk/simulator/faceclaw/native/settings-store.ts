/**
 * Browser twin of app/native/settings-store.ts for the simulator: settings
 * kept in the page's local storage (so they outlive a reload) with a copy in
 * memory, and the same change notifications, one message-loop tick after a
 * change. Keep the exports in step with the phone file.
 */

/** Prefix for this simulator's keys in the browser's storage. */
const STORAGE_PREFIX = "faceclaw-sim.setting.";

const values = new Map<string, string>();
const changeListeners = new Set<(key: string) => void>();

/** The browser's storage, or null where the page has none (a sandboxed or file page can refuse it). */
function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function read(key: string): string | null {
  const cached = values.get(key);
  if (cached !== undefined) return cached;
  let stored: string | null = null;
  try {
    stored = storage()?.getItem(STORAGE_PREFIX + key) ?? null;
  } catch {
    stored = null;
  }
  if (stored !== null) values.set(key, stored);
  return stored;
}

function write(key: string, value: string): void {
  values.set(key, value);
  try {
    storage()?.setItem(STORAGE_PREFIX + key, value);
  } catch {
    // Storage full or refused: the copy in memory still serves this run.
  }
  setTimeout(() => {
    for (const listener of Array.from(changeListeners)) {
      try {
        listener(key);
      } catch (error) {
        console.warn("settings change listener failed", error);
      }
    }
  }, 0);
}

export function disposeSettingsStore(): void {
  changeListeners.clear();
}

export function getStringSetting(key: string, defaultValue: string): string {
  return read(key) ?? defaultValue;
}

export function setStringSetting(key: string, value: string): void {
  write(key, String(value));
}

export function getBooleanSetting(key: string, defaultValue: boolean): boolean {
  const stored = read(key);
  return stored === null ? defaultValue : stored === "true";
}

export function setBooleanSetting(key: string, value: boolean): void {
  write(key, value ? "true" : "false");
}

export function onSettingsStoreChanged(listener: (key: string) => void): () => void {
  changeListeners.add(listener);
  return () => changeListeners.delete(listener);
}

/** Forget every setting, in memory and in the browser: the simulator's "factory reset". */
export function clearSimulatorSettings(): void {
  values.clear();
  try {
    const store = storage();
    if (!store) return;
    for (let i = store.length - 1; i >= 0; i--) {
      const key = store.key(i);
      if (key && key.startsWith(STORAGE_PREFIX)) store.removeItem(key);
    }
  } catch {
    // Nothing stored to forget.
  }
}
