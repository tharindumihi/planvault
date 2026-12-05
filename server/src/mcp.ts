// MCP server for PlanVault: exposes the app's actions as MCP tools over
// stdio, so any MCP-capable AI client (Claude Desktop, Claude Code,
// Cursor and similar) can file, read and update projects directly - no
// copy-paste through the Import page needed.
//
//   bun install
//   bun run mcp          (or: bun server/src/mcp.ts)
//
// It bootstraps exactly like the standalone web server
// (server/src/standalone.ts): same local SQLite database (PLANVAULT_DB_PATH
// or `planvault.db` in the app root), same migrations, same dummy-data
// seeding on an empty database, same action dispatch table. It does NOT
// need the web server to be running; both can run at once (the database is
// in WAL mode). Everything stays on this machine.
//
// Protocol note: stdout carries the JSON-RPC stream, so every diagnostic
// goes to stderr.

import { Database } from "bun:sqlite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { isAction, z, type ActionDefinition, type Ctx } from "@hatch/space-sdk";
import { Actions } from "./actions";
import * as schema from "./schema";

// --- Database bootstrap (mirrors server/src/standalone.ts) ----------------

const appRoot = join(import.meta.dir, "..", "..");

// The version reported to MCP clients comes from package.json, the one
// place the version lives - bump it there and both the app footer and
// this server follow. The fallback only fires if package.json cannot
// be read at all.
const APP_VERSION = (() => {
  try {
    const pkg = JSON.parse(readFileSync(join(appRoot, "package.json"), "utf8")) as {
      version?: unknown;
    };
    return typeof pkg.version === "string" && pkg.version ? pkg.version : "0.0.0";
  } catch {
    return "0.0.0";
  }
})();
const dbPath = process.env.PLANVAULT_DB_PATH ?? join(appRoot, "planvault.db");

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
  invocationId: "mcp",
  spaceDir: appRoot,
  emit: () => {},
  invalidateQueries: () => {},
};

// --- Tool table ------------------------------------------------------------

// Internal bootstrap actions that are not user tools. seedDummyData only
// files the sample content on an empty database; the bootstrap below runs
// it directly, exactly like the web server does.
const SKIP_ACTIONS = new Set(["seedDummyData"]);

// MCP-oriented descriptions for the main actions. Anything not listed here
// falls back to the action's own description from server/src/actions.ts,
// then to a generic line.
const TOOL_DESCRIPTIONS: Record<string, string> = {
  getOverview:
    "List every project in PlanVault with its current stage, next action, checklist progress and remaining Buy Now equipment total, plus the combined Buy Now list across all projects. Start here to see what projects exist.",
  getProject:
    "Read one project's full card by id: details, ordered stages with equipment and checklists, decisions, linked knowledge-base entries, and its interactive process flows with their steps.",
  search:
    "Full-text search across projects, stages, equipment, decisions and knowledge-base entries. Use it to find a project id or check whether something is already filed.",
  importProject:
    "File a complete new project in one call: details, ordered stages (each with equipment and checklist items), decisions, web resources, and knowledge-base links. Local files can only be attached in the web app. The format is documented in docs/IMPORT.md.",
  createProject:
    "Create a new, mostly empty project card with its basic fields. Prefer importProject when you have a full project plan to file at once.",
  updateProject:
    "Update fields on an existing project (name, idea, category, stage/status, priority, estimates, risks, notes and more). Only the fields you pass change.",
  deleteProject:
    "Delete a project together with its stages, equipment, checklists, decisions and flow data. This cannot be undone.",
  listProjectResources:
    "List the resources saved on one project: references to files on this machine and web links. File contents are opened through the PlanVault web app.",
  createWebResource:
    "Save an HTTP or HTTPS page link to a project as a resource.",
  browseLocalFiles:
    "List one folder on this machine (subfolders and files) - use it to find a file's real path before createFileReference.",
  linkResourceToStage:
    "Link a project resource to one of the project's stages, so it also shows on that stage.",
  unlinkResourceFromStage:
    "Remove the link between a resource and a stage. The resource stays on the project.",
  createFileReference:
    "Register a reference to a file on this machine on a project. Pass the file's absolute path; PlanVault stores only the path, size and type - the file is never copied, moved or deleted.", 
  deleteProjectResource:
    "Remove a resource from a project. Removing a file reference never deletes the file on disk; removing a legacy managed copy deletes that copy.",
  markExtracted:
    "Stamp a project with the time its source chat was last extracted/filed, and how many source chats it has.",
  createStage: "Add a stage to a project's roadmap.",
  updateStage:
    "Update a stage: title, guidance text, status (not_started, current or done), target date and its linked knowledge-base entries.",
  deleteStage:
    "Delete a stage together with its equipment and checklist items.",
  createChecklistItem: "Add a progress checklist item to a stage.",
  updateChecklistItem: "Rename a checklist item or toggle its done state.",
  createEquipment:
    "Add an equipment item to a stage in one of the three buy buckets (buy_now, buy_later, dont_buy_yet), with cost, quantity, supplier and link.",
  updateEquipment:
    "Update an equipment item: bucket, cost, amount actually paid, quantity, supplier, link or note.",
  createDecision: "Record a decision already made on a project.",
  updateDecision: "Edit the text of a recorded decision.",
  listKb:
    "List the knowledge-base entries, optionally filtered to one project. Returns ids you can pass as kbIds when importing or linking.",
  createKb:
    "Create a knowledge-base entry, optionally linked to projects.",
  updateKb:
    "Update a knowledge-base entry's title, summary, body or project links.",
  createFlow: "Create an interactive process flow inside one of a project's stages.",
  updateFlow: "Rename a flow or move it to a different stage.",
  advanceFlow:
    "Advance a flow: mark its current step done and move to the next one.",
};

interface ToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  definition: ActionDefinition;
}

function toInputSchema(definition: ActionDefinition): Record<string, unknown> {
  try {
    const json = z.toJSONSchema(definition.request, {
      io: "input",
    }) as Record<string, unknown>;
    delete json["$schema"];
    if (json["type"] !== "object") {
      return { type: "object", properties: {} };
    }
    return json;
  } catch (error) {
    console.error(
      "Could not convert a request schema to JSON Schema, using an empty object schema:",
      error,
    );
    return { type: "object", properties: {} };
  }
}

const tools = new Map<string, ToolDef>();
for (const [name, value] of Object.entries(Actions)) {
  if (!isAction(value) || SKIP_ACTIONS.has(name)) continue;
  tools.set(name, {
    name,
    description:
      TOOL_DESCRIPTIONS[name] ??
      value.description ??
      `Run the PlanVault ${name} action.`,
    inputSchema: toInputSchema(value),
    definition: value,
  });
}

// First run on an empty database: file the dummy sample content through
// the same action the web server calls, so both paths seed identically.
{
  const existing = await db
    .select({ id: schema.projects.id })
    .from(schema.projects)
    .limit(1);
  if (existing.length === 0) {
    const seed = (Actions as Record<string, unknown>)["seedDummyData"];
    if (isAction(seed)) {
      const result = await seed.handler(ctx, seed.request.parse({}));
      console.error("Seeded dummy data:", result);
    }
  }
}

// --- MCP server --------------------------------------------------------------

function errorResult(message: string) {
  return {
    isError: true,
    content: [{ type: "text" as const, text: message }],
  };
}

const server = new Server(
  { name: "planvault", version: APP_VERSION },
  { capabilities: { tools: {} } },
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [...tools.values()].map((tool) => ({
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema as {
      type: "object";
      properties?: Record<string, unknown>;
      required?: string[];
    },
  })),
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;
  const tool = tools.get(name);
  if (!tool) {
    return errorResult(`Unknown tool: ${name}`);
  }
  const parsed = tool.definition.request.safeParse(args ?? {});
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
    return errorResult(`Invalid arguments for ${name}: ${message}`);
  }
  try {
    const result = await tool.definition.handler(ctx, parsed.data);
    const checked = tool.definition.response.safeParse(result);
    if (!checked.success) {
      // Same policy as the web server: log it and return the handler's
      // result rather than failing the user's action.
      console.error(
        `Action ${name} returned a response that failed schema validation:`,
        checked.error.issues,
      );
    }
    const data = checked.success ? checked.data : result;
    return {
      content: [
        { type: "text" as const, text: JSON.stringify(data, null, 2) },
      ],
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Action ${name} failed:`, error);
    return errorResult(`Action ${name} failed: ${message}`);
  }
});

const transport = new StdioServerTransport();
await server.connect(transport);
console.error(
  `PlanVault MCP server ready: ${tools.size} tools, database ${dbPath}`,
);
