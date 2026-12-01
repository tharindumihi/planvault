import { existsSync, statSync } from "node:fs";
import { basename, dirname, extname, join, resolve, sep } from "node:path";

const applicationRoot = join(import.meta.dir, "..", "..");
const databasePath = process.env.PLANVAULT_DB_PATH ?? join(applicationRoot, "planvault.db");
export const resourceStorageRoot = resolve(dirname(resolve(databasePath)), "planvault_files");

/** Legacy managed copies (pre-reference resources) live under the storage
 *  root; resolve one of their stored relative paths, refusing escapes. */
export function resolveResourceFile(relativePath: string): string | null {
  const path = resolve(resourceStorageRoot, relativePath);
  return path.startsWith(resourceStorageRoot + sep) ? path : null;
}

const MIME_BY_EXTENSION: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".svg": "image/svg+xml",
  ".bmp": "image/bmp",
  ".ico": "image/x-icon",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".ogv": "video/ogg",
  ".mov": "video/quicktime",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".pdf": "application/pdf",
  ".txt": "text/plain",
  ".md": "text/markdown",
  ".csv": "text/csv",
  ".json": "application/json",
  ".zip": "application/zip",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xls": "application/vnd.ms-excel",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".ppt": "application/vnd.ms-powerpoint",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

export function mimeTypeForPath(path: string): string {
  return MIME_BY_EXTENSION[extname(path).toLowerCase()] ?? "application/octet-stream";
}

export interface LocalFileInfo {
  /** Absolute, normalised path to store as the reference. */
  path: string;
  name: string;
  size: number;
  mimeType: string;
}

/** Inspect a would-be file reference. Returns null when the path does not
 *  exist; throws a readable error when it exists but is not a file. */
export function inspectLocalFile(input: string): LocalFileInfo | null {
  const path = resolve(input);
  if (!existsSync(path)) return null;
  const stat = statSync(path);
  if (!stat.isFile()) {
    throw new Error("That path is a folder, not a file. Give the full path to one file.");
  }
  return { path, name: basename(path), size: stat.size, mimeType: mimeTypeForPath(path) };
}

/** The on-disk path a file resource is read from: its registered reference
 *  path, or its legacy managed copy. Null when the row stores neither. */
export function resourceDiskPath(resource: { localPath: string | null; relativePath: string | null }): string | null {
  if (resource.localPath) return resolve(resource.localPath);
  if (resource.relativePath) return resolveResourceFile(resource.relativePath);
  return null;
}

/** Whether a file resource's target currently exists as a file. */
export function resourceAvailable(resource: { localPath: string | null; relativePath: string | null }): boolean {
  const path = resourceDiskPath(resource);
  if (!path) return false;
  try {
    return existsSync(path) && statSync(path).isFile();
  } catch {
    return false;
  }
}
