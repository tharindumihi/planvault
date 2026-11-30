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
import { existsSync } from "node:fs";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import { isAction, type ActionDefinition, type Ctx } from "@hatch/space-sdk";
import { Actions } from "./actions";
import * as schema from "./schema";

const appRoot = join(import.meta.dir, "..", "..");
const dbPath = process.env.PLANVAULT_DB_PATH ?? join(appRoot, "planvault.db");
const port = Number(process.env.PORT ?? 4173);
const clientDist = join(appRoot, "client", "dist");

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

const server = Bun.serve({
  port,
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/actions") {
      if (request.method !== "POST") {
        return jsonError(405, "Actions must be called with POST.");
      }
      return handleAction(request);
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", { status: 405 });
    }
    const relative = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
    const filePath = join(clientDist, relative);
    if (existsSync(filePath)) {
      return new Response(Bun.file(filePath));
    }
    // SPA fallback: unknown non-asset paths get the app shell.
    const lastSegment = url.pathname.split("/").pop() ?? "";
    if (!lastSegment.includes(".")) {
      const indexPath = join(clientDist, "index.html");
      if (existsSync(indexPath)) {
        return new Response(Bun.file(indexPath));
      }
    }
    return new Response("Not found", { status: 404 });
  },
});

console.log(`PlanVault is running at http://localhost:${server.port}`);
console.log(`Database: ${dbPath}`);
