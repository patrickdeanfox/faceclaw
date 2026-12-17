/**
 * Browser twin of app/native/file-access.ts for the simulator: the phone's
 * storage is the small in-memory file system the page keeps
 * (sdk/simulator/platform.js), which starts with a Download folder and
 * forgets everything on reload. Keep the exports in step with the phone file.
 */
import { File, Folder, knownFolders, path as nsPath } from "@nativescript/core";

export type DirectoryEntry = {
  name: string;
  path: string;
  isDirectory: boolean;
  sizeBytes: number;
  /** Last-modified time in epoch ms; 0 when unknown. */
  modifiedMs: number;
};

/** Where the phone's shared storage sits in the page's file system. */
const STORAGE_ROOT = "/storage";
const DOWNLOAD_DIR = "Download";
const APP_FILES_DIR = "app-files";
const APP_CACHE_DIR = "app-cache";

function entry(path: string, isDirectory: boolean): DirectoryEntry {
  const sizeBytes = isDirectory ? 0 : (File.fromPath(path).readSync() as Uint8Array).length;
  return { name: path.split("/").pop() ?? "", path, isDirectory, sizeBytes, modifiedMs: 0 };
}

/** The simulator's storage needs no permission. */
export function hasAllFilesAccess(): boolean {
  return true;
}

export function requestAllFilesAccess(): void {}

export function externalStorageRootPath(): string {
  Folder.fromPath(STORAGE_ROOT).getFolder(DOWNLOAD_DIR);
  return STORAGE_ROOT;
}

export function listDirectory(path: string): DirectoryEntry[] | null {
  if (!Folder.exists(path)) return null;
  return Folder.fromPath(path).getEntitiesSync().map((child) => entry(child.path, !File.exists(child.path)));
}

export function statPath(path: string): DirectoryEntry | null {
  if (File.exists(path)) return entry(path, false);
  return Folder.exists(path) ? entry(path, true) : null;
}

export function writeTextToDownloads(filename: string, text: string): string | null {
  const target = nsPath.join(externalStorageRootPath(), DOWNLOAD_DIR, filename);
  File.fromPath(target).writeTextSync(text);
  return target;
}

export function readBinaryFile(path: string): Uint8Array | null {
  return File.exists(path) ? (File.fromPath(path).readSync() as Uint8Array) : null;
}

export function writeBinaryFile(path: string, bytes: Uint8Array): boolean {
  File.fromPath(path).writeSync(bytes);
  return true;
}

export function deletePathRecursively(path: string): void {
  if (File.exists(path)) File.fromPath(path).removeSync();
  else if (Folder.exists(path)) Folder.fromPath(path).removeSync();
}

export function appFilesDirPath(): string {
  return knownFolders.documents().getFolder(APP_FILES_DIR).path;
}

export function appCacheDirPath(): string {
  return knownFolders.temp().getFolder(APP_CACHE_DIR).path;
}

export function readTextFile(path: string): string | null {
  return File.exists(path) ? File.fromPath(path).readTextSync() : null;
}
