/**
 * Browser twin of app/native/open-url.ts for the simulator: the address is
 * handed to the page (world.ts), which lists it and opens nothing. Keep the
 * export in step with the phone file.
 */
import { simWorld } from "../world";

const WEB_ADDRESS_PATTERN = /^https?:\/\//i;

export function openUrlOnPhone(url: string): boolean {
  if (!WEB_ADDRESS_PATTERN.test(url)) return false;
  simWorld.openUrl(url);
  return true;
}
