import { join, dirname, resolve, sep } from "node:path";

const applicationRoot = join(import.meta.dir, "..", "..");
const databasePath = process.env.PLANVAULT_DB_PATH ?? join(applicationRoot, "planvault.db");
export const resourceStorageRoot = resolve(dirname(resolve(databasePath)), "planvault_files");

export function resolveResourceFile(relativePath: string): string | null {
  const path = resolve(resourceStorageRoot, relativePath);
  return path.startsWith(resourceStorageRoot + sep) ? path : null;
}
