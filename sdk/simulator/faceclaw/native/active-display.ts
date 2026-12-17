/**
 * Browser twin of app/native/active-display.ts for the simulator: a worker
 * app's finished frame goes to the simulator's controller through world.ts,
 * where the phone hands it to the Bluetooth link or the preview compositor.
 * Keep the export in step with the phone file.
 */
import { simWorld } from "../world";

const display = {
  submitSurfaceFrame(buffer: ArrayBuffer, surfaceId: string, _x: number, _y: number, width: number, height: number,
    _fingerprint?: string, _paintMs?: number, _frameId?: number, _draws: ArrayBuffer | null = null): void {
    // Copied: the worker reuses its buffer for the next frame.
    simWorld.submitSurfaceFrame(surfaceId, new Uint8Array(buffer).slice(0, width * height), width, height);
  },
};

export function getActiveDisplay(): typeof display | null {
  return display;
}
