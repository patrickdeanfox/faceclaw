/**
 * The question asked before an assistant installs a one-file SDK app that
 * declares permissions: the same dialog the Files app and the store show
 * (permission-dialog.ts), in a shell modal because no window asked for it.
 */
import { shell } from "../../../ui/shell/shell";
import { installedEvenHubPackagePath, readEvenHubPackageManifest } from "../installed-apps";
import { EvenHubPermissionDialogLayer } from "../permission-dialog";
import { permissionsSignature, type EvenHubPermission } from "../permissions";
import { SDK_INSTALL_PROMPT_TIMEOUT_MS } from "./host";

/** Whether the installed copy of this app already holds exactly these permissions, so an edit does not ask again. */
function alreadyAllowed(packageId: string, permissions: EvenHubPermission[]): boolean {
  const current = readEvenHubPackageManifest(installedEvenHubPackagePath(packageId));
  return current !== null && permissionsSignature(current.permissions) === permissionsSignature(permissions);
}

/** Ask the wearer to allow `permissions` for the app. Resolves false when they cancel or do not answer in time. */
export function confirmSdkAppPermissions(packageId: string, title: string, permissions: EvenHubPermission[]): Promise<boolean> {
  if (alreadyAllowed(packageId, permissions)) return Promise.resolve(true);
  return new Promise<boolean>((resolve) => {
    let answered = false;
    const answer = (allowed: boolean) => {
      if (answered) return;
      answered = true;
      clearTimeout(timer);
      resolve(allowed);
      close();
    };
    const dialog = new EvenHubPermissionDialogLayer(title, permissions, "", () => answer(true), () => answer(false));
    const close = shell.openModal(dialog, () => answer(false));
    const timer = setTimeout(() => answer(false), SDK_INSTALL_PROMPT_TIMEOUT_MS);
  });
}
