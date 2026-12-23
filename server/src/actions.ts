// Actions for PlanVault.
//
// Data model: projects -> stages -> equipment + checklist items;
// projects -> decisions; kb_entries <-> projects via kb_project_links.
//
// `importProject` is the structured-intake path: an agent extracts a
// chat export into this exact shape and files it in one call, so the
// dashboard the user edits by hand and the agent-maintained data are
// the same rows. `seedDummyData` files the neutral sample content the
// public PlanVault ships with; it only runs on an empty database.

import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { unlink } from "node:fs/promises";
import { inspectLocalFile, listLocalDirectory, resolveResourceFile, resourceAvailable } from "./resource-storage";
import * as schema from "./schema";

// The project's Development Stage (stored in the `status` column).
const projectStatus = z.enum(["idea", "research", "planning", "building", "prototype", "operational", "expansion"]);
// The project's Operational Status: whether it is live right now.
const operationalStatus = z.enum(["active", "on_hold", "dormant", "rejected", "archived"]);
const projectPriority = z.enum(["low", "medium", "high", "critical"]);
const stageStatus = z.enum(["not_started", "current", "done"]);
const bucket = z.enum(["buy_now", "buy_later", "dont_buy_yet"]);
const optionKind = z.enum(["category", "audience"]);

 /* Global settings: the currencies the display currency can be set to.
   The stored setting is the code; the symbol is what money() prints in
   front of amounts. DEFAULT_CURRENCY applies when no row is stored. */
const CURRENCIES = [
  { code: "LKR", symbol: "Rs", label: "Sri Lanka Rupee (Rs)" },
  { code: "USD", symbol: "$", label: "US Dollar ($)" },
  { code: "EUR", symbol: "\u20ac", label: "Euro (\u20ac)" },
  { code: "GBP", symbol: "\u00a3", label: "British Pound (\u00a3)" },
  { code: "INR", symbol: "\u20b9", label: "Indian Rupee (\u20b9)" },
  { code: "AUD", symbol: "$", label: "Australian Dollar ($)" },
  { code: "CAD", symbol: "$", label: "Canadian Dollar ($)" },
  { code: "SGD", symbol: "$", label: "Singapore Dollar ($)" },
  { code: "JPY", symbol: "\u00a5", label: "Japanese Yen (\u00a5)" },
  { code: "CNY", symbol: "\u00a5", label: "Chinese Yuan (\u00a5)" },
] as const;
const DEFAULT_CURRENCY = "LKR";

/* The home view modes the defaultView setting can hold. */
const VIEW_MODES = ["compact", "list", "board"] as const;

// An ISO 8601 date-time string (e.g. "2026-11-29T06:26:00.000Z") used for
// the last-extracted stamp. Parsed loosely on purpose: any string
// Date.parse understands is accepted, then stored as a real timestamp.
const isoTimestamp = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .refine((v) => !Number.isNaN(Date.parse(v)), {
    message: "Must be a valid date and time.",
  });

function parseExtractedAt(v: string | null | undefined): Date | null {
  if (v == null || v === "") return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

function isSafeHttpUrl(v: string): boolean {
  try {
    const parsed = new URL(v);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

const optionalHttpLink = z
  .string()
  .trim()
  .max(1000)
  .refine((v) => v === "" || isSafeHttpUrl(v), {
    message: "Link must start with http:// or https:// (or be left blank).",
  });

const okResponse = z.object({ ok: z.boolean() });
const idResponse = z.object({ id: z.number() });

const projectSummary = z.object({
  id: z.number(),
  name: z.string(),
  idea: z.string(),
  category: z.string(),
  audience: z.string(),
  status: projectStatus,
  operationalStatus: operationalStatus,
  priority: projectPriority,
  complexity: z.string(),
  difficulty: z.string(),
  mvpTime: z.string(),
  targetDate: z.string(),
  budget: z.number().nullable(),
  why: z.string(),
  successCriteria: z.string(),
  nextAction: z.string(),
  blockedBy: z.string(),
  currentStageTitle: z.string().nullable(),
  currentStageNumber: z.number().nullable(),
  stageCount: z.number(),
  stagesDone: z.number(),
  checklistDone: z.number(),
  checklistTotal: z.number(),
  buyNowRemaining: z.number(),
  buyNowCount: z.number(),
  totalSpent: z.number(),
  totalEquipmentCost: z.number(),
  progressPercent: z.number(),
  updatedAt: z.string(),
  lastExtractedAt: z.string().nullable(),
});

const equipmentOut = z.object({
  id: z.number(),
  name: z.string(),
  bucket: bucket,
  cost: z.number().nullable(),
  actualCost: z.number().nullable(),
  bought: z.boolean(),
  note: z.string(),
  supplier: z.string(),
  link: z.string(),
  quantity: z.number(),
});

const checklistOut = z.object({
  id: z.number(),
  text: z.string(),
  done: z.boolean(),
  kbIds: z.array(z.number()),
});

const stageOut = z.object({
  id: z.number(),
  title: z.string(),
  whatToDo: z.string(),
  how: z.string(),
  whatNotToDo: z.string(),
  outcome: z.string(),
  targetDate: z.string(),
  durationLabel: z.string(),
  status: stageStatus,
  isCurrent: z.boolean(),
  stageCost: z.number(),
  spentCost: z.number(),
  equipment: z.array(equipmentOut),
  checklist: z.array(checklistOut),
  kbIds: z.array(z.number()),
});

const flowStepStatus = z.enum(["todo", "doing", "done"]);

const flowStepOut = z.object({
  id: z.number(),
  title: z.string(),
  detail: z.string(),
  icon: z.string(),
  status: flowStepStatus,
  loopBack: z.boolean(),
});

const flowOut = z.object({
  id: z.number(),
  title: z.string(),
  note: z.string(),
  loops: z.number(),
  stageId: z.number().nullable(),
  steps: z.array(flowStepOut),
});

const advanceResponse = z.object({
  ok: z.boolean(),
  looped: z.boolean(),
  loops: z.number(),
});

const decisionOut = z.object({
  id: z.number(),
  text: z.string(),
  replacedBy: z.string().nullable(),
  createdAt: z.string(),
});

const featureOut = z.object({
  id: z.number(),
  title: z.string(),
  done: z.boolean(),
});

const kbSummary = z.object({
  id: z.number(),
  title: z.string(),
  body: z.string(),
  projectIds: z.array(z.number()),
  updatedAt: z.string(),
});

const projectResourceSummary = z.object({
  id: z.number(),
  projectId: z.number(),
  kind: z.enum(["file", "web"]),
  name: z.string(),
  mimeType: z.string(),
  size: z.number(),
  url: z.string().nullable(),
  localPath: z.string().nullable(),
  available: z.boolean(),
  stageIds: z.array(z.number()),
  note: z.string(),
  addedAt: z.string(),
});

type Db = ReturnType<Ctx["db"]>;

/** Reject stage ids that do not belong to the project. Create
 *  handlers run this BEFORE inserting their row, so a bad stage list
 *  can never leave an orphan resource behind. */
async function assertStagesBelongToProject(db: Db, projectId: number, stageIds: number[]): Promise<void> {
  const wanted = [...new Set(stageIds)];
  if (wanted.length === 0) return;
  const stages = await db.select({ id: schema.stages.id }).from(schema.stages)
    .where(and(eq(schema.stages.projectId, projectId), inArray(schema.stages.id, wanted)));
  if (stages.length !== wanted.length) throw new Error("One of the chosen stages does not belong to this project.");
}

/** Link a resource to stages of its own project. Unknown or foreign
 *  stage ids are rejected; stages already linked are skipped. */
async function linkResourceStages(db: Db, resourceId: number, projectId: number, stageIds: number[]): Promise<void> {
  const wanted = [...new Set(stageIds)];
  if (wanted.length === 0) return;
  await assertStagesBelongToProject(db, projectId, wanted);
  const existing = await db.select().from(schema.resourceStageLinks)
    .where(eq(schema.resourceStageLinks.resourceId, resourceId));
  const have = new Set(existing.map((l) => l.stageId));
  for (const stageId of wanted) {
    if (!have.has(stageId)) {
      await db.insert(schema.resourceStageLinks).values({ resourceId, stageId });
    }
  }
}

async function loadProjectStages(db: Db, projectId: number) {
  return db
    .select()
    .from(schema.stages)
    .where(eq(schema.stages.projectId, projectId))
    .orderBy(asc(schema.stages.position), asc(schema.stages.id));
}

async function loadFlowSteps(db: Db, flowId: number) {
  return db
    .select()
    .from(schema.flowSteps)
    .where(eq(schema.flowSteps.flowId, flowId))
    .orderBy(asc(schema.flowSteps.position), asc(schema.flowSteps.id));
}

async function loadProjectFlows(db: Db, projectId: number) {
  const flowRows = await db
    .select()
    .from(schema.flows)
    .where(eq(schema.flows.projectId, projectId))
    .orderBy(asc(schema.flows.id));
  if (flowRows.length === 0) return [];
  const stepRows = await db
    .select()
    .from(schema.flowSteps)
    .where(inArray(schema.flowSteps.flowId, flowRows.map((flow) => flow.id)))
    .orderBy(asc(schema.flowSteps.position), asc(schema.flowSteps.id));
  const stepsByFlow = new Map<number, typeof stepRows>();
  for (const step of stepRows) {
    const steps = stepsByFlow.get(step.flowId) ?? [];
    steps.push(step);
    stepsByFlow.set(step.flowId, steps);
  }
  return flowRows.map((f) => {
    const steps = stepsByFlow.get(f.id) ?? [];
    return {
      id: f.id,
      title: f.title,
      note: f.note,
      loops: f.loops,
      stageId: f.stageId ?? null,
      steps: steps.map((s) => ({
        id: s.id,
        title: s.title,
        detail: s.detail,
        icon: s.icon,
        status: s.status,
        loopBack: s.loopBack === 1,
      })),
    };
  });
}

export const Actions = {
  getSettings: defineAction({
    description:
      "Returns the app's global settings: the display currency code plus the full currency list to choose from (code, symbol, label), and the default home view (compact, list or board). Settings live in their own table and apply app-wide.",
    request: z.object({}),
    response: z.object({
      currency: z.string(),
      currencies: z.array(
        z.object({ code: z.string(), symbol: z.string(), label: z.string() }),
      ),
      defaultView: z.string(),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.settings);
      const stored = new Map(rows.map((r) => [r.key, r.value]));
      const currencyStored = stored.get("currency");
      const currency = CURRENCIES.some((c) => c.code === currencyStored)
        ? currencyStored!
        : DEFAULT_CURRENCY;
      const viewStored = stored.get("defaultView");
      const defaultView = VIEW_MODES.some((v) => v === viewStored)
        ? viewStored!
        : "compact";
      return {
        currency,
        currencies: CURRENCIES.map((c) => ({ ...c })),
        defaultView,
      };
    },
  }),

  updateSetting: defineAction({
    description:
      "Changes one global setting. Keys: 'currency' (value must be one of the currency codes returned by getSettings; display only, stored amounts are never converted) and 'defaultView' (value compact, list or board - the view the Projects page opens in).",
    request: z.object({
      key: z.enum(["currency", "defaultView"]),
      value: z.string().trim().min(1).max(20),
    }),
    response: z.object({
      ok: z.literal(true),
      key: z.string(),
      value: z.string(),
    }),
    async handler(ctx, args) {
      if (
        args.key === "currency" &&
        !CURRENCIES.some((c) => c.code === args.value)
      ) {
        throw new Error(`Unknown currency code: ${args.value}`);
      }
      if (
        args.key === "defaultView" &&
        !VIEW_MODES.some((v) => v === args.value)
      ) {
        throw new Error(`Unknown default view: ${args.value}`);
      }
      const db = ctx.db<typeof schema>();
      await db
        .insert(schema.settings)
        .values({ key: args.key, value: args.value })
        .onConflictDoUpdate({
          target: schema.settings.key,
          set: { value: args.value },
        });
      return { ok: true as const, key: args.key, value: args.value };
    },
  }),

  getOverview: defineAction({
    description:
      "Returns every project with its current stage, next action, checklist progress and remaining Buy Now equipment total, plus the combined Buy Now list across all projects.",
    request: z.object({}),
    response: z.object({
      projects: z.array(projectSummary),
      combinedBuyNow: z.array(
        z.object({
          equipmentId: z.number(),
          name: z.string(),
          cost: z.number().nullable(),
          note: z.string(),
          supplier: z.string(),
          link: z.string(),
          quantity: z.number(),
          projectId: z.number(),
          projectName: z.string(),
          stageTitle: z.string(),
        }),
      ),
      combinedBuyLater: z.array(
        z.object({
          equipmentId: z.number(),
          name: z.string(),
          cost: z.number().nullable(),
          note: z.string(),
          supplier: z.string(),
          link: z.string(),
          quantity: z.number(),
          projectId: z.number(),
          projectName: z.string(),
          stageTitle: z.string(),
        }),
      ),
      combinedDontBuyYet: z.array(
        z.object({
          equipmentId: z.number(),
          name: z.string(),
          cost: z.number().nullable(),
          note: z.string(),
          supplier: z.string(),
          link: z.string(),
          quantity: z.number(),
          projectId: z.number(),
          projectName: z.string(),
          stageTitle: z.string(),
        }),
      ),
      totalBuyLaterRemaining: z.number(),
      totalDontBuyYetRemaining: z.number(),
      totalBuyNowRemaining: z.number(),
      totalBuyNowSpent: z.number(),
      totalSpent: z.number(),
      totalBudget: z.number(),
      activeCount: z.number(),
      kbCount: z.number(),
      categories: z.array(z.string()),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const projectRows = await db
        .select()
        .from(schema.projects)
        .orderBy(asc(schema.projects.id));
      const stageRows = await db
        .select()
        .from(schema.stages)
        .orderBy(asc(schema.stages.position), asc(schema.stages.id));
      const equipRows = await db.select().from(schema.equipment);
      const checkRows = await db.select().from(schema.checklistItems);
      const kbRows = await db.select({ id: schema.kbEntries.id }).from(schema.kbEntries);

      const stagesByProject = new Map<number, typeof stageRows>();
      for (const s of stageRows) {
        const list = stagesByProject.get(s.projectId) ?? [];
        list.push(s);
        stagesByProject.set(s.projectId, list);
      }
      const equipByStage = new Map<number, typeof equipRows>();
      for (const e of equipRows) {
        const list = equipByStage.get(e.stageId) ?? [];
        list.push(e);
        equipByStage.set(e.stageId, list);
      }
      const checkByStage = new Map<number, typeof checkRows>();
      for (const c of checkRows) {
        const list = checkByStage.get(c.stageId) ?? [];
        list.push(c);
        checkByStage.set(c.stageId, list);
      }
      const stageById = new Map(stageRows.map((s) => [s.id, s]));
      const projectById = new Map(projectRows.map((p) => [p.id, p]));

      const combinedBuyLater: typeof combinedBuyNow = [];
      const combinedDontBuyYet: typeof combinedBuyNow = [];
      let totalBuyLaterRemaining = 0;
      let totalDontBuyYetRemaining = 0;
      const combinedBuyNow: {
        equipmentId: number;
        name: string;
        cost: number | null;
        note: string;
        supplier: string;
        link: string;
        quantity: number;
        projectId: number;
        projectName: string;
        stageTitle: string;
      }[] = [];
      let totalBuyNowRemaining = 0;
      let totalBuyNowSpent = 0;
      let totalSpentAll = 0;
      let totalBudgetAll = 0;

      const projects = projectRows.map((p) => {
        const pStages = stagesByProject.get(p.id) ?? [];
        const currentStage =
          (p.currentStageId != null ? stageById.get(p.currentStageId) : undefined) ??
          pStages.find((s) => s.status === "current") ??
          null;
        let checklistDone = 0;
        let checklistTotal = 0;
        let buyNowRemaining = 0;
        let buyNowCount = 0;
        let totalSpent = 0;
        let totalEquipmentCost = 0;
        for (const s of pStages) {
          for (const c of checkByStage.get(s.id) ?? []) {
            checklistTotal += 1;
            if (c.done === 1) checklistDone += 1;
          }
          for (const e of equipByStage.get(s.id) ?? []) {
            const lineCost = (e.cost ?? 0) * (e.quantity || 1);
            totalEquipmentCost += lineCost;
            if (e.bought === 1) {
              // Actual spend: the recorded actual price wins; fall back
              // to the estimate when no actual was entered.
              const lineActual = (e.actualCost ?? e.cost ?? 0) * (e.quantity || 1);
              totalSpent += lineActual;
              if (e.bucket === "buy_now") totalBuyNowSpent += lineActual;
            }
            if (e.bucket === "buy_now" && e.bought !== 1) {
              buyNowCount += 1;
              buyNowRemaining += lineCost;
              combinedBuyNow.push({
                equipmentId: e.id,
                name: e.name,
                cost: e.cost,
                note: e.note,
                supplier: e.supplier,
                link: e.link,
                quantity: e.quantity,
                projectId: p.id,
                projectName: p.name,
                stageTitle: s.title,
              });
            }
            if (e.bought !== 1 && e.bucket !== "buy_now") {
              const item = {
                equipmentId: e.id,
                name: e.name,
                cost: e.cost,
                note: e.note,
                supplier: e.supplier,
                link: e.link,
                quantity: e.quantity,
                projectId: p.id,
                projectName: p.name,
                stageTitle: s.title,
              };
              if (e.bucket === "buy_later") {
                combinedBuyLater.push(item);
                totalBuyLaterRemaining += lineCost;
              } else {
                combinedDontBuyYet.push(item);
                totalDontBuyYetRemaining += lineCost;
              }
            }
          }
        }
        totalBuyNowRemaining += buyNowRemaining;
        totalSpentAll += totalSpent;
        totalBudgetAll += p.budget ?? 0;
        const stagesDone = pStages.filter((s) => s.status === "done").length;
        const progressParts: number[] = [];
        if (pStages.length > 0) progressParts.push(stagesDone / pStages.length);
        if (checklistTotal > 0) progressParts.push(checklistDone / checklistTotal);
        const progressPercent =
          progressParts.length === 0
            ? 0
            : Math.round((progressParts.reduce((a, b) => a + b, 0) / progressParts.length) * 100);
        const currentIndex = currentStage
          ? pStages.findIndex((s) => s.id === currentStage.id)
          : -1;
        return {
          id: p.id,
          name: p.name,
          idea: p.idea,
          category: p.category,
          audience: p.audience,
          status: p.status,
          operationalStatus: p.operationalStatus,
          priority: p.priority,
          complexity: p.complexity,
          difficulty: p.difficulty,
          mvpTime: p.mvpTime,
          targetDate: p.targetDate,
          budget: p.budget,
          why: p.why,
          successCriteria: p.successCriteria,
          nextAction: p.nextAction,
          blockedBy: p.blockedBy,
          currentStageTitle: currentStage ? currentStage.title : null,
          currentStageNumber: currentIndex >= 0 ? currentIndex + 1 : null,
          stageCount: pStages.length,
          stagesDone,
          checklistDone,
          checklistTotal,
          buyNowRemaining,
          buyNowCount,
          totalSpent,
          totalEquipmentCost,
          progressPercent,
          updatedAt: p.updatedAt.toISOString(),
          lastExtractedAt: p.lastExtractedAt
            ? p.lastExtractedAt.toISOString()
            : null,
        };
      });

      void projectById;
      const categories = [
        ...new Set(projectRows.map((p) => p.category).filter((c) => c !== "")),
      ].sort((a, b) => a.localeCompare(b));
      return {
        projects,
        combinedBuyNow,
        combinedBuyLater,
        combinedDontBuyYet,
        totalBuyLaterRemaining,
        totalDontBuyYetRemaining,
        totalBuyNowRemaining,
        totalBuyNowSpent,
        totalSpent: totalSpentAll,
        totalBudget: totalBudgetAll,
        activeCount: projectRows.filter((p) => p.operationalStatus === "active").length,
        kbCount: kbRows.length,
        categories,
      };
    },
  }),

  getProject: defineAction({
    description:
      "Returns one project's full card: details, ordered stages with equipment and checklists, decisions, linked knowledge-base entries, and its interactive process flows with their steps.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({
      project: z.object({
        id: z.number(),
        name: z.string(),
        idea: z.string(),
        category: z.string(),
        audience: z.string(),
        status: projectStatus,
        operationalStatus: operationalStatus,
        priority: projectPriority,
        complexity: z.string(),
        difficulty: z.string(),
        mvpTime: z.string(),
        targetDate: z.string(),
        budget: z.number().nullable(),
        why: z.string(),
        successCriteria: z.string(),
        nextAction: z.string(),
        blockedBy: z.string(),
        risks: z.string(),
        lockedDecisions: z.string(),
        quirks: z.string(),
        notes: z.string(),
        currentStageId: z.number().nullable(),
        lastExtractedAt: z.string().nullable(),
        sourceChatCount: z.number().nullable(),
        chatStoredLocally: z.boolean().nullable(),
        createdAt: z.string(),
        updatedAt: z.string(),
      }),
      stages: z.array(stageOut),
      decisions: z.array(decisionOut),
      features: z.array(featureOut),
      linkedKb: z.array(z.object({ id: z.number(), title: z.string() })),
      flows: z.array(flowOut),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.projects)
        .where(eq(schema.projects.id, args.id));
      const project = rows[0];
      if (!project) throw new Error("Project not found.");
      const stageRows = await loadProjectStages(db, args.id);
      const stageIds = stageRows.map((s) => s.id);
      const equipRows = stageIds.length
        ? await db
            .select()
            .from(schema.equipment)
            .where(inArray(schema.equipment.stageId, stageIds))
        : [];
      const checkRows = stageIds.length
        ? await db
            .select()
            .from(schema.checklistItems)
            .where(inArray(schema.checklistItems.stageId, stageIds))
            .orderBy(asc(schema.checklistItems.position), asc(schema.checklistItems.id))
        : [];
      const decisionRows = await db
        .select()
        .from(schema.decisions)
        .where(eq(schema.decisions.projectId, args.id))
        .orderBy(asc(schema.decisions.id));
      const featureRows = await db
        .select()
        .from(schema.features)
        .where(eq(schema.features.projectId, args.id))
        .orderBy(asc(schema.features.position), asc(schema.features.id));
      const linkRows = await db
        .select()
        .from(schema.kbProjectLinks)
        .where(eq(schema.kbProjectLinks.projectId, args.id));
      const kbIds = linkRows.map((l) => l.kbId);
      const kbRows = kbIds.length
        ? await db
            .select({ id: schema.kbEntries.id, title: schema.kbEntries.title })
            .from(schema.kbEntries)
            .where(inArray(schema.kbEntries.id, kbIds))
        : [];

      const equipByStage = new Map<number, typeof equipRows>();
      for (const e of equipRows) {
        const list = equipByStage.get(e.stageId) ?? [];
        list.push(e);
        equipByStage.set(e.stageId, list);
      }
      const checkByStage = new Map<number, typeof checkRows>();
      for (const c of checkRows) {
        const list = checkByStage.get(c.stageId) ?? [];
        list.push(c);
        checkByStage.set(c.stageId, list);
      }
      const stageKbRows = stageIds.length
        ? await db
            .select()
            .from(schema.kbStageLinks)
            .where(inArray(schema.kbStageLinks.stageId, stageIds))
        : [];
      const kbIdsByStage = new Map<number, number[]>();
      for (const l of stageKbRows) {
        const list = kbIdsByStage.get(l.stageId) ?? [];
        list.push(l.kbId);
        kbIdsByStage.set(l.stageId, list);
      }
      const itemIds = checkRows.map((c) => c.id);
      const itemKbRows = itemIds.length
        ? await db
            .select()
            .from(schema.kbChecklistLinks)
            .where(inArray(schema.kbChecklistLinks.checklistItemId, itemIds))
        : [];
      const kbIdsByItem = new Map<number, number[]>();
      for (const l of itemKbRows) {
        const list = kbIdsByItem.get(l.checklistItemId) ?? [];
        list.push(l.kbId);
        kbIdsByItem.set(l.checklistItemId, list);
      }

      return {
        project: {
          id: project.id,
          name: project.name,
          idea: project.idea,
          category: project.category,
          audience: project.audience,
          status: project.status,
          operationalStatus: project.operationalStatus,
          priority: project.priority,
          complexity: project.complexity,
          difficulty: project.difficulty,
          mvpTime: project.mvpTime,
          targetDate: project.targetDate,
          budget: project.budget,
          why: project.why,
          successCriteria: project.successCriteria,
          nextAction: project.nextAction,
          blockedBy: project.blockedBy,
          risks: project.risks,
          lockedDecisions: project.lockedDecisions,
          quirks: project.quirks,
          notes: project.notes,
          currentStageId: project.currentStageId,
          lastExtractedAt: project.lastExtractedAt
            ? project.lastExtractedAt.toISOString()
            : null,
          sourceChatCount: project.sourceChatCount,
          chatStoredLocally:
            project.chatStoredLocally == null
              ? null
              : project.chatStoredLocally === 1,
          createdAt: project.createdAt.toISOString(),
          updatedAt: project.updatedAt.toISOString(),
        },
        stages: stageRows.map((s) => {
          const eqs = equipByStage.get(s.id) ?? [];
          return {
            id: s.id,
            title: s.title,
            whatToDo: s.whatToDo,
            how: s.how,
            whatNotToDo: s.whatNotToDo,
            outcome: s.outcome,
            targetDate: s.targetDate,
            durationLabel: s.durationLabel,
            status: s.status,
            isCurrent:
              project.currentStageId === s.id ||
              (project.currentStageId == null && s.status === "current"),
            stageCost: eqs.reduce((sum, e) => sum + (e.cost ?? 0) * (e.quantity || 1), 0),
            spentCost: eqs
              .filter((e) => e.bought === 1)
              .reduce((sum, e) => sum + (e.actualCost ?? e.cost ?? 0) * (e.quantity || 1), 0),
            equipment: eqs.map((e) => ({
              id: e.id,
              name: e.name,
              bucket: e.bucket,
              cost: e.cost,
              actualCost: e.actualCost,
              bought: e.bought === 1,
              note: e.note,
              supplier: e.supplier,
              link: e.link,
              quantity: e.quantity,
            })),
            checklist: (checkByStage.get(s.id) ?? []).map((c) => ({
              id: c.id,
              text: c.text,
              done: c.done === 1,
              kbIds: kbIdsByItem.get(c.id) ?? [],
            })),
            kbIds: kbIdsByStage.get(s.id) ?? [],
          };
        }),
        decisions: decisionRows.map((d) => ({
          id: d.id,
          text: d.text,
          replacedBy: d.replacedBy,
          createdAt: d.createdAt.toISOString(),
        })),
        features: featureRows.map((f) => ({
          id: f.id,
          title: f.title,
          done: f.done === 1,
        })),
        linkedKb: kbRows,
        flows: await loadProjectFlows(db, args.id),
      };
    },
  }),

  createProject: defineAction({
    description: "Creates a new project card with its basic fields.",
    request: z.object({
      name: z.string().trim().min(1).max(200),
      idea: z.string().max(500).default(""),
      category: z.string().trim().max(100).default(""),
      audience: z.string().trim().max(100).default(""),
      status: projectStatus.default("idea"),
      operationalStatus: operationalStatus.default("active"),
      priority: projectPriority.default("medium"),
      complexity: z.string().trim().max(100).default(""),
      difficulty: z.string().trim().max(100).default(""),
      mvpTime: z.string().trim().max(100).default(""),
      targetDate: z.string().max(20).default(""),
      budget: z.number().nonnegative().max(100000000).nullable().default(null),
      why: z.string().max(2000).default(""),
      successCriteria: z.string().max(2000).default(""),
      nextAction: z.string().max(500).default(""),
      blockedBy: z.string().max(500).default(""),
      risks: z.string().max(3000).default(""),
      lockedDecisions: z.string().max(3000).default(""),
      quirks: z.string().max(3000).default(""),
      notes: z.string().max(5000).default(""),
      lastExtractedAt: isoTimestamp.nullable().default(null),
      sourceChatCount: z.number().int().min(0).max(999).nullable().default(null),
      chatStoredLocally: z.boolean().nullable().default(null),
    }),
    response: idResponse,
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const result = await db
        .insert(schema.projects)
        .values({
          name: args.name,
          idea: args.idea,
          category: args.category,
          audience: args.audience,
          status: args.status,
          operationalStatus: args.operationalStatus,
          priority: args.priority,
          complexity: args.complexity,
          difficulty: args.difficulty,
          mvpTime: args.mvpTime,
          targetDate: args.targetDate,
          budget: args.budget,
          why: args.why,
          successCriteria: args.successCriteria,
          nextAction: args.nextAction,
          blockedBy: args.blockedBy,
          risks: args.risks,
          lockedDecisions: args.lockedDecisions,
          quirks: args.quirks,
          notes: args.notes,
          lastExtractedAt: parseExtractedAt(args.lastExtractedAt),
          sourceChatCount: args.sourceChatCount,
          chatStoredLocally:
            args.chatStoredLocally == null ? null : args.chatStoredLocally ? 1 : 0,
        })
        .returning({ id: schema.projects.id });
      const inserted = result[0];
      if (!inserted) throw new Error("Could not create the project.");
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  updateProject: defineAction({
    description:
      "Updates a project's fields, including its development stage and operational status, next action, free notes and which stage is current.",
    request: z.object({
      id: z.number().int().positive(),
      name: z.string().trim().min(1).max(200).optional(),
      idea: z.string().max(500).optional(),
      category: z.string().trim().max(100).optional(),
      audience: z.string().trim().max(100).optional(),
      status: projectStatus.optional(),
      operationalStatus: operationalStatus.optional(),
      priority: projectPriority.optional(),
      complexity: z.string().trim().max(100).optional(),
      difficulty: z.string().trim().max(100).optional(),
      mvpTime: z.string().trim().max(100).optional(),
      targetDate: z.string().max(20).optional(),
      budget: z.number().nonnegative().max(100000000).nullable().optional(),
      why: z.string().max(2000).optional(),
      successCriteria: z.string().max(2000).optional(),
      nextAction: z.string().max(500).optional(),
      blockedBy: z.string().max(500).optional(),
      risks: z.string().max(3000).optional(),
      lockedDecisions: z.string().max(3000).optional(),
      quirks: z.string().max(3000).optional(),
      notes: z.string().max(5000).optional(),
      currentStageId: z.number().int().positive().nullable().optional(),
      lastExtractedAt: isoTimestamp.nullable().optional(),
      sourceChatCount: z.number().int().min(0).max(999).nullable().optional(),
      chatStoredLocally: z.boolean().nullable().optional(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const { id, lastExtractedAt, chatStoredLocally, ...fields } = args;
      await db
        .update(schema.projects)
        .set({
          ...fields,
          ...(lastExtractedAt !== undefined
            ? { lastExtractedAt: parseExtractedAt(lastExtractedAt) }
            : {}),
          ...(chatStoredLocally !== undefined
            ? { chatStoredLocally: chatStoredLocally == null ? null : chatStoredLocally ? 1 : 0 }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(schema.projects.id, id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  markExtracted: defineAction({
    description:
      "Stamps a project's last-extracted time to now. Call this after filing or refreshing a project from its source chat, so the user can see the card is current with the latest chat.",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.projects)
        .set({ lastExtractedAt: new Date(), updatedAt: new Date() })
        .where(eq(schema.projects.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteProject: defineAction({
    description:
      "Deletes a project together with its stages, equipment, checklists, decisions, knowledge-base links and process flows.",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const stageRows = await loadProjectStages(db, args.id);
      const stageIds = stageRows.map((s) => s.id);
      const flowRows = await db
        .select({ id: schema.flows.id })
        .from(schema.flows)
        .where(eq(schema.flows.projectId, args.id));
      const flowIds = flowRows.map((f) => f.id);
      const resources = await db.select().from(schema.projectResources)
        .where(eq(schema.projectResources.projectId, args.id));
      const statements: BatchItem<"sqlite">[] = [];
      if (flowIds.length) {
        statements.push(
          db.delete(schema.flowSteps).where(inArray(schema.flowSteps.flowId, flowIds)),
        );
        statements.push(db.delete(schema.flows).where(eq(schema.flows.projectId, args.id)));
      }
      if (resources.length > 0) {
        // Stage links must go before the stages themselves: they hold a
        // foreign key to stages, so deleting stages first fails the
        // whole delete whenever a resource is linked to a stage.
        statements.push(db.delete(schema.resourceStageLinks)
          .where(inArray(schema.resourceStageLinks.resourceId, resources.map((r) => r.id))));
      }
      if (stageIds.length) {
        statements.push(
          db.delete(schema.equipment).where(inArray(schema.equipment.stageId, stageIds)),
        );
        const projectItemRows = await db
          .select({ id: schema.checklistItems.id })
          .from(schema.checklistItems)
          .where(inArray(schema.checklistItems.stageId, stageIds));
        if (projectItemRows.length > 0) {
          statements.push(
            db
              .delete(schema.kbChecklistLinks)
              .where(
                inArray(
                  schema.kbChecklistLinks.checklistItemId,
                  projectItemRows.map((i) => i.id),
                ),
              ),
          );
        }
        statements.push(
          db
            .delete(schema.checklistItems)
            .where(inArray(schema.checklistItems.stageId, stageIds)),
        );
        statements.push(
          db
            .delete(schema.kbStageLinks)
            .where(inArray(schema.kbStageLinks.stageId, stageIds)),
        );
        statements.push(db.delete(schema.stages).where(eq(schema.stages.projectId, args.id)));
      }
      statements.push(
        db.delete(schema.decisions).where(eq(schema.decisions.projectId, args.id)),
      );
      statements.push(
        db.delete(schema.features).where(eq(schema.features.projectId, args.id)),
      );
      statements.push(
        db
          .delete(schema.kbProjectLinks)
          .where(eq(schema.kbProjectLinks.projectId, args.id)),
      );
      statements.push(db.delete(schema.projectResources).where(eq(schema.projectResources.projectId, args.id)));
      statements.push(db.delete(schema.projects).where(eq(schema.projects.id, args.id)));
      const [first, ...rest] = statements;
      if (first) await db.batch([first, ...rest]);
      await Promise.all(resources.filter((resource) => resource.kind === "file" && resource.relativePath)
        .map(async (resource) => {
          const filePath = resolveResourceFile(resource.relativePath!);
          if (filePath) await unlink(filePath).catch(() => {});
        }));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  listFieldOptions: defineAction({
    description:
      "Lists the saved dropdown options for the project category and target audience selection fields, merged with any values already in use on projects, sorted alphabetically.",
    request: z.object({}),
    response: z.object({
      categories: z.array(z.string()),
      audiences: z.array(z.string()),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const optionRows = await db.select().from(schema.fieldOptions);
      const projectRows = await db
        .select({ category: schema.projects.category, audience: schema.projects.audience })
        .from(schema.projects);
      const collect = (kind: "category" | "audience") => {
        const values = new Set<string>();
        for (const o of optionRows) if (o.kind === kind) values.add(o.value);
        for (const p of projectRows) {
          const v = kind === "category" ? p.category : p.audience;
          if (v !== "") values.add(v);
        }
        return [...values].sort((a, b) => a.localeCompare(b));
      };
      return { categories: collect("category"), audiences: collect("audience") };
    },
  }),

  addFieldOption: defineAction({
    description:
      "Adds a value to the category or target audience dropdown list (duplicates are ignored).",
    request: z.object({
      kind: optionKind,
      value: z.string().trim().min(1).max(100),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const existing = await db
        .select()
        .from(schema.fieldOptions)
        .where(eq(schema.fieldOptions.kind, args.kind));
      const dupe = existing.some(
        (o) => o.value.toLowerCase() === args.value.toLowerCase(),
      );
      if (!dupe) {
        await db
          .insert(schema.fieldOptions)
          .values({ kind: args.kind, value: args.value });
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteFieldOption: defineAction({
    description:
      "Removes a value from the category or target audience dropdown list. Projects already using the value keep it.",
    request: z.object({
      kind: optionKind,
      value: z.string().trim().min(1).max(100),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const existing = await db
        .select()
        .from(schema.fieldOptions)
        .where(eq(schema.fieldOptions.kind, args.kind));
      const row = existing.find(
        (o) => o.value.toLowerCase() === args.value.toLowerCase(),
      );
      if (row) {
        await db
          .delete(schema.fieldOptions)
          .where(eq(schema.fieldOptions.id, row.id));
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  createStage: defineAction({
    description: "Adds a stage to a project's roadmap.",
    request: z.object({
      projectId: z.number().int().positive(),
      title: z.string().trim().min(1).max(200),
      whatToDo: z.string().max(3000).default(""),
      how: z.string().max(3000).default(""),
      whatNotToDo: z.string().max(3000).default(""),
      outcome: z.string().max(2000).default(""),
      targetDate: z.string().max(20).default(""),
      durationLabel: z.string().max(100).default(""),
      status: stageStatus.default("not_started"),
    }),
    response: idResponse,
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const existing = await loadProjectStages(db, args.projectId);
      const result = await db
        .insert(schema.stages)
        .values({
          projectId: args.projectId,
          position:
            existing.length > 0
              ? Math.max(...existing.map((s) => s.position)) + 1
              : 0,
          title: args.title,
          whatToDo: args.whatToDo,
          how: args.how,
          whatNotToDo: args.whatNotToDo,
          outcome: args.outcome,
          targetDate: args.targetDate,
          durationLabel: args.durationLabel,
          status: args.status,
        })
        .returning({ id: schema.stages.id });
      const inserted = result[0];
      if (!inserted) throw new Error("Could not add the stage.");
      if (args.status === "current") {
        await db
          .update(schema.projects)
          .set({ currentStageId: inserted.id, updatedAt: new Date() })
          .where(eq(schema.projects.id, args.projectId));
      }
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  updateStage: defineAction({
    description:
      "Updates a stage's title, guidance fields or status; marking it current also points the project at it. moveTo is a 1-based position in the project's roadmap - the stage takes that spot and the stages in between shift to fill.",
    request: z.object({
      id: z.number().int().positive(),
      title: z.string().trim().min(1).max(200).optional(),
      whatToDo: z.string().max(3000).optional(),
      how: z.string().max(3000).optional(),
      whatNotToDo: z.string().max(3000).optional(),
      outcome: z.string().max(2000).optional(),
      targetDate: z.string().max(20).optional(),
      durationLabel: z.string().max(100).optional(),
      status: stageStatus.optional(),
      moveTo: z.number().int().positive().optional(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const { id, moveTo, ...fields } = args;
      if (moveTo !== undefined) {
        const stageRows = await db
          .select({ projectId: schema.stages.projectId })
          .from(schema.stages)
          .where(eq(schema.stages.id, id));
        const stageRow = stageRows[0];
        if (stageRow) {
          const siblings = await loadProjectStages(db, stageRow.projectId);
          const from = siblings.findIndex((s) => s.id === id);
          const to = Math.min(Math.max(moveTo - 1, 0), siblings.length - 1);
          if (from >= 0 && to !== from) {
            const [moved] = siblings.splice(from, 1);
            if (moved) {
              siblings.splice(to, 0, moved);
              const updates = siblings
                .map((s, i) => ({ s, i }))
                .filter(({ s, i }) => s.position !== i)
                .map(({ s, i }) =>
                  db
                    .update(schema.stages)
                    .set({ position: i })
                    .where(eq(schema.stages.id, s.id)),
                );
              const [first, ...rest] = updates;
              if (first) await db.batch([first, ...rest]);
            }
          }
        }
      }
      await db
        .update(schema.stages)
        .set({ ...fields, updatedAt: new Date() })
        .where(eq(schema.stages.id, id));
      if (args.status === "current") {
        const rows = await db
          .select({ projectId: schema.stages.projectId })
          .from(schema.stages)
          .where(eq(schema.stages.id, id));
        const row = rows[0];
        if (row) {
          // Only one stage per project is 'current'.
          const siblings = await loadProjectStages(db, row.projectId);
          const statements: BatchItem<"sqlite">[] = siblings
            .filter((s) => s.id !== id && s.status === "current")
            .map((s) =>
              db
                .update(schema.stages)
                .set({ status: "not_started" })
                .where(eq(schema.stages.id, s.id)),
            );
          statements.push(
            db
              .update(schema.projects)
              .set({ currentStageId: id, updatedAt: new Date() })
              .where(eq(schema.projects.id, row.projectId)),
          );
          const [first, ...rest] = statements;
          if (first) await db.batch([first, ...rest]);
        }
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  resetProjectProgress: defineAction({
    description: "Resets completed stages in a project to not started in one request.",
    request: z.object({ projectId: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await db.update(schema.stages)
        .set({ status: "not_started", updatedAt: new Date() })
        .where(and(eq(schema.stages.projectId, args.projectId), eq(schema.stages.status, "done")));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  moveStage: defineAction({
    description: "Moves a stage one step up or down in its project's roadmap order.",
    request: z.object({
      id: z.number().int().positive(),
      direction: z.enum(["up", "down"]),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.stages)
        .where(eq(schema.stages.id, args.id));
      const stage = rows[0];
      if (!stage) throw new Error("Stage not found.");
      const siblings = await loadProjectStages(db, stage.projectId);
      const index = siblings.findIndex((s) => s.id === args.id);
      const swapIndex = args.direction === "up" ? index - 1 : index + 1;
      const other = siblings[swapIndex];
      if (index < 0 || !other) return { ok: true };
      const [moved] = siblings.splice(index, 1);
      if (!moved) return { ok: true };
      siblings.splice(swapIndex, 0, moved);
      const updates = siblings
        .map((s, i) => ({ s, i }))
        .filter(({ s, i }) => s.position !== i)
        .map(({ s, i }) =>
          db
            .update(schema.stages)
            .set({ position: i })
            .where(eq(schema.stages.id, s.id)),
        );
      const [first, ...rest] = updates;
      if (first) await db.batch([first, ...rest]);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteStage: defineAction({
    description: "Deletes a stage together with its equipment, checklist items and any workflow attached to it, with the workflow's steps.",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.stages)
        .where(eq(schema.stages.id, args.id));
      const stage = rows[0];
      if (!stage) return { ok: true };
      const flowRows = await db
        .select({ id: schema.flows.id })
        .from(schema.flows)
        .where(eq(schema.flows.stageId, args.id));
      const flowIds = flowRows.map((f) => f.id);
      const statements: BatchItem<"sqlite">[] = [];
      if (flowIds.length > 0) {
        statements.push(
          db.delete(schema.flowSteps).where(inArray(schema.flowSteps.flowId, flowIds)),
        );
      }
      const stageItemRows = await db
        .select({ id: schema.checklistItems.id })
        .from(schema.checklistItems)
        .where(eq(schema.checklistItems.stageId, args.id));
      if (stageItemRows.length > 0) {
        statements.push(
          db
            .delete(schema.kbChecklistLinks)
            .where(
              inArray(
                schema.kbChecklistLinks.checklistItemId,
                stageItemRows.map((i) => i.id),
              ),
            ),
        );
      }
      statements.push(
        db.delete(schema.flows).where(eq(schema.flows.stageId, args.id)),
        db.delete(schema.equipment).where(eq(schema.equipment.stageId, args.id)),
        db
          .delete(schema.checklistItems)
          .where(eq(schema.checklistItems.stageId, args.id)),
        db
          .delete(schema.kbStageLinks)
          .where(eq(schema.kbStageLinks.stageId, args.id)),
        db
          .delete(schema.resourceStageLinks)
          .where(eq(schema.resourceStageLinks.stageId, args.id)),
        db.delete(schema.stages).where(eq(schema.stages.id, args.id)),
      );
      const [first, ...rest] = statements;
      if (first) await db.batch([first, ...rest]);
      const projectRows = await db
        .select({ currentStageId: schema.projects.currentStageId })
        .from(schema.projects)
        .where(eq(schema.projects.id, stage.projectId));
      if (projectRows[0]?.currentStageId === args.id) {
        await db
          .update(schema.projects)
          .set({ currentStageId: null, updatedAt: new Date() })
          .where(eq(schema.projects.id, stage.projectId));
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  createEquipment: defineAction({
    description: "Adds an equipment item to a stage in one of the three buy buckets.",
    request: z.object({
      stageId: z.number().int().positive(),
      name: z.string().trim().min(1).max(200),
      bucket: bucket.default("buy_now"),
      cost: z.number().nonnegative().max(100000000).nullable().default(null),
      actualCost: z.number().nonnegative().max(100000000).nullable().default(null),
      note: z.string().max(1000).default(""),
      supplier: z.string().max(200).default(""),
      link: optionalHttpLink.default(""),
      quantity: z.number().int().min(1).max(9999).default(1),
    }),
    response: idResponse,
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const result = await db
        .insert(schema.equipment)
        .values({
          stageId: args.stageId,
          name: args.name,
          bucket: args.bucket,
          cost: args.cost,
          actualCost: args.actualCost,
          note: args.note,
          supplier: args.supplier,
          link: args.link,
          quantity: args.quantity,
        })
        .returning({ id: schema.equipment.id });
      const inserted = result[0];
      if (!inserted) throw new Error("Could not add the equipment.");
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  updateEquipment: defineAction({
    description:
      "Updates an equipment item: name, bucket, estimated cost, actual cost paid, note, or bought flag.",
    request: z.object({
      id: z.number().int().positive(),
      name: z.string().trim().min(1).max(200).optional(),
      bucket: bucket.optional(),
      cost: z.number().nonnegative().max(100000000).nullable().optional(),
      actualCost: z.number().nonnegative().max(100000000).nullable().optional(),
      note: z.string().max(1000).optional(),
      supplier: z.string().max(200).optional(),
      link: optionalHttpLink.optional(),
      quantity: z.number().int().min(1).max(9999).optional(),
      bought: z.boolean().optional(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const { id, bought, ...fields } = args;
      await db
        .update(schema.equipment)
        .set({ ...fields, ...(bought !== undefined ? { bought: bought ? 1 : 0 } : {}) })
        .where(eq(schema.equipment.id, id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteEquipment: defineAction({
    description: "Deletes one equipment item.",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.equipment).where(eq(schema.equipment.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  createChecklistItem: defineAction({
    description:
      "Adds a progress checklist item to a stage. Without insertAt the item is appended as the last step; insertAt is a 1-based position - the item lands there and every step at or after it shifts down one.",
    request: z.object({
      stageId: z.number().int().positive(),
      text: z.string().trim().min(1).max(300),
      insertAt: z.number().int().positive().optional(),
    }),
    response: idResponse,
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const existing = await db
        .select({ id: schema.checklistItems.id, position: schema.checklistItems.position })
        .from(schema.checklistItems)
        .where(eq(schema.checklistItems.stageId, args.stageId))
        .orderBy(asc(schema.checklistItems.position), asc(schema.checklistItems.id));
      const target =
        args.insertAt === undefined
          ? existing.length > 0
            ? Math.max(...existing.map((item) => item.position)) + 1
            : 0
          : Math.min(Math.max(args.insertAt - 1, 0), existing.length);
      if (target < existing.length) {
        const shifts: BatchItem<"sqlite">[] = existing
          .filter((item) => item.position >= target)
          .map((item) =>
            db
              .update(schema.checklistItems)
              .set({ position: item.position + 1 })
              .where(eq(schema.checklistItems.id, item.id)),
          );
        if (shifts.length > 0) await db.batch(shifts as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
      }
      const result = await db
        .insert(schema.checklistItems)
        .values({ stageId: args.stageId, text: args.text, position: target })
        .returning({ id: schema.checklistItems.id });
      const inserted = result[0];
      if (!inserted) throw new Error("Could not add the checklist item.");
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  updateChecklistItem: defineAction({
    description:
      "Renames a checklist item, toggles its done state, or moves it within its stage: moveTo is a 1-based position - the item takes that spot and the steps in between shift to fill.",
    request: z.object({
      id: z.number().int().positive(),
      text: z.string().trim().min(1).max(300).optional(),
      done: z.boolean().optional(),
      moveTo: z.number().int().positive().optional(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const { id, done, moveTo, ...fields } = args;
      if (moveTo !== undefined) {
        const self = await db
          .select({ stageId: schema.checklistItems.stageId })
          .from(schema.checklistItems)
          .where(eq(schema.checklistItems.id, id));
        const stageId = self[0]?.stageId;
        if (stageId !== undefined) {
          const items = await db
            .select({ id: schema.checklistItems.id, position: schema.checklistItems.position })
            .from(schema.checklistItems)
            .where(eq(schema.checklistItems.stageId, stageId))
            .orderBy(asc(schema.checklistItems.position), asc(schema.checklistItems.id));
          const from = items.findIndex((item) => item.id === id);
          const to = Math.min(Math.max(moveTo - 1, 0), items.length - 1);
          if (from >= 0 && to !== from) {
            const reordered = [...items];
            const [moved] = reordered.splice(from, 1);
            if (moved) {
              reordered.splice(to, 0, moved);
              const shifts: BatchItem<"sqlite">[] = [];
              reordered.forEach((item, index) => {
                if (item.position !== index) {
                  shifts.push(
                    db
                      .update(schema.checklistItems)
                      .set({ position: index })
                      .where(eq(schema.checklistItems.id, item.id)),
                  );
                }
              });
              if (shifts.length > 0) {
                await db.batch(shifts as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
              }
            }
          }
        }
      }
      if (fields.text !== undefined || done !== undefined) {
        await db
          .update(schema.checklistItems)
          .set({ ...fields, ...(done !== undefined ? { done: done ? 1 : 0 } : {}) })
          .where(eq(schema.checklistItems.id, id));
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteChecklistItem: defineAction({
    description: "Deletes one checklist item.",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await db.batch([
        db
          .delete(schema.kbChecklistLinks)
          .where(eq(schema.kbChecklistLinks.checklistItemId, args.id)),
        db.delete(schema.checklistItems).where(eq(schema.checklistItems.id, args.id)),
      ]);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  createDecision: defineAction({
    description: "Records a decision already made on a project.",
    request: z.object({
      projectId: z.number().int().positive(),
      text: z.string().trim().min(1).max(1000),
    }),
    response: idResponse,
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const result = await db
        .insert(schema.decisions)
        .values({ projectId: args.projectId, text: args.text })
        .returning({ id: schema.decisions.id });
      const inserted = result[0];
      if (!inserted) throw new Error("Could not record the decision.");
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  updateDecision: defineAction({
    description:
      "Edits a decision, or marks it replaced by a newer decision (the old text stays visible).",
    request: z.object({
      id: z.number().int().positive(),
      text: z.string().trim().min(1).max(1000).optional(),
      replacedBy: z.string().max(1000).nullable().optional(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const { id, ...fields } = args;
      await db
        .update(schema.decisions)
        .set(fields)
        .where(eq(schema.decisions.id, id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteDecision: defineAction({
    description: "Deletes one recorded decision.",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.decisions).where(eq(schema.decisions.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  createFeature: defineAction({
    description:
      "Adds one feature to a project's Features list (todo-style: what the finished project will have, ticked done when complete).",
    request: z.object({
      projectId: z.number().int().positive(),
      title: z.string().trim().min(1).max(300),
    }),
    response: idResponse,
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const existing = await db
        .select({ position: schema.features.position })
        .from(schema.features)
        .where(eq(schema.features.projectId, args.projectId));
      const nextPosition = existing.length
        ? Math.max(...existing.map((f) => f.position)) + 1
        : 0;
      const result = await db
        .insert(schema.features)
        .values({ projectId: args.projectId, title: args.title, position: nextPosition })
        .returning({ id: schema.features.id });
      const inserted = result[0];
      if (!inserted) throw new Error("Could not add the feature.");
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  updateFeature: defineAction({
    description:
      "Renames a feature or ticks it done / not done on the project's Features list.",
    request: z.object({
      id: z.number().int().positive(),
      title: z.string().trim().min(1).max(300).optional(),
      done: z.boolean().optional(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const fields: { title?: string; done?: number } = {};
      if (args.title !== undefined) fields.title = args.title;
      if (args.done !== undefined) fields.done = args.done ? 1 : 0;
      if (Object.keys(fields).length) {
        await db
          .update(schema.features)
          .set(fields)
          .where(eq(schema.features.id, args.id));
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteFeature: defineAction({
    description: "Deletes one feature from a project's Features list.",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.features).where(eq(schema.features.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  listKb: defineAction({
    description:
      "Lists all knowledge-base entries with the ids of the projects each is linked to.",
    request: z.object({ projectId: z.number().int().positive().optional() }),
    response: z.object({ entries: z.array(kbSummary) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const targetLinks = args.projectId == null ? null : await db
        .select({ kbId: schema.kbProjectLinks.kbId })
        .from(schema.kbProjectLinks)
        .where(eq(schema.kbProjectLinks.projectId, args.projectId));
      const targetIds = targetLinks?.map((row) => row.kbId) ?? null;
      const rows = targetIds === null
        ? await db.select().from(schema.kbEntries).orderBy(asc(schema.kbEntries.title))
        : targetIds.length
          ? await db.select().from(schema.kbEntries).where(inArray(schema.kbEntries.id, targetIds)).orderBy(asc(schema.kbEntries.title))
          : [];
      const rowIds = rows.map((row) => row.id);
      const links = rowIds.length
        ? await db.select().from(schema.kbProjectLinks).where(inArray(schema.kbProjectLinks.kbId, rowIds))
        : [];
      const byKb = new Map<number, number[]>();
      for (const l of links) {
        const list = byKb.get(l.kbId) ?? [];
        list.push(l.projectId);
        byKb.set(l.kbId, list);
      }
      return {
        entries: rows.map((r) => ({
          id: r.id,
          title: r.title,
          body: r.body,
          projectIds: byKb.get(r.id) ?? [],
          updatedAt: r.updatedAt.toISOString(),
        })),
      };
    },
  }),

  browseLocalFiles: defineAction({
    description: "Lists one folder on this machine for the in-app file browser: subfolders and files with sizes, the parent folder, and the drive roots on Windows. Read-only - nothing is opened or changed. With no path, starts at the user's home folder.",
    request: z.object({ path: z.string().trim().max(2000).optional() }),
    response: z.object({
      path: z.string(),
      parent: z.string().nullable(),
      roots: z.array(z.string()),
      entries: z.array(z.object({
        name: z.string(),
        kind: z.enum(["dir", "file"]),
        size: z.number(),
      })),
      truncated: z.boolean(),
    }),
    async handler(_ctx, args) {
      return listLocalDirectory(args.path);
    },
  }),

  listProjectResources: defineAction({
    description: "Lists files and web links attached to one project.",
    request: z.object({ projectId: z.number().int().positive() }),
    response: z.object({ resources: z.array(projectResourceSummary) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.projectResources)
        .where(eq(schema.projectResources.projectId, args.projectId))
        .orderBy(asc(schema.projectResources.addedAt), asc(schema.projectResources.id));
      const links = rows.length === 0 ? [] : await db.select().from(schema.resourceStageLinks)
        .where(inArray(schema.resourceStageLinks.resourceId, rows.map((r) => r.id)));
      const stageIdsByResource = new Map<number, number[]>();
      for (const link of links) {
        const list = stageIdsByResource.get(link.resourceId) ?? [];
        list.push(link.stageId);
        stageIdsByResource.set(link.resourceId, list);
      }
      return { resources: rows.map((row) => ({
        id: row.id, projectId: row.projectId, kind: row.kind, name: row.name,
        mimeType: row.mimeType, size: row.size, url: row.url,
        localPath: row.localPath,
        available: row.kind === "web" ? true : resourceAvailable(row),
        stageIds: stageIdsByResource.get(row.id) ?? [],
        note: row.note, addedAt: row.addedAt.toISOString(),
      })) };
    },
  }),

  createWebResource: defineAction({
    description: "Adds an HTTP or HTTPS web link to a project's resources.",
    request: z.object({
      projectId: z.number().int().positive(),
      name: z.string().trim().min(1).max(255),
      url: z.string().trim().url().max(2000).refine(isSafeHttpUrl, "URL must use http or https."),
      note: z.string().max(1000).default(""),
      stageIds: z.array(z.number().int().positive()).max(50).default([]),
    }),
    response: idResponse,
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await assertStagesBelongToProject(db, args.projectId, args.stageIds);
      const [created] = await db.insert(schema.projectResources).values({
        projectId: args.projectId, kind: "web", name: args.name, url: args.url, note: args.note,
      }).returning({ id: schema.projectResources.id });
      if (!created) throw new Error("Could not add the web resource.");
      await linkResourceStages(db, created.id, args.projectId, args.stageIds);
      ctx.invalidateQueries();
      return { id: created.id };
    },
  }),

  createFileReference: defineAction({
    description: "Registers a reference to a file on this machine on a project. PlanVault stores only the file's path, size and type - the file itself is never copied, moved or deleted by PlanVault.",
    request: z.object({
      projectId: z.number().int().positive(),
      path: z.string().trim().min(1).max(2000),
      name: z.string().trim().max(255).optional(),
      note: z.string().max(1000).default(""),
      stageIds: z.array(z.number().int().positive()).max(50).default([]),
    }),
    response: idResponse,
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [project] = await db.select({ id: schema.projects.id }).from(schema.projects)
        .where(eq(schema.projects.id, args.projectId));
      if (!project) throw new Error("Project not found.");
      const info = inspectLocalFile(args.path.replace(/^["']|["']$/g, ""));
      if (!info) throw new Error(`File not found: ${args.path}`);
      await assertStagesBelongToProject(db, args.projectId, args.stageIds);
      const [created] = await db.insert(schema.projectResources).values({
        projectId: args.projectId, kind: "file",
        name: (args.name && args.name.trim()) || info.name,
        mimeType: info.mimeType, size: info.size,
        localPath: info.path, note: args.note,
      }).returning({ id: schema.projectResources.id });
      if (!created) throw new Error("Could not add the file reference.");
      await linkResourceStages(db, created.id, args.projectId, args.stageIds);
      ctx.invalidateQueries();
      return { id: created.id };
    },
  }),

  deleteProjectResource: defineAction({
    description: "Removes a resource from a project. Removing a file reference deletes only the reference - the file on disk is never touched. Removing a legacy managed copy deletes that copy too.",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const [resource] = await db.select().from(schema.projectResources)
        .where(eq(schema.projectResources.id, args.id));
      if (!resource) return { ok: true };
      await db.delete(schema.resourceStageLinks).where(eq(schema.resourceStageLinks.resourceId, args.id));
      await db.delete(schema.projectResources).where(eq(schema.projectResources.id, args.id));
      if (resource.kind === "file" && resource.relativePath) {
        const copyPath = resolveResourceFile(resource.relativePath);
        if (copyPath) await unlink(copyPath).catch(() => {});
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  linkResourceToStage: defineAction({
    description: "Links a project resource to one of the project's stages, so it shows on that stage as well as in the Resources tab.",
    request: z.object({
      resourceId: z.number().int().positive(),
      stageId: z.number().int().positive(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const [resource] = await db.select().from(schema.projectResources)
        .where(eq(schema.projectResources.id, args.resourceId));
      if (!resource) throw new Error("Resource not found.");
      const [stage] = await db.select().from(schema.stages)
        .where(eq(schema.stages.id, args.stageId));
      if (!stage) throw new Error("Stage not found.");
      if (stage.projectId !== resource.projectId) throw new Error("That stage belongs to a different project.");
      const existing = await db.select().from(schema.resourceStageLinks)
        .where(and(eq(schema.resourceStageLinks.resourceId, args.resourceId), eq(schema.resourceStageLinks.stageId, args.stageId)));
      if (existing.length === 0) {
        await db.insert(schema.resourceStageLinks).values({ resourceId: args.resourceId, stageId: args.stageId });
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  unlinkResourceFromStage: defineAction({
    description: "Removes the link between a project resource and a stage. The resource itself stays on the project.",
    request: z.object({
      resourceId: z.number().int().positive(),
      stageId: z.number().int().positive(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.resourceStageLinks)
        .where(and(eq(schema.resourceStageLinks.resourceId, args.resourceId), eq(schema.resourceStageLinks.stageId, args.stageId)));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  createKb: defineAction({
    description: "Creates a knowledge-base entry, optionally linked to projects.",
    request: z.object({
      title: z.string().trim().min(1).max(200),
      body: z.string().max(10000).default(""),
      projectIds: z.array(z.number().int().positive()).default([]),
    }),
    response: idResponse,
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const result = await db
        .insert(schema.kbEntries)
        .values({ title: args.title, body: args.body })
        .returning({ id: schema.kbEntries.id });
      const inserted = result[0];
      if (!inserted) throw new Error("Could not create the knowledge entry.");
      if (args.projectIds.length) {
        const statements = args.projectIds.map((projectId) =>
          db
            .insert(schema.kbProjectLinks)
            .values({ kbId: inserted.id, projectId }),
        );
        const [first, ...rest] = statements;
        if (first) await db.batch([first, ...rest]);
      }
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  updateKb: defineAction({
    description:
      "Updates a knowledge-base entry; when projectIds is given it replaces the entry's project links.",
    request: z.object({
      id: z.number().int().positive(),
      title: z.string().trim().min(1).max(200).optional(),
      body: z.string().max(10000).optional(),
      projectIds: z.array(z.number().int().positive()).optional(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const { id, projectIds, ...fields } = args;
      await db
        .update(schema.kbEntries)
        .set({ ...fields, updatedAt: new Date() })
        .where(eq(schema.kbEntries.id, id));
      if (projectIds !== undefined) {
        const statements: BatchItem<"sqlite">[] = [
          db.delete(schema.kbProjectLinks).where(eq(schema.kbProjectLinks.kbId, id)),
          ...projectIds.map((projectId) =>
            db.insert(schema.kbProjectLinks).values({ kbId: id, projectId }),
          ),
        ];
        // Stage reading lists may only point at entries linked to the
        // stage's project: drop this entry's stage links on any project
        // it is no longer linked to.
        const stageLinks = await db
          .select()
          .from(schema.kbStageLinks)
          .where(eq(schema.kbStageLinks.kbId, id));
        if (stageLinks.length) {
          const stageRows = await db
            .select({ id: schema.stages.id, projectId: schema.stages.projectId })
            .from(schema.stages)
            .where(
              inArray(
                schema.stages.id,
                stageLinks.map((l) => l.stageId),
              ),
            );
          const projectByStage = new Map(stageRows.map((s) => [s.id, s.projectId]));
          for (const l of stageLinks) {
            const pid = projectByStage.get(l.stageId);
            if (pid == null || !projectIds.includes(pid)) {
              statements.push(
                db.delete(schema.kbStageLinks).where(eq(schema.kbStageLinks.id, l.id)),
              );
            }
          }
        }
        const [first, ...rest] = statements;
        if (first) await db.batch([first, ...rest]);
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteKb: defineAction({
    description: "Deletes a knowledge-base entry and its project links.",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await db.batch([
        db.delete(schema.kbProjectLinks).where(eq(schema.kbProjectLinks.kbId, args.id)),
        db.delete(schema.kbStageLinks).where(eq(schema.kbStageLinks.kbId, args.id)),
        db.delete(schema.kbChecklistLinks).where(eq(schema.kbChecklistLinks.kbId, args.id)),
        db.delete(schema.kbEntries).where(eq(schema.kbEntries.id, args.id)),
      ]);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setStageKbLinks: defineAction({
    description:
      "Replaces one stage's 'Read for this stage' knowledge list. Only entries already linked to the stage's project can be put on a stage; anything else is rejected.",
    request: z.object({
      stageId: z.number().int().positive(),
      kbIds: z.array(z.number().int().positive()).max(50),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const stageRows = await db
        .select()
        .from(schema.stages)
        .where(eq(schema.stages.id, args.stageId));
      const stage = stageRows[0];
      if (!stage) throw new Error("Stage not found.");
      const projectLinks = await db
        .select({ kbId: schema.kbProjectLinks.kbId })
        .from(schema.kbProjectLinks)
        .where(eq(schema.kbProjectLinks.projectId, stage.projectId));
      const allowed = new Set(projectLinks.map((l) => l.kbId));
      const wanted = [...new Set(args.kbIds)];
      if (wanted.some((id) => !allowed.has(id))) {
        throw new Error(
          "A stage can only list knowledge that is linked to its project.",
        );
      }
      const statements: BatchItem<"sqlite">[] = [
        db
          .delete(schema.kbStageLinks)
          .where(eq(schema.kbStageLinks.stageId, args.stageId)),
        ...wanted.map((kbId) =>
          db.insert(schema.kbStageLinks).values({ kbId, stageId: args.stageId }),
        ),
      ];
      const [first, ...rest] = statements;
      if (first) await db.batch([first, ...rest]);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setChecklistItemKbLinks: defineAction({
    description:
      "Replaces one checklist step's tagged knowledge entries (its 'More info' list on the step card). Only entries already linked to the step's project can be tagged; anything else is rejected.",
    request: z.object({
      itemId: z.number().int().positive(),
      kbIds: z.array(z.number().int().positive()).max(50),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const itemRows = await db
        .select()
        .from(schema.checklistItems)
        .where(eq(schema.checklistItems.id, args.itemId));
      const item = itemRows[0];
      if (!item) throw new Error("Checklist item not found.");
      const stageRows = await db
        .select()
        .from(schema.stages)
        .where(eq(schema.stages.id, item.stageId));
      const stage = stageRows[0];
      if (!stage) throw new Error("Stage not found.");
      const projectLinks = await db
        .select({ kbId: schema.kbProjectLinks.kbId })
        .from(schema.kbProjectLinks)
        .where(eq(schema.kbProjectLinks.projectId, stage.projectId));
      const allowed = new Set(projectLinks.map((l) => l.kbId));
      const wanted = [...new Set(args.kbIds)];
      if (wanted.some((id) => !allowed.has(id))) {
        throw new Error(
          "A step can only list knowledge that is linked to its project.",
        );
      }
      const statements: BatchItem<"sqlite">[] = [
        db
          .delete(schema.kbChecklistLinks)
          .where(eq(schema.kbChecklistLinks.checklistItemId, args.itemId)),
        ...wanted.map((kbId) =>
          db
            .insert(schema.kbChecklistLinks)
            .values({ kbId, checklistItemId: args.itemId }),
        ),
      ];
      const [first, ...rest] = statements;
      if (first) await db.batch([first, ...rest]);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  search: defineAction({
    description:
      "Full-text search across projects, stages, equipment, decisions and knowledge-base entries; returns grouped matches with the project each belongs to.",
    request: z.object({ query: z.string().trim().min(1).max(200) }),
    response: z.object({
      projects: z.array(
        z.object({ id: z.number(), name: z.string(), matchedIn: z.string() }),
      ),
      stages: z.array(
        z.object({
          id: z.number(),
          title: z.string(),
          projectId: z.number(),
          projectName: z.string(),
          matchedIn: z.string(),
        }),
      ),
      equipment: z.array(
        z.object({
          id: z.number(),
          name: z.string(),
          projectId: z.number(),
          projectName: z.string(),
          stageTitle: z.string(),
        }),
      ),
      decisions: z.array(
        z.object({
          id: z.number(),
          text: z.string(),
          projectId: z.number(),
          projectName: z.string(),
        }),
      ),
      kb: z.array(z.object({ id: z.number(), title: z.string(), matchedIn: z.string() })),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const q = args.query.toLowerCase();
      const hit = (...fields: (string | null | undefined)[]) =>
        fields.some((f) => f != null && f.toLowerCase().includes(q));
      const projectRows = await db.select().from(schema.projects);
      const stageRows = await db.select().from(schema.stages);
      const equipRows = await db.select().from(schema.equipment);
      const decisionRows = await db.select().from(schema.decisions);
      const kbRows = await db.select().from(schema.kbEntries);
      const projectById = new Map(projectRows.map((p) => [p.id, p]));
      const stageById = new Map(stageRows.map((s) => [s.id, s]));

      return {
        projects: projectRows
          .filter((p) => hit(p.name, p.idea, p.category, p.audience, p.nextAction, p.notes, p.why, p.successCriteria, p.blockedBy, p.risks))
          .map((p) => ({
            id: p.id,
            name: p.name,
            matchedIn: hit(p.name)
              ? "name"
              : hit(p.idea)
                ? "idea"
                : hit(p.category)
                  ? "category"
                  : hit(p.audience)
                    ? "audience"
                    : hit(p.nextAction)
                      ? "next action"
                      : "details",
          })),
        stages: stageRows
          .filter((s) => hit(s.title, s.whatToDo, s.how, s.whatNotToDo, s.outcome))
          .map((s) => ({
            id: s.id,
            title: s.title,
            projectId: s.projectId,
            projectName: projectById.get(s.projectId)?.name ?? "",
            matchedIn: hit(s.title) ? "title" : "stage notes",
          })),
        equipment: equipRows
          .filter((e) => hit(e.name, e.note, e.supplier))
          .flatMap((e) => {
            const stage = stageById.get(e.stageId);
            if (!stage) return [];
            return [
              {
                id: e.id,
                name: e.name,
                projectId: stage.projectId,
                projectName: projectById.get(stage.projectId)?.name ?? "",
                stageTitle: stage.title,
              },
            ];
          }),
        decisions: decisionRows
          .filter((d) => hit(d.text, d.replacedBy))
          .map((d) => ({
            id: d.id,
            text: d.text,
            projectId: d.projectId,
            projectName: projectById.get(d.projectId)?.name ?? "",
          })),
        kb: kbRows
          .filter((k) => hit(k.title, k.body))
          .map((k) => ({
            id: k.id,
            title: k.title,
            matchedIn: hit(k.title) ? "title" : "body",
          })),
      };
    },
  }),

  importProject: defineAction({
    description:
      "Structured intake: creates a complete project card in one call - details, ordered stages (each with equipment buckets and checklist items), decisions, HTTP/HTTPS web resources, links to existing knowledge-base entries, and new knowledge-base entries created and linked by the same import - a new entry can also join stages' reading lists (stageIndexes) and be tagged onto individual checklist steps as their More info (stepRefs). Local files are added separately as references with createFileReference - imports carry web resources only.",
    request: z.object({
      name: z.string().trim().min(1).max(200),
      idea: z.string().max(500).default(""),
      category: z.string().trim().max(100).default(""),
      audience: z.string().trim().max(100).default(""),
      status: projectStatus.default("idea"),
      operationalStatus: operationalStatus.default("active"),
      priority: projectPriority.default("medium"),
      complexity: z.string().trim().max(100).default(""),
      difficulty: z.string().trim().max(100).default(""),
      mvpTime: z.string().trim().max(100).default(""),
      targetDate: z.string().max(20).default(""),
      budget: z.number().nonnegative().max(100000000).nullable().default(null),
      why: z.string().max(2000).default(""),
      successCriteria: z.string().max(2000).default(""),
      nextAction: z.string().max(500).default(""),
      blockedBy: z.string().max(500).default(""),
      risks: z.string().max(3000).default(""),
      lockedDecisions: z.string().max(3000).default(""),
      quirks: z.string().max(3000).default(""),
      notes: z.string().max(5000).default(""),
      // When the source chat was extracted. Omit to stamp the moment of
      // this import (the usual case: the chat is being filed right now).
      lastExtractedAt: isoTimestamp.optional(),
      // Source-chat bookkeeping for the bottom of the project page: how
      // many chats were extracted into this project, and whether the
      // extracted chat text is stored locally as an archive file.
      sourceChatCount: z.number().int().min(0).max(999).nullable().optional(),
      chatStoredLocally: z.boolean().nullable().optional(),
      currentStageIndex: z.number().int().min(0).optional(),
      stages: z
        .array(
          z.object({
            title: z.string().trim().min(1).max(200),
            whatToDo: z.string().max(3000).default(""),
            how: z.string().max(3000).default(""),
            whatNotToDo: z.string().max(3000).default(""),
            outcome: z.string().max(2000).default(""),
            targetDate: z.string().max(20).default(""),
            durationLabel: z.string().max(100).default(""),
            status: stageStatus.default("not_started"),
            equipment: z
              .array(
                z.object({
                  name: z.string().trim().min(1).max(200),
                  bucket: bucket.default("buy_now"),
                  cost: z.number().nonnegative().max(100000000).nullable().default(null),
                  actualCost: z.number().nonnegative().max(100000000).nullable().default(null),
                  note: z.string().max(1000).default(""),
                  supplier: z.string().max(200).default(""),
                  link: optionalHttpLink.default(""),
                  quantity: z.number().int().min(1).max(9999).default(1),
                }),
              )
              .default([]),
            checklist: z.array(z.string().trim().min(1).max(300)).default([]),
          }),
        )
        .default([]),
      decisions: z.array(z.string().trim().min(1).max(1000)).default([]),
      // Feature titles for the project's Features list (todo-style,
      // all start not done, in array order).
      features: z.array(z.string().trim().min(1).max(300)).max(200).default([]),
      kbIds: z.array(z.number().int().positive()).default([]),
      // New knowledge-base entries to create with this import. Each one is
      // linked to the new project, and `stageIndexes` additionally puts it
      // on the "Read for this stage" list of those stages (0-based indexes
      // into this import's own `stages` array). `stepRefs` tags the entry
      // onto individual checklist steps as their "More info" - each ref is
      // a stage index plus a step index into that stage's checklist, both
      // 0-based into this import.
      kb: z
        .array(
          z.object({
            title: z.string().trim().min(1).max(200),
            body: z.string().max(10000).default(""),
            stageIndexes: z.array(z.number().int().min(0)).default([]),
            stepRefs: z
              .array(
                z.object({
                  stageIndex: z.number().int().min(0),
                  stepIndex: z.number().int().min(0),
                }),
              )
              .max(50)
              .default([]),
          }),
        )
        .default([]),
      resources: z.array(z.object({
        name: z.string().trim().min(1).max(255),
        url: z.string().trim().url().max(2000).refine(isSafeHttpUrl, "URL must use http or https."),
        note: z.string().max(1000).default(""),
      })).max(100).default([]),
    }),
    response: idResponse,
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      // Reject unknown knowledge-base ids up front, with a readable
      // message, instead of letting the link insert fail on the foreign
      // key after the project has already been created.
      if (args.kbIds.length > 0) {
        const known = await db
          .select({ id: schema.kbEntries.id })
          .from(schema.kbEntries)
          .where(inArray(schema.kbEntries.id, args.kbIds));
        const knownIds = new Set(known.map((k) => k.id));
        const unknownIds = args.kbIds.filter((id) => !knownIds.has(id));
        if (unknownIds.length > 0) {
          throw new Error(
            `Unknown knowledge-base ids in kbIds: ${unknownIds.join(", ")}. Remove them, or create those knowledge entries first.`,
          );
        }
      }
      // Same idea for the new knowledge entries: a stageIndexes entry can
      // only point at a stage this import itself creates, and a bad index
      // is rejected before anything is written.
      for (const entry of args.kb) {
        const badIndexes = entry.stageIndexes.filter(
          (idx) => idx >= args.stages.length,
        );
        if (badIndexes.length > 0) {
          throw new Error(
            args.stages.length > 0
              ? `Knowledge entry "${entry.title}" has stageIndexes [${badIndexes.join(", ")}], but the import has ${args.stages.length} stage(s), so the usable indexes are 0 to ${args.stages.length - 1}. Fix stageIndexes to point at stages in this import.`
              : `Knowledge entry "${entry.title}" has stageIndexes [${badIndexes.join(", ")}], but the import has no stages. Remove stageIndexes, or add the stages it belongs to.`,
          );
        }
        // stepRefs get the same treatment: the stage index must exist in
        // this import, and the step index must exist in that stage's
        // checklist - both rejected before anything is written.
        for (const ref of entry.stepRefs) {
          if (ref.stageIndex >= args.stages.length) {
            throw new Error(
              args.stages.length > 0
                ? `Knowledge entry "${entry.title}" has a stepRefs entry with stageIndex ${ref.stageIndex}, but the import has ${args.stages.length} stage(s), so the usable stage indexes are 0 to ${args.stages.length - 1}. Fix stepRefs to point at stages in this import.`
                : `Knowledge entry "${entry.title}" has a stepRefs entry with stageIndex ${ref.stageIndex}, but the import has no stages. Remove stepRefs, or add the stages it belongs to.`,
            );
          }
          const stepCount = args.stages[ref.stageIndex]?.checklist.length ?? 0;
          if (ref.stepIndex >= stepCount) {
            throw new Error(
              stepCount > 0
                ? `Knowledge entry "${entry.title}" has a stepRefs entry with stepIndex ${ref.stepIndex} for stage ${ref.stageIndex}, but that stage has ${stepCount} checklist step(s), so the usable step indexes are 0 to ${stepCount - 1}. Fix stepRefs to point at steps in this import.`
                : `Knowledge entry "${entry.title}" has a stepRefs entry for stage ${ref.stageIndex}, but that stage has no checklist steps. Remove that stepRef, or add the step it belongs to.`,
            );
          }
        }
      }
      const projectResult = await db
        .insert(schema.projects)
        .values({
          name: args.name,
          idea: args.idea,
          category: args.category,
          audience: args.audience,
          status: args.status,
          operationalStatus: args.operationalStatus,
          priority: args.priority,
          complexity: args.complexity,
          difficulty: args.difficulty,
          mvpTime: args.mvpTime,
          targetDate: args.targetDate,
          budget: args.budget,
          why: args.why,
          successCriteria: args.successCriteria,
          nextAction: args.nextAction,
          blockedBy: args.blockedBy,
          risks: args.risks,
          lockedDecisions: args.lockedDecisions,
          quirks: args.quirks,
          notes: args.notes,
          lastExtractedAt: parseExtractedAt(args.lastExtractedAt) ?? new Date(),
          sourceChatCount: args.sourceChatCount ?? null,
          chatStoredLocally:
            args.chatStoredLocally == null ? null : args.chatStoredLocally ? 1 : 0,
        })
        .returning({ id: schema.projects.id });
      const project = projectResult[0];
      if (!project) throw new Error("Could not create the project.");

      let currentStageId: number | null = null;
      const stageIds: (number | null)[] = [];
      const checklistIdsByStage: (number | null)[][] = [];
      for (let i = 0; i < args.stages.length; i++) {
        const stage = args.stages[i];
        if (!stage) {
          stageIds.push(null);
          checklistIdsByStage.push([]);
          continue;
        }
        const isCurrent =
          args.currentStageIndex === i || stage.status === "current";
        const stageResult = await db
          .insert(schema.stages)
          .values({
            projectId: project.id,
            position: i,
            title: stage.title,
            whatToDo: stage.whatToDo,
            how: stage.how,
            whatNotToDo: stage.whatNotToDo,
            outcome: stage.outcome,
            targetDate: stage.targetDate,
            durationLabel: stage.durationLabel,
            status: isCurrent ? "current" : stage.status,
          })
          .returning({ id: schema.stages.id });
        const stageRow = stageResult[0];
        stageIds.push(stageRow?.id ?? null);
        if (!stageRow) {
          checklistIdsByStage.push([]);
          continue;
        }
        if (isCurrent && currentStageId === null) currentStageId = stageRow.id;
        const statements: BatchItem<"sqlite">[] = [];
        for (const e of stage.equipment) {
          statements.push(
            db.insert(schema.equipment).values({
              stageId: stageRow.id,
              name: e.name,
              bucket: e.bucket,
              cost: e.cost,
              actualCost: e.actualCost,
              note: e.note,
              supplier: e.supplier,
              link: e.link,
              quantity: e.quantity,
            }),
          );
        }
        const [first, ...rest] = statements;
        if (first) await db.batch([first, ...rest]);
        // Checklist items are inserted one by one (not in the batch
        // above) so their ids are known: a knowledge entry's stepRefs
        // link to them in the tail batch below.
        const itemIds: (number | null)[] = [];
        for (const [position, text] of stage.checklist.entries()) {
          const itemResult = await db
            .insert(schema.checklistItems)
            .values({ stageId: stageRow.id, text, position })
            .returning({ id: schema.checklistItems.id });
          itemIds.push(itemResult[0]?.id ?? null);
        }
        checklistIdsByStage.push(itemIds);
      }

      // Create the import's own knowledge entries (the same insert the
      // createKb action uses), then link them in the tail batch below.
      const newKbIds: number[] = [];
      for (const entry of args.kb) {
        const kbResult = await db
          .insert(schema.kbEntries)
          .values({ title: entry.title, body: entry.body })
          .returning({ id: schema.kbEntries.id });
        const kbRow = kbResult[0];
        if (!kbRow) throw new Error("Could not create a knowledge entry.");
        newKbIds.push(kbRow.id);
      }

      const tail: BatchItem<"sqlite">[] = [];
      for (const text of args.decisions) {
        tail.push(db.insert(schema.decisions).values({ projectId: project.id, text }));
      }
      args.features.forEach((title, index) => {
        tail.push(
          db.insert(schema.features).values({ projectId: project.id, title, position: index }),
        );
      });
      for (const kbId of args.kbIds) {
        tail.push(
          db.insert(schema.kbProjectLinks).values({ kbId, projectId: project.id }),
        );
      }
      for (const resource of args.resources) {
        tail.push(db.insert(schema.projectResources).values({
          projectId: project.id,
          kind: "web",
          name: resource.name,
          url: resource.url,
          note: resource.note,
        }));
      }
      args.kb.forEach((entry, i) => {
        const kbId = newKbIds[i];
        if (kbId == null) return;
        tail.push(
          db.insert(schema.kbProjectLinks).values({ kbId, projectId: project.id }),
        );
        // Stage reading lists can only point at entries linked to the
        // stage's project - the project link just queued above is exactly
        // that, so the stage links are safe to add in the same batch.
        for (const idx of new Set(entry.stageIndexes)) {
          const stageId = stageIds[idx];
          if (stageId != null) {
            tail.push(db.insert(schema.kbStageLinks).values({ kbId, stageId }));
          }
        }
        const seenRefs = new Set<string>();
        for (const ref of entry.stepRefs) {
          const key = `${ref.stageIndex}:${ref.stepIndex}`;
          if (seenRefs.has(key)) continue;
          seenRefs.add(key);
          const itemId = checklistIdsByStage[ref.stageIndex]?.[ref.stepIndex];
          if (itemId != null) {
            tail.push(
              db
                .insert(schema.kbChecklistLinks)
                .values({ kbId, checklistItemId: itemId }),
            );
          }
        }
      });
      if (currentStageId !== null) {
        tail.push(
          db
            .update(schema.projects)
            .set({ currentStageId, updatedAt: new Date() })
            .where(eq(schema.projects.id, project.id)),
        );
      }
      const [firstTail, ...restTail] = tail;
      if (firstTail) await db.batch([firstTail, ...restTail]);

      ctx.invalidateQueries();
      return { id: project.id };
    },
  }),

  createFlow: defineAction({
    description:
      "Creates an interactive process flow on a project, optionally with its steps in order. The first step starts as the one being worked on.",
    request: z.object({
      projectId: z.number().int().positive(),
      stageId: z.number().int().positive().nullable().default(null),
      title: z.string().trim().min(1).max(120),
      note: z.string().max(1000).default(""),
      steps: z
        .array(
          z.object({
            title: z.string().trim().min(1).max(120),
            detail: z.string().max(1000).default(""),
            icon: z.string().max(40).default(""),
            loopBack: z.boolean().default(false),
          }),
        )
        .max(30)
        .default([]),
    }),
    response: idResponse,
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const result = await db
        .insert(schema.flows)
        .values({
          projectId: args.projectId,
          stageId: args.stageId,
          title: args.title,
          note: args.note,
        })
        .returning({ id: schema.flows.id });
      const inserted = result[0];
      if (!inserted) throw new Error("Could not create the flow.");
      if (args.steps.length) {
        const statements = args.steps.map((s, i) =>
          db.insert(schema.flowSteps).values({
            flowId: inserted.id,
            position: i,
            title: s.title,
            detail: s.detail,
            icon: s.icon,
            status: i === 0 ? ("doing" as const) : ("todo" as const),
            loopBack: s.loopBack ? 1 : 0,
          }),
        );
        const [first, ...rest] = statements;
        if (first) await db.batch([first, ...rest]);
      }
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  updateFlow: defineAction({
    description:
      "Renames a process flow, edits its note, or moves it to another stage of the same project (stageId null leaves it unassigned).",
    request: z.object({
      id: z.number().int().positive(),
      title: z.string().trim().min(1).max(120).optional(),
      note: z.string().max(1000).optional(),
      stageId: z.number().int().positive().nullable().optional(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const { id, ...fields } = args;
      if (fields.stageId != null) {
        const flowRows = await db
          .select({ projectId: schema.flows.projectId })
          .from(schema.flows)
          .where(eq(schema.flows.id, id));
        const stageRows = await db
          .select({ projectId: schema.stages.projectId })
          .from(schema.stages)
          .where(eq(schema.stages.id, fields.stageId));
        if (
          !flowRows[0] ||
          !stageRows[0] ||
          stageRows[0].projectId !== flowRows[0].projectId
        ) {
          throw new Error("A workflow can only move to a stage of its own project.");
        }
      }
      await db
        .update(schema.flows)
        .set({ ...fields, updatedAt: new Date() })
        .where(eq(schema.flows.id, id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteFlow: defineAction({
    description: "Deletes a process flow together with all its steps.",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await db.batch([
        db.delete(schema.flowSteps).where(eq(schema.flowSteps.flowId, args.id)),
        db.delete(schema.flows).where(eq(schema.flows.id, args.id)),
      ]);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addFlowStep: defineAction({
    description: "Appends a step to the end of a process flow.",
    request: z.object({
      flowId: z.number().int().positive(),
      title: z.string().trim().min(1).max(120),
      detail: z.string().max(1000).default(""),
      icon: z.string().max(40).default(""),
      loopBack: z.boolean().default(false),
    }),
    response: idResponse,
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const existing = await loadFlowSteps(db, args.flowId);
      const result = await db
        .insert(schema.flowSteps)
        .values({
          flowId: args.flowId,
          position:
            existing.length > 0
              ? Math.max(...existing.map((s) => s.position)) + 1
              : 0,
          title: args.title,
          detail: args.detail,
          icon: args.icon,
          status: existing.length === 0 ? "doing" : "todo",
          loopBack: args.loopBack ? 1 : 0,
        })
        .returning({ id: schema.flowSteps.id });
      const inserted = result[0];
      if (!inserted) throw new Error("Could not add the step.");
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  updateFlowStep: defineAction({
    description:
      "Edits a flow step's title, detail, icon, or whether completing it loops the flow back to the start.",
    request: z.object({
      id: z.number().int().positive(),
      title: z.string().trim().min(1).max(120).optional(),
      detail: z.string().max(1000).optional(),
      icon: z.string().max(40).optional(),
      loopBack: z.boolean().optional(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const { id, loopBack, ...fields } = args;
      await db
        .update(schema.flowSteps)
        .set({ ...fields, ...(loopBack !== undefined ? { loopBack: loopBack ? 1 : 0 } : {}) })
        .where(eq(schema.flowSteps.id, id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setFlowStepStatus: defineAction({
    description:
      "Sets one flow step's status: todo, doing or done. Only one step is 'doing' at a time - marking a step doing returns the others to todo/done as they were.",
    request: z.object({
      id: z.number().int().positive(),
      status: flowStepStatus,
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.flowSteps)
        .where(eq(schema.flowSteps.id, args.id));
      const step = rows[0];
      if (!step) throw new Error("Step not found.");
      const statements: BatchItem<"sqlite">[] = [];
      if (args.status === "doing") {
        const siblings = await loadFlowSteps(db, step.flowId);
        for (const s of siblings) {
          if (s.id !== args.id && s.status === "doing") {
            statements.push(
              db
                .update(schema.flowSteps)
                .set({ status: "todo" })
                .where(eq(schema.flowSteps.id, s.id)),
            );
          }
        }
      }
      statements.push(
        db
          .update(schema.flowSteps)
          .set({ status: args.status })
          .where(eq(schema.flowSteps.id, args.id)),
      );
      const [first, ...rest] = statements;
      if (first) await db.batch([first, ...rest]);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  advanceFlow: defineAction({
    description:
      "Marks the flow's current step done and moves on to the next one. If the current step is the loop-back step, the whole flow restarts instead and the flow's completed-loop count goes up by one.",
    request: z.object({ flowId: z.number().int().positive() }),
    response: advanceResponse,
    async handler(ctx, args): Promise<z.infer<typeof advanceResponse>> {
      const db = ctx.db<typeof schema>();
      const flowRows = await db
        .select()
        .from(schema.flows)
        .where(eq(schema.flows.id, args.flowId));
      const flow = flowRows[0];
      if (!flow) throw new Error("Flow not found.");
      const steps = await loadFlowSteps(db, args.flowId);
      const current =
        steps.find((s) => s.status === "doing") ??
        steps.find((s) => s.status !== "done");
      if (!current) return { ok: true, looped: false, loops: flow.loops };

      if (current.loopBack === 1) {
        const statements: BatchItem<"sqlite">[] = steps.map((s, i) =>
          db
            .update(schema.flowSteps)
            .set({ status: i === 0 ? ("doing" as const) : ("todo" as const) })
            .where(eq(schema.flowSteps.id, s.id)),
        );
        statements.push(
          db
            .update(schema.flows)
            .set({ loops: flow.loops + 1, updatedAt: new Date() })
            .where(eq(schema.flows.id, flow.id)),
        );
        const [first, ...rest] = statements;
        if (first) await db.batch([first, ...rest]);
        ctx.invalidateQueries();
        return { ok: true, looped: true, loops: flow.loops + 1 };
      }

      const idx = steps.findIndex((s) => s.id === current.id);
      const next = steps[idx + 1];
      const statements: BatchItem<"sqlite">[] = [
        db
          .update(schema.flowSteps)
          .set({ status: "done" })
          .where(eq(schema.flowSteps.id, current.id)),
      ];
      if (next && next.status !== "done") {
        statements.push(
          db
            .update(schema.flowSteps)
            .set({ status: "doing" })
            .where(eq(schema.flowSteps.id, next.id)),
        );
      }
      statements.push(
        db
          .update(schema.flows)
          .set({ updatedAt: new Date() })
          .where(eq(schema.flows.id, flow.id)),
      );
      const [firstStmt, ...restStmts] = statements;
      if (firstStmt) await db.batch([firstStmt, ...restStmts]);
      ctx.invalidateQueries();
      return { ok: true, looped: false, loops: flow.loops };
    },
  }),

  resetFlow: defineAction({
    description:
      "Restarts a process flow: every step back to todo except the first, which becomes the current step. The completed-loop count is kept.",
    request: z.object({ flowId: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const steps = await loadFlowSteps(db, args.flowId);
      if (steps.length) {
        const statements = steps.map((s, i) =>
          db
            .update(schema.flowSteps)
            .set({ status: i === 0 ? ("doing" as const) : ("todo" as const) })
            .where(eq(schema.flowSteps.id, s.id)),
        );
        const [first, ...rest] = statements;
        if (first) await db.batch([first, ...rest]);
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  moveFlowStep: defineAction({
    description: "Moves a flow step one place earlier or later in its flow.",
    request: z.object({
      id: z.number().int().positive(),
      direction: z.enum(["up", "down"]),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.flowSteps)
        .where(eq(schema.flowSteps.id, args.id));
      const step = rows[0];
      if (!step) throw new Error("Step not found.");
      const siblings = await loadFlowSteps(db, step.flowId);
      const index = siblings.findIndex((s) => s.id === args.id);
      const swapIndex = args.direction === "up" ? index - 1 : index + 1;
      const other = siblings[swapIndex];
      if (index < 0 || !other) return { ok: true };
      const [moved] = siblings.splice(index, 1);
      if (!moved) return { ok: true };
      siblings.splice(swapIndex, 0, moved);
      const updates = siblings
        .map((s, i) => ({ s, i }))
        .filter(({ s, i }) => s.position !== i)
        .map(({ s, i }) =>
          db
            .update(schema.flowSteps)
            .set({ position: i })
            .where(eq(schema.flowSteps.id, s.id)),
        );
      const [first, ...rest] = updates;
      if (first) await db.batch([first, ...rest]);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteFlowStep: defineAction({
    description: "Deletes one step from a process flow.",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.flowSteps).where(eq(schema.flowSteps.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),


  seedDummyData: defineAction({
    description:
      "Files PlanVault's neutral sample content - four example projects with stages, checklists, equipment, decisions, knowledge entries and one workflow - so a fresh install shows how everything fits together. Only runs while the projects table is empty; on a database that already has projects it changes nothing.",
    request: z.object({}),
    response: z.object({ seeded: z.boolean(), projects: z.number() }),
    async handler(ctx): Promise<{ seeded: boolean; projects: number }> {
      const db = ctx.db<typeof schema>();
      const existing = await db
        .select({ id: schema.projects.id })
        .from(schema.projects)
        .limit(1);
      if (existing.length > 0) return { seeded: false, projects: 0 };

      type SeedStage = {
        title: string;
        whatToDo?: string;
        how?: string;
        whatNotToDo?: string;
        outcome?: string;
        durationLabel?: string;
        status: "not_started" | "current" | "done";
        checklist: { text: string; done: boolean }[];
        equipment: {
          name: string;
          bucket: "buy_now" | "buy_later" | "dont_buy_yet";
          cost: number | null;
          actualCost?: number | null;
          bought?: boolean;
          note?: string;
          quantity?: number;
        }[];
        kbTitles?: string[];
      };
      type SeedProject = {
        name: string;
        idea: string;
        category: string;
        audience: string;
        status: "idea" | "planning" | "building" | "operational";
        operationalStatus: "active" | "on_hold";
        priority: "low" | "medium" | "high";
        complexity: string;
        difficulty: string;
        mvpTime: string;
        budget: number;
        why: string;
        successCriteria: string;
        nextAction: string;
        risks: string;
        lockedDecisions?: string;
        quirks?: string;
        notes: string;
        sourceChatCount: number | null;
        chatStoredLocally: boolean | null;
        decisions: string[];
        kbTitles: string[];
        stages: SeedStage[];
        flow?: {
          stageIndex: number;
          title: string;
          note: string;
          steps: { title: string; detail: string; status: "todo" | "doing" | "done"; loopBack?: boolean }[];
        };
      };

      const kbBodies: Record<string, string> = {
        "How to brief a designer so you get what you asked for": [
          "KEY POINTS",
          "• Write the brief in plain words: what the thing is, who it is for, and what it must do",
          "• Show two or three examples you like and say exactly what you like about each one",
          "• Agree the number of revision rounds before work starts, not after",
          "• One person gives feedback - comments from five people cancel each other out",
          "",
          "WHAT A GOOD BRIEF CONTAINS",
          "Start with the job the design has to do. A homepage has to make a visitor trust the shop and find the opening hours in ten seconds - that one sentence settles most layout arguments before they start.",
          "Then list the fixed facts the designer must not guess: the exact name, the address, the prices, the words that must appear. Anything not on the list is the designer's choice, and that is fine - say so.",
          "",
          "HOW FEEDBACK ROUNDS WORK",
          "Round one is about structure: are the right things on the page, in the right order. Round two is about wording and pictures. Round three is polish: spacing, colours, small fixes. Do not ask for polish in round one - the page will move anyway.",
          "",
          "WHAT IT USUALLY COSTS",
          "One-page site design - $150-400; Small shop site (4-6 pages) - $400-900; Logo touch-up - $50-150",
          "These are sample figures for planning, not quotes. Always agree a fixed price for a fixed list of pages before anyone starts.",
        ].join("\n"),
        "Domain names and hosting, in plain words": [
          "KEY POINTS",
          "• The domain name is the address people type - you rent it per year, you never own it outright",
          "• Hosting is the rented space where the website files live - a separate bill from the domain",
          "• Buy both in your own name and your own account, never in the designer's",
          "• Turn on auto-renew, and keep the login details somewhere safe",
          "",
          "THE TWO BILLS, SEPARATED",
          "Domain name - about $12-18 per year; Website hosting - about $60-120 per year; Business email add-on - about $6 per month",
          "If a quote bundles everything into one yearly figure, ask for the split. You need to know which part stops working if a payment is missed.",
          "",
          "HOW TO CHOOSE THE NAME",
          "Short beats clever. If a customer has to ask how to spell it, it is the wrong name. Check the exact name is free, then also check the same name on the social platforms you plan to use, so everything matches.",
          "",
          "BEFORE YOU PAY",
          "• The account is registered with your email address, not the designer's",
          "• Auto-renew is on, with a payment card that will not expire this year",
          "• You have the login saved in your own password manager",
          "• You know the renewal month, and it is in your calendar",
        ].join("\n"),
        "Raised beds: soil, spacing and watering basics": [
          "KEY POINTS",
          "• Fill beds with roughly 60% topsoil, 30% compost and 10% coarse material for drainage",
          "• Most vegetables want a hand-span of space around each plant - crowding is the top beginner mistake",
          "• Water deeply two or three times a week instead of a little every day",
          "• Mulch after planting - it halves the watering and most of the weeding",
          "",
          "BUILDING THE BED",
          "A bed you can reach across is a bed you will actually weed. Keep beds about 1.2 metres wide so the middle is reachable from both sides without stepping on the soil. Stepping on the bed compacts it, and compacted soil is the quiet cause of most poor harvests.",
          "",
          "WHAT GOES IN, IN ORDER",
          "First a layer of coarse material (small branches or gravel) if the ground drains badly. Then the soil mix. Then water the whole bed once, deeply, before any seeds go in - dry compost repels water for days if you skip this.",
          "",
          "A SIMPLE WATERING RHYTHM",
          "Morning is best: leaves dry during the day, and less water is lost to heat. Push a finger 5 cm into the soil - if it is dry at that depth, water; if it is damp, wait. The plants will tell you the schedule if you check the soil instead of the calendar.",
        ].join("\n"),
        "Pricing a small product: costs, margin and the first price test": [
          "KEY POINTS",
          "• Add up every cost per unit first - materials, packaging, fees and your delivery time",
          "• A price that does not cover costs plus a margin is a hobby, not a product",
          "• Test one price for two weeks before changing it - one change at a time",
          "• The first price is a draft, not a promise - early buyers know prices settle",
          "",
          "WORK OUT THE TRUE COST PER UNIT",
          "Write down everything one unit consumes. Example for a simple packaged product: Materials - $2.10; Packaging - $0.60; Selling fees - $0.45; Delivery and returns allowance - $0.85",
          "The total here is $4.00. If any line is a guess, mark it as a guess and revisit it after the first ten sales, when you have real numbers.",
          "",
          "SET THE FIRST PRICE",
          "A common starting rule for a small product is cost times two, then rounded to a clean number - $4.00 of cost becomes an $8 or $9 price. That margin is what pays for your time, your mistakes and the slow weeks. If the market clearly charges more for the same thing, start closer to the market.",
          "",
          "RUN THE FIRST PRICE TEST",
          "Sell at the first price for two full weeks without touching it. Note three numbers: how many people looked, how many bought, and what buyers said about the price. Change only the price afterwards, by about 10%, and compare the same three numbers. Small steps, one at a time, tell you the truth.",
        ].join("\n"),
      };

      const seedProjects: SeedProject[] = [
        {
          name: "Bakery Website Redesign",
          idea: "A fresh one-page website for a small bakery, with the menu, opening hours and a map.",
          category: "Websites",
          audience: "Local shops",
          status: "planning",
          operationalStatus: "active",
          priority: "high",
          complexity: "Medium",
          difficulty: "Medium",
          mvpTime: "3-4 weeks",
          budget: 1200,
          why: "The current site is five years old, does not work well on phones, and the menu on it is out of date. Most customers find the bakery on their phones, so the site has to work there first.",
          successCriteria: "The new site is live, the menu and opening hours are correct, and the owner can update the menu without asking for help.",
          nextAction: "Approve the homepage layout draft, then book the photo session.",
          risks: "[HIGH] The photo session slips past the launch date - book it this week, before the design is final\n[MED] Menu prices change often, so the site needs an easy way to update them\n[LOW] The old domain login details are in a former employee's email account",
          notes: "Sample project. The bakery, the people and every figure here are invented examples.",
          sourceChatCount: 2,
          chatStoredLocally: true,
          decisions: [
            "You decided: keep the existing logo and colours - this is a refresh, not a rebrand",
            "You decided: one page per product group, and no online ordering in version one",
            "You decided: launch on a weekday morning, so any fix can happen the same day",
          ],
          kbTitles: [
            "How to brief a designer so you get what you asked for",
            "Domain names and hosting, in plain words",
          ],
          stages: [
            {
              title: "Plan the pages",
              whatToDo: "List every page the site needs and what each page must do. Keep the list short: home, menu, about, visit us.",
              how: "Write the list on one page, in order of what a first-time visitor looks for. Anything that serves nobody gets cut now, not later.",
              outcome: "A one-page list of pages and the job each one does.",
              durationLabel: "1 week",
              status: "done",
              checklist: [
                { text: "Write the page list with the job of each page", done: true },
                { text: "Collect the current menu, prices and opening hours", done: true },
                { text: "Pick three example sites and note what works on each", done: true },
              ],
              equipment: [
                { name: "Domain name renewal (1 year)", bucket: "buy_now", cost: 14, actualCost: 14, bought: true, note: "Renewed early so it cannot lapse during the redesign" },
              ],
              kbTitles: ["Domain names and hosting, in plain words"],
            },
            {
              title: "Design and build",
              whatToDo: "Turn the page plan into a working site: layout first, then wording and photos, then polish.",
              how: "Review in rounds - structure first, wording and pictures second, polish last. Check every round on a phone, not just on a desktop screen.",
              whatNotToDo: "Do not add pages mid-build. New ideas go on a list for version two.",
              outcome: "A complete site on a test address, ready to review.",
              durationLabel: "2 weeks",
              status: "current",
              checklist: [
                { text: "Approve the homepage layout draft", done: true },
                { text: "Write the final wording for every page", done: true },
                { text: "Book and hold the photo session", done: false },
                { text: "Review the whole site on a phone", done: false },
              ],
              equipment: [
                { name: "Website hosting (1 year)", bucket: "buy_now", cost: 96, note: "Buy once the layout is approved" },
                { name: "Stock photo pack", bucket: "buy_later", cost: 49, note: "Only if the photo session leaves gaps" },
                { name: "Premium theme licence", bucket: "dont_buy_yet", cost: 129, note: "Only if the free theme cannot do the job - check first" },
              ],
              kbTitles: ["How to brief a designer so you get what you asked for"],
            },
            {
              title: "Launch and hand over",
              whatToDo: "Point the domain at the new site, check every page once more, and hand the owner a one-page guide to updating the menu.",
              outcome: "The new site is live and the owner can update it alone.",
              durationLabel: "2-3 days",
              status: "not_started",
              checklist: [
                { text: "Move the site to the real domain", done: false },
                { text: "Write the one-page update guide for the owner", done: false },
              ],
              equipment: [],
            },
          ],
        },
        {
          name: "Community Garden",
          idea: "Twelve raised beds on a shared plot, run by neighbours, growing vegetables for the street.",
          category: "Community",
          audience: "Neighbours",
          status: "operational",
          operationalStatus: "active",
          priority: "medium",
          complexity: "Low",
          difficulty: "Low-medium",
          mvpTime: "One growing season",
          budget: 800,
          why: "The plot sat empty for two years. A shared garden gives the street fresh vegetables, a reason to meet, and a project children can join in with.",
          successCriteria: "All twelve beds are planted, a watering rota runs without reminders, and the first shared harvest happens by late summer.",
          nextAction: "Buy the spring seed packets and post the watering rota for next month.",
          risks: "[MED] Dry weeks in midsummer - the rota needs a named backup person\n[LOW] Seedlings eaten by birds in the first two weeks - net the young beds",
          lockedDecisions: "Beds are allocated by lottery each spring, never by seniority\nNo chemical sprays anywhere on the plot - agreed at the first meeting",
          quirks: "CRITICAL: The plot's water tap is shut off by the council every winter - drain the hose line before the first frost\nThe gate lock sticks in wet weather - lift the gate slightly while turning the key",
          notes: "Sample project. The garden, the people and every figure here are invented examples.",
          sourceChatCount: 1,
          chatStoredLocally: false,
          decisions: [
            "You decided: twelve beds of the same size, so nobody argues about plot sizes",
            "You decided: a shared tool shed, with tools signed out on a paper list",
            "You decided: surplus vegetables go to the community fridge on Fridays",
          ],
          kbTitles: ["Raised beds: soil, spacing and watering basics"],
          stages: [
            {
              title: "Prepare the beds",
              whatToDo: "Build the twelve raised beds, fill them with the soil mix, and water the beds once before any planting.",
              outcome: "Twelve filled beds, ready to plant.",
              durationLabel: "3 weekends",
              status: "done",
              checklist: [
                { text: "Mark out the bed positions and paths", done: true },
                { text: "Build and level the twelve bed frames", done: true },
                { text: "Fill the beds and water them deeply once", done: true },
              ],
              equipment: [
                { name: "Timber for raised beds", bucket: "buy_now", cost: 180, actualCost: 172, bought: true, note: "Came in slightly under the estimate" },
                { name: "Soil and compost delivery", bucket: "buy_now", cost: 140, actualCost: 140, bought: true },
              ],
            },
            {
              title: "Plant and grow",
              whatToDo: "Sow in the planned order, keep the watering rota running, and mulch each bed after planting.",
              how: "Follow the watering rhythm in the knowledge entry: check the soil with a finger before watering, and water in the morning.",
              outcome: "Every bed planted and growing, with a rota that runs itself.",
              durationLabel: "8-10 weeks",
              status: "current",
              checklist: [
                { text: "Sow the first six beds", done: true },
                { text: "Put up the watering rota in the shed", done: true },
                { text: "Mulch the planted beds", done: false },
                { text: "Net the young beds against birds", done: false },
              ],
              equipment: [
                { name: "Seed packets (spring mix)", bucket: "buy_now", cost: 36, note: "Enough for all twelve beds" },
                { name: "Watering cans", bucket: "buy_later", cost: 28, quantity: 2, note: "Two more, so two people can water at once" },
                { name: "Greenhouse kit", bucket: "dont_buy_yet", cost: 450, note: "Wait until one full season shows it is needed" },
              ],
              kbTitles: ["Raised beds: soil, spacing and watering basics"],
            },
            {
              title: "Harvest and share",
              whatToDo: "Pick vegetables as they ripen, weigh the harvest for the notice board, and take the surplus to the community fridge.",
              outcome: "A first shared harvest, and notes on what to plant next year.",
              durationLabel: "6 weeks",
              status: "not_started",
              checklist: [
                { text: "Set up the harvest weighing spot in the shed", done: false },
                { text: "Agree the Friday run to the community fridge", done: false },
              ],
              equipment: [],
            },
          ],
        },
        {
          name: "Mobile Fitness App",
          idea: "A simple workout app for beginners: short follow-along sessions, no equipment needed.",
          category: "Apps",
          audience: "Beginners",
          status: "building",
          operationalStatus: "active",
          priority: "high",
          complexity: "High",
          difficulty: "High",
          mvpTime: "4-6 months",
          budget: 5000,
          why: "Most fitness apps assume a gym and experience. Beginners quit in the first two weeks because the first session is already too hard. This app starts genuinely gently.",
          successCriteria: "Version one is in the app stores, ten test users finish a full week of sessions, and at least half of them are still active in week three.",
          nextAction: "Finish the workout player timer, then test it on the mid-range phone.",
          risks: "[HIGH] Scope creep - every new feature idea delays the launch; park ideas in a later list\n[MED] Video files make the app download too large - compress and stream instead\n[LOW] App store review can take a week - submit with time to spare",
          notes: "Sample project. The app, the people and every figure here are invented examples.",
          sourceChatCount: 3,
          chatStoredLocally: true,
          decisions: [
            "You decided: no accounts in version one - the app works the moment it opens",
            "You decided: sessions are 10, 20 or 30 minutes, nothing else",
            "You decided: launch on one platform first, the second follows a month later",
          ],
          kbTitles: [
            "How to brief a designer so you get what you asked for",
            "Pricing a small product: costs, margin and the first price test",
          ],
          stages: [
            {
              title: "Sketch the first screens",
              whatToDo: "Draw the five screens version one needs: home, session list, player, done screen, settings. Nothing else exists yet.",
              outcome: "Five screen sketches a tester can tap through.",
              durationLabel: "2 weeks",
              status: "done",
              checklist: [
                { text: "List the five screens and what each one does", done: true },
                { text: "Sketch each screen on paper", done: true },
                { text: "Have two beginners tap through the sketches", done: true },
              ],
              equipment: [],
              kbTitles: ["How to brief a designer so you get what you asked for"],
            },
            {
              title: "Build the workout player",
              whatToDo: "Build the player: video, timer, pause, and a done screen that records the session. This is the heart of the app - everything else supports it.",
              how: "Work in the weekly release loop on this stage: one feature a week, tested on a real phone before the next begins.",
              whatNotToDo: "Do not build accounts, friends or leaderboards yet - they are version two.",
              outcome: "A player that runs a full session without a crash.",
              durationLabel: "6-8 weeks",
              status: "current",
              checklist: [
                { text: "Video playback with pause and resume", done: true },
                { text: "Session timer with halfway cue", done: true },
                { text: "Done screen that saves the session", done: false },
                { text: "Test on the mid-range phone", done: false },
                { text: "Compress the session videos", done: false },
              ],
              equipment: [
                { name: "Developer account (yearly)", bucket: "buy_now", cost: 99, actualCost: 99, bought: true, note: "Needed before any store test build" },
                { name: "Test phone (mid-range)", bucket: "buy_now", cost: 249, note: "Most users will not have a flagship phone" },
                { name: "Icon set licence", bucket: "buy_later", cost: 59 },
                { name: "Motion-capture session", bucket: "dont_buy_yet", cost: 700, note: "Plain video is fine for version one" },
              ],
              kbTitles: ["Pricing a small product: costs, margin and the first price test"],
            },
            {
              title: "Test with ten users",
              whatToDo: "Give the app to ten beginners for two weeks. Watch the first session of each person without helping.",
              outcome: "A short list of the three things that confuse new users most.",
              durationLabel: "3 weeks",
              status: "not_started",
              checklist: [
                { text: "Recruit ten testers who are true beginners", done: false },
                { text: "Watch each tester's first session", done: false },
                { text: "Write up the top three confusions", done: false },
              ],
              equipment: [],
            },
            {
              title: "Launch version 1",
              whatToDo: "Fix the top confusions, write the store listing, and submit with a week to spare for review.",
              outcome: "The app is live in the store.",
              durationLabel: "2 weeks",
              status: "not_started",
              checklist: [
                { text: "Write the store listing and screenshots", done: false },
                { text: "Submit for store review", done: false },
              ],
              equipment: [],
            },
          ],
          flow: {
            stageIndex: 1,
            title: "Weekly release loop",
            note: "The loop this stage runs on: one small feature a week, always tested on a real phone before the next one starts.",
            steps: [
              { title: "Pick the week's one feature", detail: "Choose a single feature from the list. If it cannot be finished in a week, split it and take the first half.", status: "done" },
              { title: "Build it", detail: "Build only that feature. New ideas that appear mid-week go on the list, not into the build.", status: "done" },
              { title: "Test on a real phone", detail: "Install the build on the mid-range test phone and run a full session, start to finish.", status: "doing" },
              { title: "Fix what broke", detail: "Fix anything that crashed, froze or confused. Cosmetic wishes go back on the list.", status: "todo" },
              { title: "Ship the update", detail: "Send the new build to the tester group and note what changed in one sentence.", status: "todo" },
              { title: "Start again with the next feature", detail: "The loop restarts: pick the next single feature from the list.", status: "todo", loopBack: true },
            ],
          },
        },
        {
          name: "Neighbourhood Coffee Cart",
          idea: "A small coffee cart at the station entrance, serving commuters on weekday mornings.",
          category: "Small business",
          audience: "Commuters",
          status: "idea",
          operationalStatus: "on_hold",
          priority: "low",
          complexity: "Medium-high",
          difficulty: "Medium",
          mvpTime: "2-3 months",
          budget: 3500,
          why: "The station has no coffee within a five-minute walk, and the morning crowd is large. A cart is a cheap way to test the idea before anyone signs a lease.",
          successCriteria: "The cart trades for one full month and covers its daily costs by the second week.",
          nextAction: "Ask the council which permit a station-entrance pitch needs.",
          risks: "[HIGH] The pitch may not be permitted at all - check before spending anything on equipment\n[MED] Winter mornings cut the crowd - the trial month should not be in winter",
          notes: "Sample project, currently on hold while the permit question is answered. The cart, the people and every figure here are invented examples.",
          sourceChatCount: null,
          chatStoredLocally: null,
          decisions: [
            "You decided: a cart, not a shop - test the idea before any lease",
            "You decided: mornings only, weekdays only, at least for the trial",
          ],
          kbTitles: ["Pricing a small product: costs, margin and the first price test"],
          stages: [
            {
              title: "Check permits and pitch spots",
              whatToDo: "Find out what permits a coffee cart needs, which pitches near the station are allowed, and what each pitch costs per month.",
              whatNotToDo: "Do not buy any equipment in this stage - nothing is permitted yet.",
              outcome: "A yes or no on the pitch, with the permit costs written down.",
              durationLabel: "3-4 weeks",
              status: "current",
              checklist: [
                { text: "Ask the council about the station pitch permit", done: true },
                { text: "List two backup pitches and their monthly cost", done: false },
                { text: "Get the food-handling certificate requirements", done: false },
              ],
              equipment: [
                { name: "Permit application fee", bucket: "buy_now", cost: 75, note: "Only once the pitch is confirmed as allowed" },
                { name: "Second-hand cart", bucket: "buy_later", cost: 900, note: "Plenty available - no rush until permits are clear" },
                { name: "Espresso machine (new)", bucket: "dont_buy_yet", cost: 1400, note: "Start with a serviced second-hand machine instead" },
              ],
              kbTitles: ["Pricing a small product: costs, margin and the first price test"],
            },
            {
              title: "Fit out the cart",
              whatToDo: "Buy the serviced second-hand machine, fit the cart, and practise the full morning routine at home.",
              outcome: "A working cart and a routine that takes under 30 minutes to set up.",
              durationLabel: "3 weeks",
              status: "not_started",
              checklist: [
                { text: "Buy and service the espresso machine", done: false },
                { text: "Practise the setup routine three times", done: false },
              ],
              equipment: [],
            },
            {
              title: "Open for a trial month",
              whatToDo: "Trade every weekday morning for one month. Write down sales and costs every day, without exception.",
              outcome: "A month of real numbers that decide whether the cart continues.",
              durationLabel: "1 month",
              status: "not_started",
              checklist: [
                { text: "Print the daily sales and costs sheet", done: false },
                { text: "Review the numbers after week two", done: false },
              ],
              equipment: [],
            },
          ],
        },
      ];

      // Knowledge entries first, so projects can link to them.
      const kbIdByTitle = new Map<string, number>();
      for (const [title, body] of Object.entries(kbBodies)) {
        const rows = await db
          .insert(schema.kbEntries)
          .values({ title, body })
          .returning({ id: schema.kbEntries.id });
        const row = rows[0];
        if (row) kbIdByTitle.set(title, row.id);
      }

      // Dropdown options for the sample categories and audiences.
      const optionRows: { kind: "category" | "audience"; value: string }[] = [];
      for (const p of seedProjects) {
        optionRows.push({ kind: "category", value: p.category });
        optionRows.push({ kind: "audience", value: p.audience });
      }
      const seenOptions = new Set<string>();
      for (const o of optionRows) {
        const key = `${o.kind}:${o.value}`;
        if (seenOptions.has(key)) continue;
        seenOptions.add(key);
        await db.insert(schema.fieldOptions).values(o);
      }

      let projectCount = 0;
      for (const p of seedProjects) {
        const projectRows = await db
          .insert(schema.projects)
          .values({
            name: p.name,
            idea: p.idea,
            category: p.category,
            audience: p.audience,
            status: p.status,
            operationalStatus: p.operationalStatus,
            priority: p.priority,
            complexity: p.complexity,
            difficulty: p.difficulty,
            mvpTime: p.mvpTime,
            budget: p.budget,
            why: p.why,
            successCriteria: p.successCriteria,
            nextAction: p.nextAction,
            risks: p.risks,
            lockedDecisions: p.lockedDecisions ?? "",
            quirks: p.quirks ?? "",
            notes: p.notes,
            sourceChatCount: p.sourceChatCount,
            chatStoredLocally:
              p.chatStoredLocally == null ? null : p.chatStoredLocally ? 1 : 0,
          })
          .returning({ id: schema.projects.id });
        const project = projectRows[0];
        if (!project) continue;
        projectCount += 1;

        let currentStageId: number | null = null;
        const stageIdByIndex = new Map<number, number>();
        for (let i = 0; i < p.stages.length; i++) {
          const s = p.stages[i];
          if (!s) continue;
          const stageRows = await db
            .insert(schema.stages)
            .values({
              projectId: project.id,
              position: i,
              title: s.title,
              whatToDo: s.whatToDo ?? "",
              how: s.how ?? "",
              whatNotToDo: s.whatNotToDo ?? "",
              outcome: s.outcome ?? "",
              durationLabel: s.durationLabel ?? "",
              status: s.status,
            })
            .returning({ id: schema.stages.id });
          const stage = stageRows[0];
          if (!stage) continue;
          stageIdByIndex.set(i, stage.id);
          if (s.status === "current" && currentStageId === null) {
            currentStageId = stage.id;
          }
          const statements: BatchItem<"sqlite">[] = [];
          s.checklist.forEach((item, position) => {
            statements.push(
              db.insert(schema.checklistItems).values({
                stageId: stage.id,
                text: item.text,
                done: item.done ? 1 : 0,
                position,
              }),
            );
          });
          for (const e of s.equipment) {
            statements.push(
              db.insert(schema.equipment).values({
                stageId: stage.id,
                name: e.name,
                bucket: e.bucket,
                cost: e.cost,
                actualCost: e.actualCost ?? null,
                bought: e.bought ? 1 : 0,
                note: e.note ?? "",
                quantity: e.quantity ?? 1,
              }),
            );
          }
          for (const title of s.kbTitles ?? []) {
            const kbId = kbIdByTitle.get(title);
            if (kbId != null) {
              statements.push(
                db.insert(schema.kbStageLinks).values({ kbId, stageId: stage.id }),
              );
            }
          }
          const [first, ...rest] = statements;
          if (first) await db.batch([first, ...rest]);
        }
        if (currentStageId !== null) {
          await db
            .update(schema.projects)
            .set({ currentStageId })
            .where(eq(schema.projects.id, project.id));
        }

        const tail: BatchItem<"sqlite">[] = [];
        for (const text of p.decisions) {
          tail.push(
            db.insert(schema.decisions).values({ projectId: project.id, text }),
          );
        }
        for (const title of p.kbTitles) {
          const kbId = kbIdByTitle.get(title);
          if (kbId != null) {
            tail.push(
              db
                .insert(schema.kbProjectLinks)
                .values({ kbId, projectId: project.id }),
            );
          }
        }
        const [firstTail, ...restTail] = tail;
        if (firstTail) await db.batch([firstTail, ...restTail]);

        if (p.flow) {
          const flowStageId = stageIdByIndex.get(p.flow.stageIndex);
          const flowRows = await db
            .insert(schema.flows)
            .values({
              projectId: project.id,
              stageId: flowStageId ?? null,
              title: p.flow.title,
              note: p.flow.note,
            })
            .returning({ id: schema.flows.id });
          const flow = flowRows[0];
          if (flow && p.flow.steps.length) {
            const stepStatements = p.flow.steps.map((step, i) =>
              db.insert(schema.flowSteps).values({
                flowId: flow.id,
                position: i,
                title: step.title,
                detail: step.detail,
                status: step.status,
                loopBack: step.loopBack ? 1 : 0,
              }),
            );
            const [firstStep, ...restSteps] = stepStatements;
            if (firstStep) await db.batch([firstStep, ...restSteps]);
          }
        }
      }

      ctx.invalidateQueries();
      return { seeded: true, projects: projectCount };
    },
  }),
} satisfies ActionsModule;
