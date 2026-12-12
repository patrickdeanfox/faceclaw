/**
 * Browser twin of app/native/location-permissions.ts for the simulator: the
 * wearer's answer is the switch in the page's Location tab (world.ts). Keep
 * the exports in step with the phone file.
 */
import { simWorld } from "../world";

export async function ensureLocationPermission(): Promise<boolean> {
  return simWorld.locationAllowed();
}

export async function ensureFineLocationPermission(): Promise<boolean> {
  return simWorld.locationAllowed();
}

export function hasLocationPermission(): boolean {
  return simWorld.locationAllowed();
}
