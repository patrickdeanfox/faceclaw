/**
 * Installing a one-file SDK app (sdk/single-file.ts): check it, wrap it as a
 * package, and hand it to the same installed-app store every EvenHub app uses.
 */
import { installEvenHubPackageBytes, type InstalledEvenHubApp } from "../installed-apps";
import { packSingleFileApp, parseSingleFileApp } from "./single-file";

/** Install or update the app in `html`. Throws an Error that says what is wrong with the file. */
export function installSingleFileApp(html: string): InstalledEvenHubApp {
  const app = parseSingleFileApp(html);
  return installEvenHubPackageBytes(packSingleFileApp(html, app), { expectedPackageId: app.packageId });
}
