// Standalone server for PlanVault: no hosted runtime required.
//
//   bun install
//   bun run start        (builds the client, then runs this file)
//
// What it does:
// - opens (creating if needed) a local SQLite database file, by default
//   `planvault.db` in the app root - override with PLANVAULT_DB_PATH;
// - applies the Drizzle migrations from `./drizzle`;
// - on an empty database, runs the `seedDummyData` action so a first run
//   shows the neutral sample projects;
// - serves POST /actions, dispatching `{action, args}` JSON bodies to the
//   actions in `./actions` with zod request validation, returning
//   `{data}` on success and `{error, issues?}` on failure - the wire
//   contract the client (`@hatch/space-sdk/client`) speaks;
// - serves the built client from `client/dist` with SPA fallback.
//
// Port: PORT env var, default 4173.

import { Database } from "bun:sqlite";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import { isAction, type ActionDefinition, type Ctx } from "@hatch/space-sdk";
import { Actions } from "./actions";
import * as schema from "./schema";
import { resolveResourceFile, resourceStorageRoot } from "./resource-storage";

const appRoot = join(import.meta.dir, "..", "..");
const dbPath = process.env.PLANVAULT_DB_PATH ?? join(appRoot, "planvault.db");
const port = Number(process.env.PORT ?? 4173);
const clientDist = join(appRoot, "client", "dist");
const maxUploadBytes = 100 * 1024 * 1024;
const inlineMediaTypes = new Set([
  "image/avif", "image/jpeg", "image/png", "image/gif", "image/webp",
  "video/mp4", "video/webm", "video/ogg",
]);

const sqlite = new Database(dbPath, { create: true });
sqlite.exec("PRAGMA journal_mode = WAL;");
sqlite.exec("PRAGMA foreign_keys = ON;");
const db = drizzle(sqlite, { schema });

type AnyDb = typeof db & {
  batch?: (items: readonly unknown[]) => Promise<unknown[]>;
};

// The hosted runtime's DB surface includes `batch` (run a list of Drizzle
// statements as one unit). If the bun-sqlite driver in use has no batch,
// provide it: run the statements sequentially inside one SQLite
// transaction on the same connection.
if (typeof (db as AnyDb).batch !== "function") {
  (db as AnyDb).batch = async (items: readonly unknown[]) => {
    sqlite.exec("BEGIN IMMEDIATE");
    try {
      const results: unknown[] = [];
      for (const item of items) {
        results.push(await item);
      }
      sqlite.exec("COMMIT");
      return results;
    } catch (error) {
      sqlite.exec("ROLLBACK");
      throw error;
    }
  };
}

migrate(db, { migrationsFolder: join(appRoot, "drizzle") });

const ctx: Ctx = {
  db: (() => db) as unknown as Ctx["db"],
  slug: "planvault",
  invocationId: "standalone",
  spaceDir: appRoot,
  emit: () => {},
  invalidateQueries: () => {},
};

const dispatch = new Map<string, ActionDefinition>();
for (const [name, value] of Object.entries(Actions)) {
  if (isAction(value)) dispatch.set(name, value);
}

// First run on an empty database: file the dummy sample content through
// the same action the hosted runtime calls, so both paths seed identically.
{
  const existing = await db
    .select({ id: schema.projects.id })
    .from(schema.projects)
    .limit(1);
  if (existing.length === 0) {
    const seed = dispatch.get("seedDummyData");
    if (seed) {
      const result = await seed.handler(ctx, seed.request.parse({}));
      console.log("Seeded dummy data:", result);
    }
  }
}

function jsonError(status: number, error: string, issues?: unknown): Response {
  return Response.json(
    issues === undefined ? { error } : { error, issues },
    { status },
  );
}

async function handleAction(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(400, "Request body must be valid JSON.");
  }
  const { action, args } = (body ?? {}) as {
    action?: unknown;
    args?: unknown;
  };
  if (typeof action !== "string" || !dispatch.has(action)) {
    return jsonError(404, `Unknown action: ${String(action)}`);
  }
  const definition = dispatch.get(action) as ActionDefinition;
  const parsed = definition.request.safeParse(args ?? {});
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => ({
      path: issue.path,
      message: issue.message,
    }));
    const message = issues
      .map((issue) =>
        issue.path.length > 0
          ? `${issue.path.join(".")}: ${issue.message}`
          : issue.message,
      )
      .join("; ");
    return jsonError(422, message, issues);
  }
  try {
    const result = await definition.handler(ctx, parsed.data);
    const checked = definition.response.safeParse(result);
    if (!checked.success) {
      // The hosted worker would reject this too; standalone logs it and
      // returns the handler's result rather than failing the user's action.
      console.error(
        `Action ${action} returned a response that failed schema validation:`,
        checked.error.issues,
      );
      return Response.json({ data: result });
    }
    return Response.json({ data: checked.data });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Action ${action} failed:`, error);
    return jsonError(500, message);
  }
}

const resolvedDist = resolve(clientDist);
const cspCache = new Map<string, { mtimeMs: number; csp: string }>();

function getHtmlCsp(htmlPath: string): string {
  const mtimeMs = statSync(htmlPath).mtimeMs;
  const cached = cspCache.get(htmlPath);
  if (cached && cached.mtimeMs === mtimeMs) return cached.csp;
  const html = readFileSync(htmlPath, "utf8");
  const hashes: string[] = [];
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const attrs = m[1] ?? "";
    const body = (m[2] ?? "").replace(/\r\n/g, "\n");
    if (/\bsrc\s*=/i.test(attrs) || body.length === 0) continue;
    const digest = createHash("sha256").update(body, "utf8").digest("base64");
    hashes.push(`'sha256-${digest}'`);
  }
  const scriptSrc = ["'self'", ...hashes].join(" ");
  const csp = [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
  ].join("; ");
  cspCache.set(htmlPath, { mtimeMs, csp });
  return csp;
}

function withSecurityHeaders(response: Response, csp?: string): Response {
  const headers = new Headers(response.headers);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Cross-Origin-Resource-Policy", "same-origin");
  headers.set("Permissions-Policy", "camera=(), geolocation=(), microphone=()");
  if (csp) headers.set("Content-Security-Policy", csp);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function uploadAttachment(request: Request): Promise<Response> {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return jsonError(403, "Cross-origin upload is not allowed.");
  try {
    const form = await request.formData();
    const projectId = Number(form.get("projectId"));
    const file = form.get("file");
    const note = String(form.get("note") ?? "").trim();
    if (!Number.isSafeInteger(projectId) || projectId < 1) return jsonError(422, "Choose a valid project.");
    if (!(file instanceof File)) return jsonError(422, "Choose a file to attach.");
    if (file.size < 1 || file.size > maxUploadBytes) return jsonError(413, "Files must be between 1 byte and 100 MB.");
    if (note.length > 1000) return jsonError(422, "The note must be 1000 characters or fewer.");
    const [project] = await db.select({ id: schema.projects.id }).from(schema.projects)
      .where(eq(schema.projects.id, projectId));
    if (!project) return jsonError(404, "Project not found.");
    const originalName = file.name.replace(/[\\/]/g, "_").trim().slice(0, 255) || "Attachment";
    const mimeType = inlineMediaTypes.has(file.type.toLowerCase()) ? file.type.toLowerCase() : "application/octet-stream";
    const relativePath = randomUUID();
    await mkdir(resourceStorageRoot, { recursive: true });
    const diskPath = resolveResourceFile(relativePath);
    if (!diskPath) return jsonError(400, "Invalid storage path.");
    await writeFile(diskPath, new Uint8Array(await file.arrayBuffer()), { flag: "wx" });
    try {
      const [created] = await db.insert(schema.projectResources).values({
        projectId, kind: "file", name: originalName, mimeType, size: file.size,
        relativePath, note,
      }).returning({ id: schema.projectResources.id });
      if (!created) throw new Error("Could not save file metadata.");
      return Response.json({ data: { id: created.id } });
    } catch (error) {
      await unlink(diskPath).catch(() => {});
      throw error;
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Upload failed.";
    return jsonError(400, message);
  }
}

async function removeAttachment(id: number): Promise<Response> {
  const [resource] = await db.select().from(schema.projectResources)
    .where(eq(schema.projectResources.id, id));
  if (!resource || resource.kind !== "file") return jsonError(404, "File attachment not found.");
  const diskPath = resource.relativePath ? resolveResourceFile(resource.relativePath) : null;
  if (!diskPath) return jsonError(400, "Invalid stored file path.");
  await unlink(diskPath).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
  await db.delete(schema.projectResources).where(eq(schema.projectResources.id, id));
  return Response.json({ data: { ok: true } });
}

async function serveAttachment(id: number, request: Request): Promise<Response> {
  const [resource] = await db.select().from(schema.projectResources)
    .where(eq(schema.projectResources.id, id));
  if (!resource || resource.kind !== "file" || !resource.relativePath) return new Response("Not found", { status: 404 });
  const path = resolveResourceFile(resource.relativePath);
  if (!path || !existsSync(path) || !statSync(path).isFile()) return new Response("Not found", { status: 404 });
  const file = Bun.file(path);
  const startHeader = request.headers.get("range");
  const headers = new Headers({
    "Content-Type": resource.mimeType,
    "Content-Disposition": `${inlineMediaTypes.has(resource.mimeType) ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(resource.name)}`,
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-store",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "X-Content-Type-Options": "nosniff",
  });
  if (startHeader) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(startHeader);
    if (!match || (!match[1] && !match[2])) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${file.size}` } });
    let start = match[1] ? Number(match[1]) : Math.max(0, file.size - Number(match[2]));
    let end = match[2] && match[1] ? Number(match[2]) : file.size - 1;
    if (start > end || start >= file.size) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${file.size}` } });
    end = Math.min(end, file.size - 1);
    headers.set("Content-Range", `bytes ${start}-${end}/${file.size}`);
    headers.set("Content-Length", String(end - start + 1));
    return new Response(request.method === "HEAD" ? null : file.slice(start, end + 1), { status: 206, headers });
  }
  headers.set("Content-Length", String(file.size));
  return new Response(request.method === "HEAD" ? null : file, { headers });
}

const server = Bun.serve({
  port,
  maxRequestBodySize: maxUploadBytes + 1024 * 1024,
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/attachments/upload") {
      if (request.method !== "POST") return withSecurityHeaders(new Response("Method not allowed", { status: 405 }));
      return withSecurityHeaders(await uploadAttachment(request));
    }
    const deleteMatch = /^\/attachments\/(\d+)\/delete$/.exec(url.pathname);
    if (deleteMatch) {
      if (request.method !== "POST") return withSecurityHeaders(new Response("Method not allowed", { status: 405 }));
      const origin = request.headers.get("origin");
      if (origin && origin !== url.origin) return withSecurityHeaders(new Response("Forbidden", { status: 403 }));
      try { return withSecurityHeaders(await removeAttachment(Number(deleteMatch[1]))); }
      catch (error) { return withSecurityHeaders(jsonError(500, error instanceof Error ? error.message : "Could not remove attachment.")); }
    }
    const contentMatch = /^\/attachments\/(\d+)\/content$/.exec(url.pathname);
    if (contentMatch) {
      if (request.method !== "GET" && request.method !== "HEAD") return withSecurityHeaders(new Response("Method not allowed", { status: 405 }));
      try { return withSecurityHeaders(await serveAttachment(Number(contentMatch[1]), request)); }
      catch { return withSecurityHeaders(new Response("Could not read attachment", { status: 500 })); }
    }
    if (url.pathname === "/actions") {
      if (request.method !== "POST") {
        return withSecurityHeaders(jsonError(405, "Actions must be called with POST."));
      }
      return withSecurityHeaders(await handleAction(request));
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return withSecurityHeaders(new Response("Method not allowed", { status: 405 }));
    }
    let decodedPath: string;
    try {
      decodedPath = decodeURIComponent(url.pathname);
    } catch {
      return withSecurityHeaders(new Response("Bad request", { status: 400 }));
    }
    const relative = decodedPath === "/" ? "index.html" : decodedPath.replace(/^[/\\]+/, "");
    const filePath = resolve(resolvedDist, relative);
    if (filePath !== resolvedDist && !filePath.startsWith(resolvedDist + sep)) {
      return withSecurityHeaders(new Response("Forbidden", { status: 403 }));
    }
    if (existsSync(filePath) && statSync(filePath).isFile()) {
      const file = Bun.file(filePath);
      const res = new Response(file);
      return withSecurityHeaders(res, filePath.endsWith(".html") ? getHtmlCsp(filePath) : undefined);
    }
    // SPA fallback: unknown non-asset paths get the app shell.
    const lastSegment = decodedPath.split("/").pop() ?? "";
    if (!lastSegment.includes(".")) {
      const indexPath = join(resolvedDist, "index.html");
      if (existsSync(indexPath) && statSync(indexPath).isFile()) {
        return withSecurityHeaders(new Response(Bun.file(indexPath)), getHtmlCsp(indexPath));
      }
    }
    return withSecurityHeaders(new Response("Not found", { status: 404 }));
  },
});

console.log(`PlanVault is running at http://localhost:${server.port}`);
console.log(`Database: ${dbPath}`);
