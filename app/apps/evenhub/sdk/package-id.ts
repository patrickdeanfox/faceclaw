/**
 * The package ID of a one-file SDK app, made from its title. Kept apart from
 * sdk/single-file.ts, with no imports, so code that only needs the ID (the
 * session, the assistant tools) does not load the packager.
 */

/** Package IDs of one-file apps start with this, then a name made from the title. */
export const SDK_PACKAGE_ID_PREFIX = "sdk.app.";

/** The package ID a one-file app with this title gets, or "" when the title has no letter or digit. */
export function singleFilePackageId(title: string): string {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return slug ? SDK_PACKAGE_ID_PREFIX + slug : "";
}
