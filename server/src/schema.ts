// Drizzle schema for PlanVault.
//
// projects        - one card per project idea
// stages          - ordered roadmap stages belonging to a project
// equipment       - gear tied to a stage, bucketed buy_now / buy_later / dont_buy_yet
// checklist_items - progress checklist items tied to a stage
// decisions       - decisions already made on a project (kept, marked replaced)
// kb_entries      - reusable knowledge-base entries
// kb_project_links- many-to-many link between KB entries and projects
// flows           - interactive process flows belonging to a project
// flow_steps      - ordered steps of a flow, one may loop back to the start

import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

const ts = () =>
  integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date());

const tsUpdated = () =>
  integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date());

export const projects = sqliteTable("projects", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  idea: text("idea").notNull().default(""),
  category: text("category").notNull().default(""),
  audience: text("audience").notNull().default(""),
  // The project's Development Stage (the field was called just
  // "status" in the UI before): where the project sits in its life,
  // from first idea through to expansion.
  status: text("status", {
    enum: [
      "idea",
      "research",
      "planning",
      "building",
      "prototype",
      "operational",
      "expansion",
    ],
  })
    .notNull()
    .default("idea"),
  // The project's Operational Status: whether it is live right now,
  // separate from how far it has developed. Active by default.
  operationalStatus: text("operational_status", {
    enum: ["active", "on_hold", "dormant", "rejected", "archived"],
  })
    .notNull()
    .default("active"),
  priority: text("priority", {
    enum: ["low", "medium", "high", "critical"],
  })
    .notNull()
    .default("medium"),
  // Inventory assessment fields (free text, blank = not assessed):
  // how complex the project is, how hard it is to build, and the
  // estimated time to a minimum viable version.
  complexity: text("complexity").notNull().default(""),
  difficulty: text("difficulty").notNull().default(""),
  mvpTime: text("mvp_time").notNull().default(""),
  tags: text("tags").notNull().default(""),
  targetDate: text("target_date").notNull().default(""),
  budget: real("budget"),
  why: text("why").notNull().default(""),
  successCriteria: text("success_criteria").notNull().default(""),
  currentStageId: integer("current_stage_id"),
  // When this card was last extracted / refreshed from its source chat.
  // Null = never stamped (e.g. projects filed before this existed, or
  // created by hand). Kept separate from updatedAt on purpose: any edit
  // bumps updatedAt, but only a fresh chat extraction moves this.
  lastExtractedAt: integer("last_extracted_at", { mode: "timestamp_ms" }),
  // Source-chat bookkeeping, shown quietly at the very bottom of the
  // project detail page only (never on the list cards): how many source
  // chats have been extracted into this project (some projects are filed
  // from more than one chat), and whether the extracted chat text is
  // stored locally as an archive file. Both nullable: null = not
  // recorded yet (e.g. projects created by hand).
  sourceChatCount: integer("source_chat_count"),
  chatStoredLocally: integer("chat_stored_locally"),
  nextAction: text("next_action").notNull().default(""),
  blockedBy: text("blocked_by").notNull().default(""),
  risks: text("risks").notNull().default(""),
  // Settled calls that must not be re-opened, one per line - shown in
  // the Locked Decisions & Quirk Log panel under Risks on the project
  // page. Kept separate from the decisions list (which also tracks
  // replaced calls in the Calls tab).
  lockedDecisions: text("locked_decisions").notNull().default(""),
  // Known gotchas / quirks of this project, one per line. A line
  // starting with "CRITICAL" is surfaced as a red callout in the panel.
  quirks: text("quirks").notNull().default(""),
  notes: text("notes").notNull().default(""),
  createdAt: ts(),
  updatedAt: tsUpdated(),
});

export const stages = sqliteTable("stages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id")
    .notNull()
    .references(() => projects.id),
  position: integer("position").notNull().default(0),
  title: text("title").notNull(),
  whatToDo: text("what_to_do").notNull().default(""),
  how: text("how").notNull().default(""),
  whatNotToDo: text("what_not_to_do").notNull().default(""),
  outcome: text("outcome").notNull().default(""),
  targetDate: text("target_date").notNull().default(""),
  durationLabel: text("duration_label").notNull().default(""),
  status: text("status", { enum: ["not_started", "current", "done"] })
    .notNull()
    .default("not_started"),
  createdAt: ts(),
  updatedAt: tsUpdated(),
});

export const equipment = sqliteTable("equipment", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  stageId: integer("stage_id")
    .notNull()
    .references(() => stages.id),
  name: text("name").notNull(),
  bucket: text("bucket", {
    enum: ["buy_now", "buy_later", "dont_buy_yet"],
  })
    .notNull()
    .default("buy_now"),
  cost: real("cost"),
  actualCost: real("actual_cost"),
  bought: integer("bought").notNull().default(0),
  note: text("note").notNull().default(""),
  supplier: text("supplier").notNull().default(""),
  link: text("link").notNull().default(""),
  quantity: integer("quantity").notNull().default(1),
  createdAt: ts(),
});

export const checklistItems = sqliteTable("checklist_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  stageId: integer("stage_id")
    .notNull()
    .references(() => stages.id),
  text: text("text").notNull(),
  done: integer("done").notNull().default(0),
  position: integer("position").notNull().default(0),
  createdAt: ts(),
});

export const decisions = sqliteTable("decisions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id")
    .notNull()
    .references(() => projects.id),
  text: text("text").notNull(),
  replacedBy: text("replaced_by"),
  createdAt: ts(),
});

// features        - what the finished project will have, todo-style:
//                   one line each, ticked done when complete. Separate
//                   from stage checklists (the work path).
export const features = sqliteTable("features", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id")
    .notNull()
    .references(() => projects.id),
  title: text("title").notNull(),
  done: integer("done").notNull().default(0),
  position: integer("position").notNull().default(0),
  createdAt: ts(),
});

export const kbEntries = sqliteTable("kb_entries", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  body: text("body").notNull().default(""),
  tags: text("tags").notNull().default(""),
  createdAt: ts(),
  updatedAt: tsUpdated(),
});

export const kbProjectLinks = sqliteTable("kb_project_links", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  kbId: integer("kb_id")
    .notNull()
    .references(() => kbEntries.id),
  projectId: integer("project_id")
    .notNull()
    .references(() => projects.id),
});

// Per-stage reading list: which of a project's knowledge-base entries
// are useful while working on one specific stage. A stage link is only
// valid for an entry already linked to the stage's project (enforced
// in the setStageKbLinks action). Rendered in the stage as the
// "Read for this stage" list.
export const kbStageLinks = sqliteTable("kb_stage_links", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  kbId: integer("kb_id")
    .notNull()
    .references(() => kbEntries.id),
  stageId: integer("stage_id")
    .notNull()
    .references(() => stages.id),
});

export const kbChecklistLinks = sqliteTable("kb_checklist_links", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  kbId: integer("kb_id")
    .notNull()
    .references(() => kbEntries.id),
  checklistItemId: integer("checklist_item_id")
    .notNull()
    .references(() => checklistItems.id),
});

// Interactive process flows attached to a project (e.g. a recipe
// test loop): an ordered chain of steps the user walks through,
// where a step can be flagged loop_back - completing it restarts the chain
// and counts one completed loop on the flow.
export const flows = sqliteTable("flows", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id")
    .notNull()
    .references(() => projects.id),
  // The stage this workflow belongs to: the flow renders inside that
  // stage's expanded view, so the stage is the only path. Null = not
  // assigned yet (older flows); those render inside the project's
  // current stage until they are assigned.
  stageId: integer("stage_id").references(() => stages.id),
  title: text("title").notNull(),
  note: text("note").notNull().default(""),
  loops: integer("loops").notNull().default(0),
  createdAt: ts(),
  updatedAt: tsUpdated(),
});

export const flowSteps = sqliteTable("flow_steps", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  flowId: integer("flow_id")
    .notNull()
    .references(() => flows.id),
  position: integer("position").notNull().default(0),
  title: text("title").notNull(),
  detail: text("detail").notNull().default(""),
  icon: text("icon").notNull().default(""),
  status: text("status", { enum: ["todo", "doing", "done"] })
    .notNull()
    .default("todo"),
  loopBack: integer("loop_back").notNull().default(0),
  createdAt: ts(),
});

// User-managed dropdown options for the project form's selection fields
// (category and target audience). Projects store the chosen value as plain
// text; this table only holds the pick-list, so removing an option never
// rewrites a project that already uses it.
export const fieldOptions = sqliteTable("field_options", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  kind: text("kind", { enum: ["category", "audience"] }).notNull(),
  value: text("value").notNull(),
  createdAt: ts(),
});

export const projectResources = sqliteTable("project_resources", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id").notNull().references(() => projects.id),
  kind: text("kind", { enum: ["file", "web"] }).notNull(),
  name: text("name").notNull(),
  mimeType: text("mime_type").notNull().default("application/octet-stream"),
  size: integer("size").notNull().default(0),
  relativePath: text("relative_path"),
  localPath: text("local_path"),
  url: text("url"),
  note: text("note").notNull().default(""),
  addedAt: integer("added_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const resourceStageLinks = sqliteTable("resource_stage_links", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  resourceId: integer("resource_id")
    .notNull()
    .references(() => projectResources.id),
  stageId: integer("stage_id")
    .notNull()
    .references(() => stages.id),
});

/* Global app settings as key/value rows (first key: "currency").
   One row per setting; a missing row means the default applies. */
export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});
