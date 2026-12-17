/**
 * Things the phone does for one-file apps (sdk/host.ts SdkPhoneActions):
 * translating, opening a link, scanning a QR code and saving a text file.
 * Each goes through the code Faceclaw's own apps use for it.
 */
import { writeTextToDownloads } from "../../../native/file-access";
import { openUrlOnPhone } from "../../../native/open-url";
import { isQrScannerAvailable, scanQrCode } from "../../../native/qr-scan";
import type { SdkPhoneActions } from "./host";
import { translateToEnglish } from "./translate";

export const sdkPhoneActions: SdkPhoneActions = {
  translate: translateToEnglish,
  openUrl: openUrlOnPhone,
  async scanCode() {
    if (!isQrScannerAvailable()) throw new Error("scan: this phone has no QR scanner");
    const text = await scanQrCode();
    if (text === null) throw new Error("scan: nothing was scanned");
    return text;
  },
  saveFile: writeTextToDownloads,
};
