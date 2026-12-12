/**
 * One-file apps for the app SDK: a single HTML page that carries its own
 * manifest in a script tag, so an app can be pasted, picked from Files or
 * handed over by an assistant without a packaging step.
 *
 * Installing one wraps the page in an ordinary .ehpk (app.json plus
 * dist/index.html) built here, so everything that already works for installed
 * EvenHub apps (the launcher, the permission prompt, updates by package ID,
 * uninstalling) works for it unchanged. The container layout written here
 * must be kept in sync with the reader in ../ehpk.ts.
 */
import { parsePermissions, type EvenHubPermission } from "../permissions";
import { utf8Encode } from "../ehpk";
import { parseEvenHubWidget } from "../widget/widget-manifest";
import { SDK_PACKAGE_ID_PREFIX, singleFilePackageId } from "./package-id";

export { SDK_PACKAGE_ID_PREFIX, singleFilePackageId };

/** The script type that marks a page as a one-file app. Documented in sdk/README.md. */
export const SDK_MANIFEST_SCRIPT_TYPE = "application/faceclaw-manifest+json";

/** The largest page accepted, in bytes of UTF-8. */
export const SDK_SINGLE_FILE_MAX_BYTES = 2 * 1024 * 1024;

/** Titles are 1 to this many printable ASCII characters. */
export const SDK_TITLE_MAX_LENGTH = 31;


/** The newest manifest `sdk` value this host runs. Keep in sync with SDK_API_VERSION in host.ts. */
export const SDK_MANIFEST_MAX_API = 1;

/** Where an EvenHub package keeps its card. Keep in sync with WIDGET_ARCHIVE_DIR in ../installed-apps.ts. */
const WIDGET_ARCHIVE_DIR = "dist/widget";
const WIDGET_LAYOUT_FILE = "layout.json";

const DEFAULT_VERSION = "1";
const VERSION_MAX_LENGTH = 32;
const ENTRYPOINT = "index.html";

export type SingleFileApp = {
  title: string;
  /** Made from the title, so a newer file with the same title replaces the app. */
  packageId: string;
  version: string;
  permissions: EvenHubPermission[];
  /** The manifest's own permission list, as written. */
  rawPermissions: unknown;
  /**
   * The app's home-board card, when its manifest carries one under `card`:
   * the same two documents an EvenHub package keeps in widget/manifest.json
   * and widget/layout.json. The phone fills the card by polling the address
   * the card names, with no app code running.
   */
  card: { manifest: unknown; layout: unknown } | null;
};

/** Whether text looks like a one-file app, cheaply, before parsing it. */
export function looksLikeSingleFileApp(html: string): boolean {
  return html.includes(SDK_MANIFEST_SCRIPT_TYPE);
}

/** Read and check a page's manifest. Throws an Error whose message says what to fix. */
export function parseSingleFileApp(html: string): SingleFileApp {
  if (utf8Encode(html).length > SDK_SINGLE_FILE_MAX_BYTES) {
    throw new Error(`The app file is over ${SDK_SINGLE_FILE_MAX_BYTES / (1024 * 1024)} MB.`);
  }
  const tag = new RegExp(
    `<script\\b[^>]*\\btype\\s*=\\s*["']${SDK_MANIFEST_SCRIPT_TYPE.replace(/[+/.]/g, "\\$&")}["'][^>]*>([\\s\\S]*?)</script\\s*>`,
    "i",
  ).exec(html);
  if (!tag) throw new Error(`No <script type="${SDK_MANIFEST_SCRIPT_TYPE}"> manifest in the file.`);
  let raw: unknown;
  try {
    raw = JSON.parse(tag[1]!);
  } catch {
    throw new Error("The manifest is not valid JSON.");
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new Error("The manifest must be a JSON object.");
  const manifest = raw as Record<string, unknown>;

  const title = typeof manifest.title === "string" ? manifest.title.trim() : "";
  if (!title || title.length > SDK_TITLE_MAX_LENGTH || !/^[\x20-\x7e]+$/.test(title)) {
    throw new Error(`The manifest title must be 1 to ${SDK_TITLE_MAX_LENGTH} plain ASCII characters.`);
  }
  const packageId = singleFilePackageId(title);
  if (!packageId) throw new Error("The manifest title needs at least one letter or digit.");

  const api = manifest.sdk ?? SDK_MANIFEST_MAX_API;
  if (typeof api !== "number" || !Number.isInteger(api) || api < 1) throw new Error("The manifest sdk value must be a whole number, 1 or more.");
  if (api > SDK_MANIFEST_MAX_API) throw new Error(`This app needs SDK ${api}; this Faceclaw has SDK ${SDK_MANIFEST_MAX_API}.`);

  const version = manifest.version === undefined ? DEFAULT_VERSION : String(manifest.version);
  if (!version || version.length > VERSION_MAX_LENGTH || !/^[\x21-\x7e]+$/.test(version)) {
    throw new Error("The manifest version must be a short string without spaces.");
  }
  const rawPermissions = manifest.permissions ?? [];
  let card: SingleFileApp["card"] = null;
  if (manifest.card !== undefined) {
    const declared = manifest.card as Record<string, unknown> | null;
    if (typeof declared !== "object" || declared === null || typeof declared.manifest !== "object" || typeof declared.layout !== "object") {
      throw new Error("The manifest card must be { \"manifest\": {...}, \"layout\": {...} }.");
    }
    try {
      parseEvenHubWidget(declared.manifest, declared.layout);
    } catch (error) {
      throw new Error(`The manifest card is not valid: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
    }
    card = { manifest: declared.manifest, layout: declared.layout };
  }
  return {
    title,
    packageId,
    version,
    permissions: parsePermissions(rawPermissions),
    rawPermissions,
    card,
  };
}

// ----- network policy -----

const NETWORK_PERMISSION = "network";
/** What a page may always load: itself, inline code and styles, and data it built. */
const CSP_LOCAL_SOURCES = "'self' 'unsafe-inline' 'unsafe-eval' data: blob:";
const HOST_PATTERN = /^[A-Za-z0-9*.-]+(:\d+)?$/;

/**
 * The Content-Security-Policy for a one-file app, or null for none. The host
 * does not police a web app's network use, so the page is made to police
 * itself: without the network permission it can load nothing from outside,
 * and with a whitelist only those hosts. A network permission with no
 * whitelist allows everything.
 */
export function singleFileContentSecurityPolicy(app: SingleFileApp): string | null {
  const network = app.permissions.filter((permission) => permission.name === NETWORK_PERMISSION);
  if (network.length === 0) return `default-src ${CSP_LOCAL_SOURCES}`;
  const hosts: string[] = [];
  for (const permission of network) {
    if (!permission.whitelist || permission.whitelist.length === 0) return null;
    for (const entry of permission.whitelist) {
      const host = String(entry).replace(/^[a-z]+:\/\//i, "").replace(/\/.*$/, "");
      if (HOST_PATTERN.test(host)) hosts.push(`https://${host}`, `wss://${host}`);
    }
  }
  return `default-src ${CSP_LOCAL_SOURCES} ${hosts.join(" ")}`.trim();
}

/** The page with its policy as the first thing in its head, where a later script cannot undo it. */
export function withNetworkPolicy(html: string, app: SingleFileApp): string {
  const policy = singleFileContentSecurityPolicy(app);
  if (policy === null) return html;
  const meta = `<meta http-equiv="Content-Security-Policy" content="${policy}">`;
  const head = /<head\b[^>]*>/i.exec(html);
  if (head) return html.slice(0, head.index + head[0].length) + meta + html.slice(head.index + head[0].length);
  // No head tag: a meta before any other content still lands in the implied head.
  const opening = /^\s*(<!doctype[^>]*>\s*)?(<html\b[^>]*>)?/i.exec(html);
  const at = opening ? opening[0].length : 0;
  return html.slice(0, at) + meta + html.slice(at);
}

// ----- .ehpk writer (the reverse of openEhpk in ../ehpk.ts) -----

const XOR_KEY = "EVEN REALITIES";
const HEADER_LENGTH = 20;
const FIRST_RECORD_OFFSET_FIELD = 8;
const RECORD_FILE = 0xe4;
const RECORD_FOOTER = 0xe3;
const RECORD_MAGIC = [0xba, 0xa9, 0xba] as const;
const FILE_RECORD_HEADER_LENGTH = 16;

/** zstd frame: magic, then a descriptor saying "single segment, 4-byte content size". */
const ZSTD_MAGIC = [0x28, 0xb5, 0x2f, 0xfd] as const;
const ZSTD_DESCRIPTOR_SINGLE_SEGMENT_SIZE4 = 0xa0;
const ZSTD_FRAME_HEADER_LENGTH = ZSTD_MAGIC.length + 1 + 4;
const ZSTD_BLOCK_HEADER_LENGTH = 3;
const ZSTD_BLOCK_MAX = 128 * 1024;

/** A valid zstd frame holding `content` as stored (uncompressed) blocks. */
export function zstdStore(content: Uint8Array): Uint8Array {
  const blocks = Math.max(1, Math.ceil(content.length / ZSTD_BLOCK_MAX));
  const out = new Uint8Array(ZSTD_FRAME_HEADER_LENGTH + blocks * ZSTD_BLOCK_HEADER_LENGTH + content.length);
  out.set(ZSTD_MAGIC, 0);
  out[4] = ZSTD_DESCRIPTOR_SINGLE_SEGMENT_SIZE4;
  new DataView(out.buffer).setUint32(5, content.length, true);
  let p = ZSTD_FRAME_HEADER_LENGTH;
  for (let i = 0; i < blocks; i++) {
    const start = i * ZSTD_BLOCK_MAX;
    const size = Math.min(ZSTD_BLOCK_MAX, content.length - start);
    // Block header, little endian: last-block bit, two type bits (0 = stored), then the size.
    const header = (size << 3) | (i === blocks - 1 ? 1 : 0);
    out[p] = header & 0xff;
    out[p + 1] = (header >> 8) & 0xff;
    out[p + 2] = (header >> 16) & 0xff;
    out.set(content.subarray(start, start + size), p + ZSTD_BLOCK_HEADER_LENGTH);
    p += ZSTD_BLOCK_HEADER_LENGTH + size;
  }
  return out;
}

function xored(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) out[i] = bytes[i]! ^ XOR_KEY.charCodeAt(i % XOR_KEY.length);
  return out;
}

function fileRecord(name: string, content: Uint8Array): Uint8Array {
  const nameBytes = xored(utf8Encode(name));
  const body = xored(zstdStore(content));
  const out = new Uint8Array(FILE_RECORD_HEADER_LENGTH + nameBytes.length + body.length);
  const view = new DataView(out.buffer);
  out[0] = RECORD_FILE;
  out.set(RECORD_MAGIC, 1);
  view.setUint32(4, body.length, true);
  view.setUint32(8, content.length, true);
  view.setUint16(14, nameBytes.length, true);
  out.set(nameBytes, FILE_RECORD_HEADER_LENGTH);
  out.set(body, FILE_RECORD_HEADER_LENGTH + nameBytes.length);
  return out;
}

/** Wrap a checked one-file app as .ehpk bytes that installEvenHubPackageBytes accepts. */
export function packSingleFileApp(html: string, app: SingleFileApp = parseSingleFileApp(html)): Uint8Array {
  const appJson = JSON.stringify({
    package_id: app.packageId,
    name: app.title,
    version: app.version,
    entrypoint: ENTRYPOINT,
    permissions: app.rawPermissions,
  });
  const records = [
    fileRecord("app.json", utf8Encode(appJson)),
    fileRecord(`dist/${ENTRYPOINT}`, utf8Encode(withNetworkPolicy(html, app))),
    ...(app.card
      ? [
          // The card's layout is always stored under the default name, whatever the manifest calls it.
          fileRecord(`${WIDGET_ARCHIVE_DIR}/manifest.json`, utf8Encode(JSON.stringify({ ...(app.card.manifest as object), layout: WIDGET_LAYOUT_FILE }))),
          fileRecord(`${WIDGET_ARCHIVE_DIR}/${WIDGET_LAYOUT_FILE}`, utf8Encode(JSON.stringify(app.card.layout))),
        ]
      : []),
    Uint8Array.from([RECORD_FOOTER, ...RECORD_MAGIC]),
  ];
  const out = new Uint8Array(HEADER_LENGTH + records.reduce((sum, record) => sum + record.length, 0));
  out.set([0x45, 0x48, 0x50, 0x4b], 0);
  new DataView(out.buffer).setUint32(FIRST_RECORD_OFFSET_FIELD, HEADER_LENGTH, true);
  let p = HEADER_LENGTH;
  for (const record of records) {
    out.set(record, p);
    p += record.length;
  }
  return out;
}
