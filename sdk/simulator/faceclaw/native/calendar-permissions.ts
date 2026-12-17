/**
 * Browser twin of app/native/calendar-permissions.ts for the simulator: the
 * wearer's answer is the switch in the page's Phone data tab (world.ts).
 * Keep the exports in step with the phone file.
 */
import { simWorld } from "../world";

export function hasCalendarPermission(): boolean {
  return simWorld.calendarAllowed();
}

export async function ensureCalendarPermission(): Promise<boolean> {
  return simWorld.calendarAllowed();
}
