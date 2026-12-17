/**
 * Browser twin of app/native/qr-scan.ts for the simulator: there is no
 * camera, so a scan answers at once with the code typed in the page's Phone
 * data tab (world.ts), or with nothing when that box is empty. Keep the
 * exports in step with the phone file.
 */
import { simWorld } from "../world";

/** A scan here is over as soon as it is asked for. */
export function cancelQrScan(): void {}

export function isQrScannerAvailable(): boolean {
  return true;
}

export function scanQrCode(): Promise<string | null> {
  return Promise.resolve(simWorld.scanResult());
}
