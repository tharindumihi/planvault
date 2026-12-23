import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Table } from "@heroui/react";
import { ArrowDown, ArrowUp, Ban, BookOpen, Bot, Check, ChevronDown, ChevronRight, CircleCheck, ClipboardCheck, Clock, Copy, ExternalLink, FileText, FileWarning, Folder, GitBranch, Info, Link2, Lock, ListOrdered, Pause, Pencil, Plus, Tag, Target, TriangleAlert, Users, Wrench } from "lucide-react";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import { EquipmentForm, KbForm, ProjectForm, StageForm } from "./forms";
import { ProjectFlows, StageFlows } from "./FlowView";
import { KbDetailBody } from "./KbView";
import { FilePathInput, ProjectResourcesTab, ResourcePreviewDialog } from "./ProjectResourcesTab";
import {
BUCKET_META,
ConfirmDelete,
ConfirmDeleteIcon,
FormError,
KeyPointsPanel,
LevelBadge,
OpStatusStamp,
PriorityBadge,
ProgressBar,
SectionTitle,
Sheet,
SortHeaderLabel,
StatusStamp,
StructuredText,
applySort,
compactIconBtn,
extractKeyPoints,
formatDateLabel,
formatDateTimeLabel,
ghostBtn,
inputCls,
labelCls,
isClosedProject,
isOverdue,
money,
primaryBtn,
safeExternalUrl,
smallGhostBtn,
stripKeyPointsSection,
type TableSort,
} from "./ui";

const FIELDS = actionFields<typeof Actions>();

type Detail = ApiResponse<typeof api, "getProject">;
type Stage = Detail["stages"][number];
type Equipment = Stage["equipment"][number];
type KbEntryFull = ApiResponse<typeof api, "listKb">["entries"][number];

export type DetailTab = "overview" | "stages" | "features" | "flows" | "knowledge" | "calls" | "resources";
const DETAIL_TAB_KEYS: DetailTab[] = ["overview", "stages", "features", "flows", "knowledge", "calls", "resources"];

/** First plain prose line of a KB body - the gist shown on a collapsed
 *  entry card in the Knowledge tab when the entry has no KEY POINTS. */
function kbPreview(body: string): string {
  for (const raw of body.split("\n")) {
    const line = raw.trim().replace(/^[•\-–]\s+/, "");
    if (!line) continue;
    if (
      line.length <= 70 &&
      /[A-Z]/.test(line) &&
      !/[a-z]/.test(line.replace(/Rs\.?/g, "")) &&
      !/[.!?]$/.test(line)
    ) {
      continue; // a section heading, not prose
    }
    return line;
  }
  return "";
}

const BUCKETS: { key: Equipment["bucket"] }[] = [
  { key: "buy_now" },
  { key: "buy_later" },
  { key: "dont_buy_yet" },
];

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : "Something went wrong. Try again.";
}

const STATUS_LABEL: Record<Detail["project"]["status"], string> = {
  idea: "Idea",
  research: "Research",
  planning: "Planning",
  building: "Building",
  prototype: "Prototype",
  operational: "Operational",
  expansion: "Expansion",
};

const OP_STATUS_LABEL: Record<Detail["project"]["operationalStatus"], string> = {
  active: "Active",
  on_hold: "On Hold",
  dormant: "Dormant",
  rejected: "Rejected",
  archived: "Archived",
};

const STAGE_STATUS_LABEL: Record<Stage["status"], string> = {
  not_started: "Not started",
  current: "Current stage",
  done: "Done",
};

type WorkflowStep = { checklistId?: number; title: string; description: string; text: string };
type ProjectWorkflow = {
  title: string;
  summary: string;
  steps: WorkflowStep[];
  rules: string[];
  guardrails: string[];
};

function cleanWorkflowText(text: string): string {
  return text
    .replace(/^#{1,6}\s*/, "")
    .replace(/\*\*|__|\x60/g, "")
    .replace(/^\s*(?:[-*+•]\s+|\d+[.)]\s+)/, "")
    .trim();
}

function isWorkflowHeading(text: string): boolean {
  const clean = cleanWorkflowText(text);
  return /^(?:what to do|how|what not to do|(?:the )?six steps|how it runs(?:\s*[—:-].*)?|rules of engagement)$/i.test(clean);
}

function guidanceListItems(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^(?:[•*+-]\s+|\d+[.)]\s+)/.test(line))
    .map(cleanWorkflowText)
    .filter((line) => line && !isWorkflowHeading(line));
}

function guidanceCards(text: string): string[] {
  const listed = guidanceListItems(text);
  if (listed.length > 0) return listed;
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !isWorkflowHeading(line))
    .flatMap((line) =>
      line.replace(/([.!?])\s+(?=[A-Z0-9])/g, "$1\u0000")
        .split("\u0000")
        .map(cleanWorkflowText)
        .filter(Boolean),
    );
}

function workflowStepFromText(text: string): WorkflowStep {
  const clean = cleanWorkflowText(text);
  const splitAt = clean.search(/\s(?:[-–—]|:)\s/);
  if (splitAt > 1 && splitAt <= 58) {
    const title = clean.slice(0, splitAt).trim();
    return {
      title,
      description: clean.slice(splitAt).replace(/^\s*(?:[-–—]|:)\s*/, "").trim(),
      text: clean,
    };
  }
  return { title: "", description: clean, text: clean };
}

function checklistForWorkflowStep(
  step: WorkflowStep,
  checklist: Stage["checklist"],
) {
  return step.checklistId === undefined
    ? []
    : checklist.filter((item) => item.id === step.checklistId);
}

function parseProjectWorkflow(stage: Stage): ProjectWorkflow {
  const lines = stage.whatToDo.split(/\r?\n/).map((line) => line.trim());
  const firstListIndex = lines.findIndex((line) =>
    /^(?:[•*+-]\s+|\d+[.)]\s+)/.test(line),
  );
  const introLines = lines
    .slice(0, firstListIndex < 0 ? lines.length : firstListIndex)
    .filter((line) => line && !isWorkflowHeading(line))
    .map(cleanWorkflowText);
  const intro = introLines.join(" ").trim();
  const lead = introLines[0] ?? "";
  const separator = lead.search(/\s(?:[-–—]|:)\s/);
  const hasTitleAndSummary = separator > 1 && separator <= 72;
  const title = hasTitleAndSummary ? lead.slice(0, separator).trim() : stage.title;
  const summary = hasTitleAndSummary
    ? [lead.slice(separator).replace(/^\s*(?:[-–—]|:)\s*/, "").trim(), ...introLines.slice(1)].filter(Boolean).join(" ")
    : intro;
  const listedSteps = guidanceListItems(stage.whatToDo).map(workflowStepFromText);
  let steps = stage.checklist.length > 0
    ? stage.checklist.map((item) => ({
        ...workflowStepFromText(item.text),
        checklistId: item.id,
      }))
    : listedSteps.length > 1
      ? listedSteps
      : [];
  if (steps.length === 0 && listedSteps.length > 0) steps = listedSteps;
  if (steps.length === 0 && (stage.whatToDo.trim() || stage.outcome.trim())) {
    steps = [workflowStepFromText(stage.whatToDo.trim() || stage.outcome.trim())];
  }
  return {
    title,
    summary,
    steps,
    rules: guidanceCards(stage.how),
    guardrails: guidanceCards(stage.whatNotToDo),
  };
}

function workflowStepIcon(text: string) {
  if (/\b(git|repository|repo|branch|commit)\b/i.test(text)) return GitBranch;
  if (/\b(folder|directory|docs|document|file|page)\b/i.test(text)) return Folder;
  if (/\b(agent|ai|automate|automation)\b/i.test(text)) return Bot;
  if (/\b(review|approve|verify|test|check)\b/i.test(text)) return ClipboardCheck;
  if (/\b(security|secure|protect|lock|permission)\b/i.test(text)) return Lock;
  return ListOrdered;
}

function workflowRuleTitle(text: string, index: number): string {
  const clean = cleanWorkflowText(text);
  const lead = clean.split(/[:.!?;—]/, 1)[0]?.trim() ?? "";
  const words = lead.split(/\s+/).filter(Boolean);
  return (words.slice(0, 5).join(" ") || "Rule " + (index + 1)).replace(/[,.]$/, "");
}

function workflowRuleExcerpt(text: string): string {
  const words = cleanWorkflowText(text).split(/\s+/).filter(Boolean);
  return words.length > 14 ? words.slice(0, 14).join(" ") + "…" : words.join(" ");
}

const WORKFLOW_CODE_TOKEN = /(\x60[^\x60]+\x60|\b[\w.-]+\.(?:md|txt|json|ya?ml|toml|ts|tsx|js|jsx|css|html|sql|env)\b|\b(?:[\w.-]+\/){1,3}[\w.-]*\/?|\bgit\s+(?:diff|commit|status|add|push|pull|log)\b)/gi;
const WORKFLOW_CODE_TOKEN_CHECK = new RegExp(WORKFLOW_CODE_TOKEN.source, "i");

function InlineWorkflowText({ text, active = false }: { text: string; active?: boolean }) {
  return (
    <>
      {text.split(WORKFLOW_CODE_TOKEN).map((part, index) =>
        WORKFLOW_CODE_TOKEN_CHECK.test(part) ? (
          <code
            key={`${part}-${index}`}
            className={`rounded border px-1 py-0.5 font-mono text-[0.88em] ${
              active
                ? "border-[#0D1117]/20 bg-[#0D1117]/10 text-[#0D1117]"
                : "border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
            }`}
          >
            {part}
          </code>
        ) : (
          part
        ),
      )}
    </>
  );
}

function ProjectWorkflowDashboard({
  guide,
  stageId,
  stageDone,
  checklist,
  pending,
  deletingPending,
  onToggleWorkflowStep,
  onAddWorkflowStep,
  onUpdateWorkflowStep,
  onDeleteWorkflowStep,
  onEditStage,
  linkedKb,
  onOpenKb,
  onSetStepKb,
}: {
  guide: ProjectWorkflow;
  stageId: number;
  stageDone: boolean;
  checklist: Stage["checklist"];
  pending: boolean;
  deletingPending: boolean;
  linkedKb: { id: number; title: string }[];
  onOpenKb: (kbId: number) => void;
  onSetStepKb: (args: { itemId: number; kbIds: number[] }) => Promise<boolean>;
  onToggleWorkflowStep: (args: { stageId: number; text: string; ids: number[]; done: boolean }) => Promise<boolean>;
  onAddWorkflowStep: (args: { text: string; insertAt?: number }) => Promise<boolean>;
  onUpdateWorkflowStep: (args: { id: number; text: string; moveTo?: number }) => Promise<boolean>;
  onDeleteWorkflowStep: (id: number) => Promise<boolean>;
  onEditStage?: () => void;
}) {
  const steps = guide.steps.map((step) => {
    const items = checklistForWorkflowStep(step, checklist);
    return {
      ...step,
      items,
      done: items.length > 0 ? items.every((item) => item.done) : stageDone && checklist.length === 0,
    };
  });
  const [addStepOpen, setAddStepOpen] = useState(false);
  const [kbPickerItem, setKbPickerItem] = useState<Stage["checklist"][number] | null>(null);
  const [kbPickerSelected, setKbPickerSelected] = useState<number[]>([]);
  const [editingStepId, setEditingStepId] = useState<number | null>(null);
  const editButtonRefs = useRef(new Map<number, HTMLButtonElement>());
  const restoreEditFocusRef = useRef<number | null>(null);
  const topNoticeText =
    guide.guardrails[0] || guide.summary || "Use the steps below to complete this stage.";
  const topNoticeIsConstraint = guide.guardrails.length > 0;
  const editingStep = (() => {
    if (editingStepId === null) return null;
    const index = steps.findIndex((step) => step.checklistId === editingStepId);
    if (index < 0) return null;
    const step = steps[index];
    if (!step) return null;
    return { id: editingStepId, index, title: step.title, description: step.description };
  })();
  const closeStepEdit = () => {
    restoreEditFocusRef.current = editingStepId;
    setEditingStepId(null);
  };
  const firstIncomplete = steps.findIndex((step) => !step.done);
  const [activeIndex, setActiveIndex] = useState(() =>
    firstIncomplete >= 0 ? firstIncomplete : Math.max(steps.length - 1, 0),
  );
  const currentActiveIndex = Math.min(activeIndex, Math.max(steps.length - 1, 0));
  const completedCount = steps.filter((step) => step.done).length;

  useEffect(() => {
    if (editingStepId !== null || restoreEditFocusRef.current === null) return;
    editButtonRefs.current.get(restoreEditFocusRef.current)?.focus();
    restoreEditFocusRef.current = null;
  }, [editingStepId]);


  const toggleStep = async (stepIndex: number) => {
    const step = steps[stepIndex];
    if (!step || pending || (step.done && step.items.length === 0)) return;
    const succeeded = await onToggleWorkflowStep({
      stageId,
      text: step.text,
      ids: step.items.map((item) => item.id),
      done: !step.done,
    });
    if (!succeeded || step.done || currentActiveIndex !== stepIndex) return;
    const nextIndex = steps.findIndex((candidate, index) => index !== stepIndex && !candidate.done);
    setActiveIndex(nextIndex >= 0 ? nextIndex : stepIndex);
  };

  return (
    <section
      className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-[var(--text)] sm:p-5"
    >
      <header>
        <div className="flex items-center justify-between gap-3">
          <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--dim)]">
            What to do
          </p>
          {onEditStage && (
            <button type="button" className={smallGhostBtn} onClick={onEditStage}>
              Edit stage
            </button>
          )}
        </div>
        <h3 className="mt-1 font-display text-lg font-bold leading-snug tracking-tight text-[var(--text)]">
          {guide.title}
        </h3>
        <div
          className={`mt-4 flex items-start gap-3 rounded-lg border px-3.5 py-3 text-sm leading-relaxed text-[var(--dim)] ${
            topNoticeIsConstraint
              ? "border-[var(--danger-border)] bg-[var(--danger-bg)]"
              : "border-[var(--teal)] bg-[var(--teal-bg)]"
          }`}
        >
          {topNoticeIsConstraint ? (
            <TriangleAlert size={19} className="mt-0.5 shrink-0 text-[var(--danger)]" aria-hidden="true" />
          ) : (
            <Info size={19} className="mt-0.5 shrink-0 text-[var(--teal)]" aria-hidden="true" />
          )}
          <p>
            <InlineWorkflowText text={topNoticeText} />
          </p>
        </div>
      </header>

      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--dim)]">
            Workflow steps
          </p>
          <p className="mt-1 text-sm text-[var(--dim)]">
            {steps.length > 0
              ? completedCount + " of " + steps.length + " complete"
              : "Add steps to track this stage"}
          </p>
          <button
            type="button"
            className={`${smallGhostBtn} mt-2`}
            onClick={() => setAddStepOpen(true)}
          >
            + Add step
          </button>
        </div>
        {steps.length > 0 && (
          <div
            className="flex w-full flex-wrap items-center gap-y-2 sm:max-w-[32rem]"
            role="list"
            aria-label={`Workflow progress: ${completedCount} of ${steps.length} steps complete`}
          >
            {steps.map((step, index) => {
              const active = index === currentActiveIndex;
              const status = step.done ? "complete" : active ? "active" : "upcoming";
              const hasNext = index < steps.length - 1;
              return (
                <span
                  key={`node-${index}`}
                  className={`flex items-center ${hasNext ? "w-9" : "w-7"}`}
                  role="listitem"
                  aria-current={active ? "step" : undefined}
                  aria-label={`Step ${index + 1}, ${step.title || step.description}: ${status}`}
                >
                  <span
                    className={`relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-bold ${
                      step.done
                        ? "border-[var(--teal-solid)] bg-[var(--teal-solid)] text-[#0D1117]"
                        : active
                          ? "border-[var(--teal-solid)] bg-[var(--surface-alt)] text-[var(--dim)]"
                          : "border-[var(--border)] bg-[var(--surface-alt)] text-[var(--dim)]"
                    }`}
                    aria-hidden="true"
                  >
                    {step.done ? <Check size={15} strokeWidth={3} /> : index + 1}
                  </span>
                  {hasNext && (
                    <span
                      className={`h-px min-w-2 flex-1 ${step.done ? "bg-[var(--teal-solid)]" : "bg-[var(--border)]"}`}
                      aria-hidden="true"
                    />
                  )}
                </span>
              );
            })}
          </div>
        )}
      </div>

      <div className="mt-4 grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(min(100%,14rem),1fr))]">
        {steps.length === 0 && (
          <p className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface-alt)] p-4 text-sm text-[var(--dim)]">
            Add your first step to track this stage.
          </p>
        )}
        {steps.map((step, index) => {
          const active = index === currentActiveIndex;
          const StepIcon = workflowStepIcon(step.title + " " + step.description);
          const stepLabel = step.title || step.description || `step ${index + 1}`;
          const checklistItem = step.items.length === 1 ? step.items[0] : undefined;
          const stepKbEntries = checklistItem
            ? checklistItem.kbIds
                .map((id) => linkedKb.find((k) => k.id === id))
                .filter((k): k is { id: number; title: string } => k != null)
            : [];
          return (
            <article
              key={step.checklistId ?? `${step.title}-${index}`}
              className={`step-card flex h-full min-w-0 flex-col rounded-xl border bg-[var(--surface-alt)] text-[var(--text)] ${
                active ? "border-[var(--teal-solid)]" : "border-[var(--border)]"
              }`}
            >
                  <button
                    type="button"
                    aria-current={active ? "step" : undefined}
                    aria-label={`Set step ${index + 1}, ${stepLabel}, as active`}
                    className="flex min-h-24 flex-1 flex-col rounded-xl p-2.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE]"
                    onClick={() => setActiveIndex(index)}
                  >
                    <span className="flex w-full items-center justify-between gap-1.5">
                      <span className="text-[10px] font-bold uppercase tracking-[0.08em] text-[var(--dim)]">
                        Step {String(index + 1).padStart(2, "0")}
                      </span>
                      <StepIcon size={16} className="text-[var(--dim)]" aria-hidden="true" />
                    </span>
                    {step.title && (
                      <span className="mt-2 block line-clamp-2 [line-clamp:2] font-display text-sm font-bold leading-snug tracking-tight text-[var(--text)]">
                        {step.title}
                      </span>
                    )}
                    <span className={`${step.title ? "mt-1.5" : "mt-2"} block line-clamp-2 [line-clamp:2] break-words text-xs leading-4 text-[var(--dim)]`}>
                      <InlineWorkflowText text={step.description} />
                    </span>
                  </button>
                  {stepKbEntries.length > 0 && (
                    <div className="space-y-0.5 px-3 pb-1.5">
                      {stepKbEntries.map((entry) => (
                        <button
                          key={entry.id}
                          type="button"
                          className="block w-full truncate text-left text-xs font-medium text-[var(--link)] underline-offset-2 hover:underline"
                          aria-label={`Read: ${entry.title}`}
                          title={entry.title}
                          onClick={() => onOpenKb(entry.id)}
                        >
                          {entry.title}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-3">
                    <div className="flex items-center gap-1.5">
                      {checklistItem && (
                        <>
                          <button
                            type="button"
                            ref={(element) => {
                              if (element) editButtonRefs.current.set(checklistItem.id, element);
                              else editButtonRefs.current.delete(checklistItem.id);
                            }}
                            className={compactIconBtn}
                            aria-label={`Edit workflow step ${stepLabel}`}
                            disabled={pending}
                            onClick={() => setEditingStepId(checklistItem.id)}
                          >
                            <Pencil size={13} aria-hidden="true" />
                          </button>
                          <ConfirmDeleteIcon
                            label={`Remove workflow step ${stepLabel}`}
                            pending={deletingPending}
                            compact
                            onConfirm={() => void onDeleteWorkflowStep(checklistItem.id)}
                          />
                          <button
                            type="button"
                            className={compactIconBtn}
                            aria-label={`Tag knowledge for step ${stepLabel}`}
                            disabled={pending}
                            onClick={() => {
                              setKbPickerItem(checklistItem);
                              setKbPickerSelected(checklistItem.kbIds);
                            }}
                          >
                            <Tag size={13} aria-hidden="true" />
                          </button>
                        </>
                      )}
                    </div>
                    <button
                      type="button"
                      aria-pressed={step.done}
                      aria-label={step.done ? `Unmark ${stepLabel} complete` : `Complete ${stepLabel}`}
                      disabled={pending || (step.done && step.items.length === 0)}
                      className={`inline-flex min-h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE] disabled:cursor-not-allowed disabled:opacity-50 ${
                        step.done
                          ? "border-[var(--success-border)] bg-[var(--success-bg)] text-[var(--success)]"
                          : "border-[var(--border)] bg-[var(--surface-alt)] text-[var(--text)] hover:bg-[var(--hover)]"
                      }`}
                      onClick={() => void toggleStep(index)}
                    >
                      {step.done ? <Check size={14} strokeWidth={3} aria-hidden="true" /> : <span aria-hidden="true" className="h-3.5 w-3.5 rounded border border-current" />}
                      Complete
                    </button>
                  </div>
            </article>
          );
        })}
      </div>

      {kbPickerItem && (
        <Sheet title="Tag knowledge" onClose={() => setKbPickerItem(null)}>
          <p className="text-sm text-[var(--dim)]">
            Tagged entries show as More info on this step's card. Only knowledge
            linked to this project can be tagged.
          </p>
          {linkedKb.length === 0 ? (
            <p className="mt-3 text-sm text-[var(--dim)]">
              No knowledge is linked to this project yet.
            </p>
          ) : (
            <ul className="mt-3 space-y-1.5">
              {linkedKb.map((entry) => (
                <li key={entry.id}>
                  <label className="flex cursor-pointer items-center gap-2.5 rounded-md border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2">
                    <input
                      type="checkbox"
                      checked={kbPickerSelected.includes(entry.id)}
                      onChange={(event) =>
                        setKbPickerSelected((prev) =>
                          event.target.checked
                            ? [...prev, entry.id]
                            : prev.filter((id) => id !== entry.id),
                        )
                      }
                    />
                    <BookOpen size={15} aria-hidden="true" className="shrink-0 text-[var(--dim)]" />
                    <span className="min-w-0 flex-1 text-sm font-medium leading-snug text-[var(--text)]">
                      {entry.title}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" className={smallGhostBtn} onClick={() => setKbPickerItem(null)}>
              Cancel
            </button>
            <button
              type="button"
              className={primaryBtn}
              disabled={pending}
              onClick={async () => {
                const ok = await onSetStepKb({ itemId: kbPickerItem.id, kbIds: kbPickerSelected });
                if (ok) setKbPickerItem(null);
              }}
            >
              Save tags
            </button>
          </div>
        </Sheet>
      )}

      {addStepOpen && (
        <WorkflowStepForm
          stepCount={steps.length}
          pending={pending}
          onSubmit={({ text, position }) => onAddWorkflowStep({ text, insertAt: position })}
          onClose={() => setAddStepOpen(false)}
        />
      )}

      {editingStep && (
        <WorkflowStepForm
          stepCount={steps.length}
          pending={pending}
          initial={{
            title: editingStep.title,
            description: editingStep.description,
            step: editingStep.index + 1,
          }}
          onSubmit={({ text, position }) =>
            onUpdateWorkflowStep({ id: editingStep.id, text, moveTo: position })
          }
          onClose={closeStepEdit}
        />
      )}

      {guide.rules.length > 0 && (
        <section className="mt-7" aria-labelledby="workflow-rules-heading">
          <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--dim)]">How it runs</p>
          <h4 id="workflow-rules-heading" className="mt-1 text-lg font-bold text-[var(--text)]">
            Rules of engagement
          </h4>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {guide.rules.map((rule, index) => {
              const Icon = workflowStepIcon(rule);
              return (
                <details key={"rule-" + index} className="group rounded-xl border border-[var(--border)] bg-[var(--surface-alt)]">
                  <summary className="flex min-h-28 cursor-pointer list-none flex-col gap-3 rounded-xl p-3.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE]">
                    <span className="flex w-full items-center gap-2.5">
                      <Icon size={19} className="shrink-0 text-[var(--teal)]" aria-hidden="true" />
                      <span className="min-w-0 flex-1 text-sm font-bold text-[var(--text)]">
                        {workflowRuleTitle(rule, index)}
                      </span>
                      <ChevronDown size={16} className="shrink-0 text-[var(--dim)]" aria-hidden="true" />
                    </span>
                    <span className="text-[13px] leading-relaxed text-[var(--dim)]">
                      {workflowRuleExcerpt(rule)}
                    </span>
                  </summary>
                  <div className="border-t border-[var(--border)] px-3.5 py-3 text-xs leading-relaxed text-[var(--text)]">
                    <InlineWorkflowText text={rule} />
                  </div>
                </details>
              );
            })}
          </div>
        </section>
      )}

      {guide.guardrails.length > 0 && (
        <details className="mt-5 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-bg)]">
          <summary className="flex cursor-pointer list-none items-center gap-2.5 rounded-xl px-3.5 py-3 text-sm font-semibold text-[var(--danger)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE]">
            <TriangleAlert size={17} className="shrink-0 text-[var(--danger)]" aria-hidden="true" />
            <span className="flex-1">Constraints</span>
            <span className="text-xs font-normal text-[var(--dim)]">{guide.guardrails.length} constraints</span>
            <ChevronDown size={16} className="text-[var(--danger)]" aria-hidden="true" />
          </summary>
          <ul className="space-y-2 border-t border-[var(--danger-border)] px-4 py-3">
            {guide.guardrails.map((rule, index) => (
              <li key={`${index}-${rule}`} className="flex gap-2.5 text-[13px] leading-relaxed text-[var(--text)]">
                <TriangleAlert size={13} className="mt-1 shrink-0 text-[var(--danger)]" aria-hidden="true" />
                <span><InlineWorkflowText text={rule} /></span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

/* Risk severity labels: a risk line can carry a level as a marker at
   the start of the line - "[HIGH] ...", "MED: ..." or "LOW - ...".
   The marker lives in the stored risks text itself (no separate
   field), renders as a coloured chip in the Risks panel, and tapping
   the chip cycles the level and saves. Colours follow the app's
   semantic palette on the always-dark panel: HIGH is the red #ee5253
   family, MED the orange #ff9f43 family, LOW the blue #006fee family,
   each as a dark tint with a bright text shade so the label stays
   readable on the near-black panel. */
type RiskSeverity = "high" | "med" | "low";

const RISK_SEVERITY_CYCLE: Record<RiskSeverity | "none", RiskSeverity | null> = {
  none: "high",
  high: "med",
  med: "low",
  low: null,
};

/* Display order in the Risks panel: highest level first, unset last.
   The stored text keeps its own line order; only the panel sorts. */
const RISK_SEVERITY_RANK: Record<RiskSeverity | "none", number> = {
  high: 0,
  med: 1,
  low: 2,
  none: 3,
};

const RISK_SEVERITY_META: Record<RiskSeverity, { label: string; bg: string; color: string; border: string }> = {
  high: { label: "HIGH", bg: "#4a1518", color: "#ff8589", border: "#7a2b2c" },
  med: { label: "MED", bg: "#462e17", color: "#ffb35c", border: "#774c23" },
  low: { label: "LOW", bg: "#0d2c52", color: "#7cc4ff", border: "#17548f" },
};

/** Split one stored risk line into its severity (if it carries a
 *  marker) and the remaining text. A leading bullet is dropped, as
 *  before. A plain prose start is never mistaken for a marker: the
 *  level word must be bracketed or followed by ":", "-" or "|". */
function parseRiskLine(raw: string): { severity: RiskSeverity | null; text: string } {
  const line = raw.replace(/^[•\-*]\s*/, "").trim();
  const m = line.match(
    /^(?:\[\s*(high|medium|med|low)\s*\]|\(\s*(high|medium|med|low)\s*\)|(high|medium|med|low)\s*(?::|-|–|\|))\s+(.*)$/is,
  );
  const word = (m?.[1] ?? m?.[2] ?? m?.[3])?.toLowerCase();
  const rest = m?.[4]?.trim();
  if (!word || !rest) return { severity: null, text: line };
  return { severity: word === "high" ? "high" : word === "low" ? "low" : "med", text: rest };
}

/** Rewrite the severity marker of one risk line in the stored risks
 *  text. lineIndex counts only the non-empty lines, in the same order
 *  the panel renders them; null removes the marker. The canonical
 *  stored form is "[HIGH] text". */
function withRiskSeverity(risks: string, lineIndex: number, severity: RiskSeverity | null): string {
  let seen = -1;
  return risks
    .split("\n")
    .map((raw) => {
      if (!raw.trim()) return raw;
      seen += 1;
      if (seen !== lineIndex) return raw;
      const { text } = parseRiskLine(raw);
      return severity ? `[${RISK_SEVERITY_META[severity].label}] ${text}` : text;
    })
    .join("\n");
}

/** Replace one risk line's text, keeping its severity marker.
 *  lineIndex counts only the non-empty lines, same as withRiskSeverity. */
function withRiskText(risks: string, lineIndex: number, newText: string): string {
  let seen = -1;
  return risks
    .split("\n")
    .map((raw) => {
      if (!raw.trim()) return raw;
      seen += 1;
      if (seen !== lineIndex) return raw;
      const { severity } = parseRiskLine(raw);
      return severity ? `[${RISK_SEVERITY_META[severity].label}] ${newText}` : newText;
    })
    .join("\n");
}

/** Remove one risk line. lineIndex counts only the non-empty lines. */
function withoutRiskLine(risks: string, lineIndex: number): string {
  let seen = -1;
  return risks
    .split("\n")
    .filter((raw) => {
      if (!raw.trim()) return true;
      seen += 1;
      return seen !== lineIndex;
    })
    .join("\n");
}

/** Append a new risk line at the end of the stored risks text. */
function withAddedRisk(risks: string, text: string): string {
  const base = risks.replace(/\s+$/, "");
  return base ? `${base}\n${text}` : text;
}

/** The two sections of the Locked Decisions & Quirk Log panel. */
type GovField = "locked" | "quirk";

/** Replace one line of a one-entry-per-line text field. lineIndex
 *  counts only the non-empty lines, same convention as the risk
 *  helpers; the whole line is replaced (no marker is preserved). */
function withLineText(text: string, lineIndex: number, newText: string): string {
  let seen = -1;
  return text
    .split("\n")
    .map((raw) => {
      if (!raw.trim()) return raw;
      seen += 1;
      return seen === lineIndex ? newText : raw;
    })
    .join("\n");
}

/** Remove one line of a one-entry-per-line text field. */
function withoutLine(text: string, lineIndex: number): string {
  let seen = -1;
  return text
    .split("\n")
    .filter((raw) => {
      if (!raw.trim()) return true;
      seen += 1;
      return seen !== lineIndex;
    })
    .join("\n");
}

/** Append a line at the end of a one-entry-per-line text field. */
function appendLine(text: string, line: string): string {
  const base = text.replace(/\s+$/, "");
  return base ? `${base}\n${line}` : line;
}

/* Locked Decisions & Quirk Log: two free-text fields on the project,
   one entry per line, rendered as one governance panel under the
   Risks panel. A quirk line starting with "CRITICAL" is lifted out
   as a red warning callout at the top of the panel; every other line
   renders as a row with a bold "Label:" lead-in when it has one,
   same as the risk rows. */
function governanceLines(text: string): string[] {
  return text
    .split("\n")
    .map((l) => l.replace(/^[•\-*]\s*/, "").trim())
    .filter(Boolean);
}

function isCriticalQuirk(line: string): boolean {
  return /^critical\b/i.test(line);
}

/** The Locked Decisions & Quirk Log panel as clean plain text - what
    the panel's Copy button puts on the clipboard. Hyphens only. */
function buildGovernanceCopyText(
  projectName: string,
  lockedDecisions: string,
  quirks: string,
): string {
  const lines: string[] = [`LOCKED DECISIONS & QUIRK LOG - ${projectName}`];
  const locked = governanceLines(lockedDecisions);
  if (locked.length) {
    lines.push("", "Locked decisions:");
    for (const l of locked) lines.push(`- ${l}`);
  }
  const qs = governanceLines(quirks);
  if (qs.length) {
    lines.push("", "Quirk log:");
    for (const l of qs) lines.push(`- ${l}`);
  }
  return lines.join("\n");
}

/** The whole project card as clean plain text, ready to paste into
    ChatGPT (or anywhere else): header facts, why / success / risks,
    every stage with its checklist and bucketed equipment, decisions,
    linked knowledge, flows and notes. Hyphen separators only. */
function buildCopyText(data: Detail): string {
  const { project, stages, decisions, features, linkedKb, flows } = data;
  const lines: string[] = [];
  const section = (title: string, body: string) => {
    if (body.trim()) lines.push("", title, body.trim());
  };

  lines.push(`PROJECT: ${project.name}`);
  const facts: string[] = [
    `Development stage: ${STATUS_LABEL[project.status]}`,
    `Operational status: ${OP_STATUS_LABEL[project.operationalStatus]}`,
    `Priority: ${project.priority}`,
  ];
  if (project.category) facts.push(`Category: ${project.category}`);
  if (project.audience) facts.push(`For: ${project.audience}`);
  if (project.targetDate) facts.push(`Target date: ${formatDateLabel(project.targetDate)}`);
  if (project.budget != null) facts.push(`Budget: ${money(project.budget)}`);
  facts.push(`Last extracted: ${project.lastExtractedAt ? formatDateTimeLabel(project.lastExtractedAt) : "not recorded yet"}`);
  lines.push(facts.join(" | "));

  section("THE IDEA", project.idea);
  section("WHY THIS PROJECT", project.why);
  section("WHAT SUCCESS LOOKS LIKE", project.successCriteria);
  section("NEXT STEP", project.nextAction);
  section("BLOCKED BY", project.blockedBy);
  section("RISKS & OPEN QUESTIONS", project.risks);
  section("LOCKED DECISIONS", project.lockedDecisions);
  section("QUIRK LOG", project.quirks);

  if (stages.length) {
    lines.push("", "STAGES");
    stages.forEach((stage, i) => {
      const status = stage.isCurrent ? "Current stage" : STAGE_STATUS_LABEL[stage.status];
      lines.push("", `Stage ${i + 1} - ${stage.title} (${status})`);
      if (stage.whatToDo.trim()) lines.push(`What to do: ${stage.whatToDo.trim()}`);
      if (stage.how.trim()) lines.push(`How: ${stage.how.trim()}`);
      if (stage.whatNotToDo.trim()) lines.push(`What NOT to do: ${stage.whatNotToDo.trim()}`);
      if (stage.outcome.trim()) lines.push(`Done when: ${stage.outcome.trim()}`);
      if (stage.durationLabel.trim()) lines.push(`Timeline: ${stage.durationLabel.trim()}`);
      if (stage.targetDate) lines.push(`Target date: ${formatDateLabel(stage.targetDate)}`);
      if (stage.checklist.length) {
        lines.push("Checklist:");
        for (const c of stage.checklist) lines.push(`${c.done ? "[x]" : "[ ]"} ${c.text}`);
      }
      for (const bucket of BUCKETS) {
        const items = stage.equipment.filter((e) => e.bucket === bucket.key);
        if (!items.length) continue;
        lines.push(`${BUCKET_META[bucket.key].label}:`);
        for (const e of items) {
          const parts = [e.name];
          if (e.quantity > 1) parts.push(`x${e.quantity}`);
          parts.push(money(e.cost));
          if (e.bought) parts.push(e.actualCost != null ? `bought, paid ${money(e.actualCost)}` : "bought");
          if (e.supplier.trim()) parts.push(e.supplier.trim());
          if (e.note.trim()) parts.push(e.note.trim());
          if (e.link.trim()) parts.push(e.link.trim());
          lines.push(`- ${parts.join(" - ")}`);
        }
      }
    });
  }

  if (decisions.length) {
    lines.push("", "DECISIONS MADE");
    for (const d of decisions) {
      lines.push(d.replacedBy ? `- ${d.text} (later replaced by: ${d.replacedBy})` : `- ${d.text}`);
    }
  }

  if (features.length) {
    lines.push("", `FEATURES (${features.filter((f) => f.done).length}/${features.length} done)`);
    for (const f of features) lines.push(`- [${f.done ? "x" : " "}] ${f.title}`);
  }

  if (linkedKb.length) {
    lines.push("", "LINKED KNOWLEDGE");
    for (const kb of linkedKb) lines.push(`- ${kb.title}`);
  }

  if (flows.length) {
    lines.push("", "PROCESS FLOWS");
    for (const flow of flows) {
      lines.push("", `${flow.title}${flow.loops > 0 ? ` (${flow.loops} loop${flow.loops === 1 ? "" : "s"} completed)` : ""}`);
      if (flow.note.trim()) lines.push(flow.note.trim());
      flow.steps.forEach((s, i) => {
        const mark = s.status === "done" ? "[x]" : s.status === "doing" ? "[~]" : "[ ]";
        lines.push(`${i + 1}. ${mark} ${s.title}${s.loopBack ? " (loops back to start)" : ""}`);
        if (s.detail.trim()) lines.push(`   ${s.detail.trim()}`);
      });
    }
  }

  section("NOTES", project.notes);

  const sourceFacts: string[] = [];
  if (project.sourceChatCount != null) {
    sourceFacts.push(
      `Chats extracted into this project: ${project.sourceChatCount}`,
    );
  }
  if (project.chatStoredLocally != null) {
    sourceFacts.push(
      `Chat stored locally: ${project.chatStoredLocally ? "Yes" : "No"}`,
    );
  }
  if (sourceFacts.length) lines.push("", "SOURCE CHATS", sourceFacts.join("\n"));
  return lines.join("\n");
}

/** One stage as clean plain text - the brief handed to an agent (or
    pasted anywhere) for just this stage, mirroring the reference
    dashboard's "copy the milestone prompt" action. Hyphens only. */
function buildStageCopyText(
  projectName: string,
  stage: Stage,
  index: number,
  total: number,
): string {
  const lines: string[] = [];
  lines.push(
    `PROJECT: ${projectName} - Stage ${index + 1} of ${total}: ${stage.title}`,
  );
  const status = stage.isCurrent ? "Current stage" : STAGE_STATUS_LABEL[stage.status];
  const facts = [`Status: ${status}`];
  if (stage.durationLabel.trim()) facts.push(`Timeline: ${stage.durationLabel.trim()}`);
  if (stage.targetDate) facts.push(`Target date: ${formatDateLabel(stage.targetDate)}`);
  lines.push(facts.join(" | "));
  if (stage.outcome.trim()) lines.push("", `Done when: ${stage.outcome.trim()}`);
  if (stage.whatToDo.trim()) lines.push("", `What to do:\n${stage.whatToDo.trim()}`);
  if (stage.how.trim()) lines.push("", `How:\n${stage.how.trim()}`);
  if (stage.whatNotToDo.trim()) lines.push("", `What NOT to do:\n${stage.whatNotToDo.trim()}`);
  if (stage.checklist.length) {
    lines.push("", "Steps:");
    for (const c of stage.checklist) lines.push(`${c.done ? "[x]" : "[ ]"} ${c.text}`);
  }
  for (const bucket of BUCKETS) {
    const items = stage.equipment.filter((e) => e.bucket === bucket.key);
    if (!items.length) continue;
    lines.push("", `${BUCKET_META[bucket.key].label}:`);
    for (const e of items) {
      const parts = [e.name];
      if (e.quantity > 1) parts.push(`x${e.quantity}`);
      parts.push(money(e.cost));
      if (e.note.trim()) parts.push(e.note.trim());
      lines.push(`- ${parts.join(" - ")}`);
    }
  }
  return lines.join("\n");
}

/** A stage's "Read for this stage" list: the knowledge entries linked
 *  to this stage, as tappable rows. Tapping one jumps to the project's
 *  Knowledge tab with that entry open. Renders nothing when the stage
 *  has no linked entries. */
function ReadForThisStage({
  stage,
  linkedKb,
  onOpen,
  compact = false,
}: {
  stage: Stage;
  linkedKb: { id: number; title: string }[];
  onOpen: (kbId: number) => void;
  compact?: boolean;
}) {
  const entries = stage.kbIds
    .map((id) => linkedKb.find((k) => k.id === id))
    .filter((k): k is { id: number; title: string } => k != null);
  if (entries.length === 0) return null;
  return (
    <div className={compact ? "mt-4" : "mt-5"}>
      <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--dim)]">
        Read for this stage
      </p>
      <ul className="mt-1.5 space-y-1.5">
        {entries.map((entry) => (
          <li key={entry.id}>
            <button
              type="button"
              className="flex w-full items-center gap-2.5 rounded-md border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2 text-left"
              aria-label={`Read: ${entry.title}`}
              onClick={() => onOpen(entry.id)}
            >
              <BookOpen size={15} aria-hidden="true" className="shrink-0 text-[var(--dim)]" />
              <span className="min-w-0 flex-1 text-sm font-medium leading-snug text-[var(--text)]">
                {entry.title}
              </span>
              <ChevronRight size={15} aria-hidden="true" className="shrink-0 text-[var(--dim)]" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

type ProjectResource = ApiResponse<typeof api, "listProjectResources">["resources"][number];

/** A stage's resources: the files and links linked to this stage, as
 *  compact chips, with an Attach button. Mirrors ReadForThisStage -
 *  same label style, same place on the stage card. */
function ResourcesForThisStage({
  stage,
  resources,
  onAttach,
  onPreview,
  compact = false,
}: {
  stage: Stage;
  resources: ProjectResource[];
  onAttach: () => void;
  onPreview: (resource: ProjectResource) => void;
  compact?: boolean;
}) {
  const entries = resources.filter((r) => r.stageIds.includes(stage.id));
  return (
    <div className={compact ? "mt-4" : "mt-5"}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--dim)]">
          Resources for this stage
        </p>
        <button type="button" className={smallGhostBtn} onClick={onAttach}>
          Attach
        </button>
      </div>
      {entries.length === 0 ? (
        <p className="mt-1.5 text-xs text-[var(--dim)]">No files or links attached yet.</p>
      ) : (
        <ul className="mt-1.5 flex flex-wrap gap-1.5">
          {entries.map((resource) => {
            const isImage = resource.kind === "file" && resource.mimeType.startsWith("image/");
            const href = resource.kind === "web"
              ? safeExternalUrl(resource.url)
              : resource.available ? `/attachments/${resource.id}/content` : null;
            const inner = (
              <>
                {isImage && resource.available ? (
                  <img src={`/attachments/${resource.id}/content`} alt="" width={20} height={20} loading="lazy" decoding="async" className="h-5 w-5 shrink-0 rounded-full object-cover" />
                ) : resource.kind === "web" ? (
                  <Link2 size={13} aria-hidden="true" className="shrink-0 text-[var(--dim)]" />
                ) : !resource.available ? (
                  <FileWarning size={13} aria-hidden="true" className="shrink-0 text-[var(--danger)]" />
                ) : (
                  <FileText size={13} aria-hidden="true" className="shrink-0 text-[var(--dim)]" />
                )}
                <span className="min-w-0 flex-1 truncate">{resource.name}</span>
              </>
            );
            const chipCls = "flex max-w-[16rem] items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-alt)] py-1 pl-1.5 pr-2.5 text-xs font-medium text-[var(--text)]";
            return (
              <li key={resource.id}>
                {resource.kind === "web" && href ? (
                  <a className={chipCls} href={href} target="_blank" rel="noopener noreferrer" title={resource.url ?? resource.name}>
                    {inner}
                  </a>
                ) : (
                  <button type="button" className={chipCls} onClick={() => onPreview(resource)} title={resource.kind === "file" ? (resource.localPath ?? resource.name) : resource.name}>
                    {inner}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Attach sheet for one stage: tick existing project resources to link
 *  or unlink them, or add a new file reference straight onto the stage. */
function AttachResourcesSheet({
  projectId,
  stage,
  stageLabel,
  resources,
  onClose,
}: {
  projectId: number;
  stage: Stage;
  stageLabel: string;
  resources: ProjectResource[];
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [path, setPath] = useState("");
  const [note, setNote] = useState("");
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ["projectResources", projectId] });
  const onError = (e: unknown) => setError(e instanceof Error ? e.message : "Something went wrong.");
  const link = useMutation({
    mutationFn: (resourceId: number) => api.linkResourceToStage({ resourceId, stageId: stage.id }),
    onSuccess: refresh,
    onError,
  });
  const unlink = useMutation({
    mutationFn: (resourceId: number) => api.unlinkResourceFromStage({ resourceId, stageId: stage.id }),
    onSuccess: refresh,
    onError,
  });
  const addFile = useMutation({
    mutationFn: () => api.createFileReference({ projectId, path: path.trim(), note: note.trim(), stageIds: [stage.id] }),
    onSuccess: () => { refresh(); setPath(""); setNote(""); setError(null); },
    onError,
  });
  const busy = link.isPending || unlink.isPending;
  return (
    <Sheet title={`Attach resources - ${stageLabel}`} onClose={onClose}>
      <div className="grid gap-2">
        {resources.length === 0 ? (
          <p className="text-sm text-[var(--dim)]">This project has no resources yet. Add the first one below.</p>
        ) : (
          <fieldset className="grid gap-0.5">
            <legend className={labelCls}>On this project - tick to use on this stage</legend>
            <div className="grid max-h-56 gap-0.5 overflow-auto">
              {resources.map((resource) => {
                const linked = resource.stageIds.includes(stage.id);
                return (
                  <label key={resource.id} className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-sm text-[var(--text)] hover:bg-[var(--surface-alt)]">
                    <input
                      type="checkbox"
                      checked={linked}
                      disabled={busy}
                      onChange={() => (linked ? unlink.mutate(resource.id) : link.mutate(resource.id))}
                    />
                    {resource.kind === "web"
                      ? <Link2 size={14} aria-hidden="true" className="shrink-0 text-[var(--dim)]" />
                      : <FileText size={14} aria-hidden="true" className="shrink-0 text-[var(--dim)]" />}
                    <span className="min-w-0 flex-1 truncate">{resource.name}</span>
                    {!resource.available && resource.kind === "file" && (
                      <span className="shrink-0 text-[11px] text-[var(--danger)]">not found</span>
                    )}
                  </label>
                );
              })}
            </div>
          </fieldset>
        )}
        <form
          className="mt-2 grid gap-2 border-t border-[var(--border)] pt-3"
          onSubmit={(event) => { event.preventDefault(); setError(null); addFile.mutate(); }}
        >
          <p className="text-sm font-semibold text-[var(--text)]">Add a new file reference to this stage</p>
          <label className={labelCls} htmlFor="attach-path">File path</label>
          <FilePathInput id="attach-path" value={path} onChange={setPath} />
          <label className={labelCls} htmlFor="attach-note">Note (optional)</label>
          <input id="attach-note" className={inputCls} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} />
          <div>
            <button type="submit" className={primaryBtn} disabled={addFile.isPending}>{addFile.isPending ? "Adding..." : "Add to this stage"}</button>
          </div>
          <p className="text-xs text-[var(--dim)]">Web links are added from the Resources tab - its Add link sheet has a stage picker.</p>
        </form>
        <FormError message={error} />
        <div>
          <button type="button" className={ghostBtn} onClick={onClose}>Done</button>
        </div>
      </div>
    </Sheet>
  );
}

export function ProjectDetail({
  projectId,
  onBack,
  onOpenKb,
  projects,
  detailTab,
  onDetailTabChange,
}: {
  projectId: number;
  onBack: () => void;
  onOpenKb: (kbId: number) => void;
  projects: { id: number; name: string }[];
  detailTab: DetailTab;
  onDetailTabChange: (tab: DetailTab) => void;
}) {
  const queryClient = useQueryClient();
  const detail = useQuery({
    queryKey: ["project", projectId],
    queryFn: () => api.getProject({ id: projectId }),
  });
  // Full KB entries for the Knowledge tab: the project's linked
  // knowledge rendered in full on this page, in the same card design
  // as the Knowledge section, so there is no trip to another tab.
  const kb = useQuery({ queryKey: ["kb", projectId], queryFn: () => api.listKb({ projectId }) });
  // Project resources (shared cache with the Resources tab): drives the
  // stage strips, the Overview panel and the Resources tab count.
  const projectResources = useQuery({
    queryKey: ["projectResources", projectId],
    queryFn: () => api.listProjectResources({ projectId }),
  });
  const resourcesAll = projectResources.data?.resources ?? [];
  const [attachStage, setAttachStage] = useState<Stage | null>(null);
  const [previewResource, setPreviewResource] = useState<ProjectResource | null>(null);
  // Page tabs: Overview / Stages / Flows / Knowledge / Calls / Resources.
  // Everything that used to stack down one long
  // page now lives under its tab; the header above stays put.
  const [tab, setTab] = useState<DetailTab>(detailTab);
  const changeTab = (next: DetailTab) => {
    setTab(next);
    onDetailTabChange(next);
  };
  useEffect(() => setTab(detailTab), [detailTab]);
  const [expandedKb, setExpandedKb] = useState<Set<number>>(new Set());
  const [kbForm, setKbForm] = useState<{ entry?: KbEntryFull } | null>(null);
  const [editProject, setEditProject] = useState(false);
  const [stageForm, setStageForm] = useState<{ stage?: Stage } | null>(null);
  const [equipForm, setEquipForm] = useState<{ stageId: number; item?: Equipment } | null>(null);
  const [editingNext, setEditingNext] = useState(false);
  const [nextDraft, setNextDraft] = useState("");
  const [editingBlocked, setEditingBlocked] = useState(false);
  const [blockedDraft, setBlockedDraft] = useState("");
  const [featureDraft, setFeatureDraft] = useState("");
  const [featureError, setFeatureError] = useState<string | null>(null);
  const [editingFeatureId, setEditingFeatureId] = useState<number | null>(null);
  const [featureEditDraft, setFeatureEditDraft] = useState("");
  const [decisionDraft, setDecisionDraft] = useState("");
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [replaceFor, setReplaceFor] = useState<number | null>(null);
  const [replaceDraft, setReplaceDraft] = useState("");
  const [replaceError, setReplaceError] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState<string | null>(null);
  const [chatCountDraft, setChatCountDraft] = useState<string | null>(null);
  const [chatCountError, setChatCountError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  // Risks panel: the inline add row and the per-line inline editor.
  const [riskAdding, setRiskAdding] = useState(false);
  const [riskDraft, setRiskDraft] = useState("");
  const [editingRisk, setEditingRisk] = useState<number | null>(null);
  const [riskEditText, setRiskEditText] = useState("");
  // Locked Decisions & Quirk Log panel: the Add sheet (with its
  // section pick) and the per-line inline editor.
  const [govAdding, setGovAdding] = useState(false);
  const [govSection, setGovSection] = useState<GovField>("locked");
  const [govDraft, setGovDraft] = useState("");
  const [editingGov, setEditingGov] = useState<{ field: GovField; index: number } | null>(null);
  const [govEditText, setGovEditText] = useState("");
  const [copyError, setCopyError] = useState<string | null>(null);
  // Pipeline layout state: which stage the grid + inspector are showing
  // (null = follow the current stage), the two-tap arm on Reset
  // progress, and the copied flash on Copy stage brief.
  const [selectedStageId, setSelectedStageId] = useState<number | null>(null);
  const [stageCopied, setStageCopied] = useState(false);
  // Copied flash for the Locked Decisions & Quirk Log panel's Copy button.
  const [govCopied, setGovCopied] = useState(false);
  // Stage stack state: which stage is expanded in the stack under the
  // grid. undefined = not chosen yet, so the current stage opens;
  // null = the user collapsed every stage.
  const [openStageId, setOpenStageId] = useState<number | null | undefined>(undefined);
  // Set when a stage is opened from the sequential grid above: after
  // the render, scroll its stack row into view.
  const pendingScrollRef = useRef<number | null>(null);
  useEffect(() => {
    const id = pendingScrollRef.current;
    if (id == null) return;
    pendingScrollRef.current = null;
    // One frame for the expand/collapse above to settle, so the scroll
    // targets the stage's final position, not its mid-change one.
    const frame = requestAnimationFrame(() => {
      const el = document.getElementById(`stage-stack-${id}`);
      if (!el) return;
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    });
    return () => cancelAnimationFrame(frame);
  });

  // Set when a stage is moved (the row arrows, or the Stage number in
  // the Edit window): once the reordered list renders, the view - and,
  // for arrow moves, the focus - travels with the moved stage, so it
  // can be walked up or down without losing it. The order snapshot is
  // what the effect waits on: it fires only when the order actually
  // changes, not on the mutation's own re-render.
  const pendingFollowRef = useRef<{
    stageId: number;
    direction: "up" | "down" | null;
    order: string;
  } | null>(null);
  useEffect(() => {
    const follow = pendingFollowRef.current;
    if (!follow) return;
    if (stages.map((s) => s.id).join(",") === follow.order) return;
    pendingFollowRef.current = null;
    // Synchronous on purpose: a requestAnimationFrame here races the
    // mutation's own settle re-render, whose effect cleanup cancels
    // the frame before it fires - and "nearest" scrolling often moved
    // nothing at all for a collapsed card. "start" pins the moved
    // stage under the sticky header (the section carries scroll-mt),
    // so the page visibly tracks the card on every step.
    const el = document.getElementById(`stage-stack-${follow.stageId}`);
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    if (follow.direction) {
      el.querySelector<HTMLButtonElement>(
        `button[data-move-arrow="${follow.direction}"]`,
      )?.focus({ preventScroll: true });
    }
  });

  // Set when a knowledge entry is opened from a stage's "Read for this
  // stage" list: after the Knowledge tab renders with that entry
  // expanded, scroll the entry into view.
  const pendingKbRef = useRef<number | null>(null);
  useEffect(() => {
    const id = pendingKbRef.current;
    if (id == null) return;
    const el = document.getElementById(`kb-entry-${id}`);
    if (!el) return;
    pendingKbRef.current = null;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  });

  // A different project opens on its Overview tab with its knowledge
  // cards collapsed, whatever the previous project was left showing.
  useEffect(() => {
    setExpandedKb(new Set());
  }, [projectId]);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["project", projectId] });
    void queryClient.invalidateQueries({ queryKey: ["overview"] });
    void queryClient.invalidateQueries({ queryKey: ["kb"] });
  };

  const updateProject = useMutation({
    mutationFn: (args: Parameters<typeof api.updateProject>[0]) => api.updateProject(args),
    onSuccess: () => {
      invalidate();
      setEditingNext(false);
      setEditingBlocked(false);
    },
    onError: (e) => setActionError(errMsg(e)),
  });
  const saveRiskAdd = () => {
    const text = riskDraft.trim();
    if (!text) return;
    updateProject.mutate(
      { id: projectId, risks: withAddedRisk(project.risks, text) },
      {
        onSuccess: () => {
          setRiskAdding(false);
          setRiskDraft("");
        },
      },
    );
  };
  const saveRiskEdit = (lineIndex: number) => {
    const text = riskEditText.trim();
    if (!text) return;
    updateProject.mutate(
      { id: projectId, risks: withRiskText(project.risks, lineIndex, text) },
      { onSuccess: () => setEditingRisk(null) },
    );
  };
  const saveGovAdd = () => {
    // One Add is one entry: the text area's line breaks are joined
    // into a single line, since entries are stored one per line.
    const text = govDraft.replace(/\s*\n\s*/g, " ").trim();
    if (!text) return;
    const args =
      govSection === "locked"
        ? { id: projectId, lockedDecisions: appendLine(project.lockedDecisions, text) }
        : { id: projectId, quirks: appendLine(project.quirks, text) };
    updateProject.mutate(args, {
      onSuccess: () => {
        setGovAdding(false);
        setGovDraft("");
      },
    });
  };
  const saveGovEdit = () => {
    const text = govEditText.trim();
    if (!text || !editingGov) return;
    const args =
      editingGov.field === "locked"
        ? { id: projectId, lockedDecisions: withLineText(project.lockedDecisions, editingGov.index, text) }
        : { id: projectId, quirks: withLineText(project.quirks, editingGov.index, text) };
    updateProject.mutate(args, { onSuccess: () => setEditingGov(null) });
  };
  const deleteGovLine = (field: GovField, idx: number) => {
    const args =
      field === "locked"
        ? { id: projectId, lockedDecisions: withoutLine(project.lockedDecisions, idx) }
        : { id: projectId, quirks: withoutLine(project.quirks, idx) };
    updateProject.mutate(args);
  };
  const markExtracted = useMutation({
    mutationFn: () => api.markExtracted({ id: projectId }),
    onSuccess: invalidate,
    onError: (e) => setActionError(errMsg(e)),
  });
  const deleteProject = useMutation({
    mutationFn: () => api.deleteProject({ id: projectId }),
    onSuccess: () => {
      invalidate();
      onBack();
    },
    onError: (e) => setActionError(errMsg(e)),
  });
  const updateStageStatus = useMutation({
    mutationFn: (args: { id: number; status: Stage["status"] }) => api.updateStage(args),
    onSuccess: invalidate,
    onError: (e) => setActionError(errMsg(e)),
  });
  const moveStage = useMutation({
    mutationFn: (args: { id: number; direction: "up" | "down" }) => api.moveStage(args),
    onSuccess: invalidate,
    onError: (e) => {
      pendingFollowRef.current = null;
      setActionError(errMsg(e));
    },
  });
  const deleteStage = useMutation({
    mutationFn: (id: number) => api.deleteStage({ id }),
    onSuccess: invalidate,
    onError: (e) => setActionError(errMsg(e)),
  });
  const updateEquipment = useMutation({
    mutationFn: (args: Parameters<typeof api.updateEquipment>[0]) => api.updateEquipment(args),
    onSuccess: invalidate,
    onError: (e) => setActionError(errMsg(e)),
  });
  const addChecklist = useMutation({
    mutationFn: (args: { stageId: number; text: string; insertAt?: number }) =>
      api.createChecklistItem(args),
    onSuccess: invalidate,
    onError: (e) => setActionError(errMsg(e)),
  });
  const materializeWorkflowSteps = useMutation({
    mutationFn: async ({
      stageId,
      texts,
      completeText,
    }: {
      stageId: number;
      texts: string[];
      completeText?: string;
    }) => {
      let completedId: number | undefined;
      const normalizedCompleteText = completeText?.slice(0, 300).trim().replace(/\s+/g, " ").toLowerCase();
      for (const text of texts) {
        const created = await api.createChecklistItem({ stageId, text: text.slice(0, 300) });
        if (normalizedCompleteText === text.trim().replace(/\s+/g, " ").toLowerCase()) {
          completedId = created.id;
        }
      }
      if (normalizedCompleteText && completedId !== undefined) {
        await api.updateChecklistItem({ id: completedId, done: true });
      }
    },
    onSuccess: invalidate,
    onError: (e) => {
      invalidate();
      setActionError(errMsg(e));
    },
  });
  const updateChecklist = useMutation({
    mutationFn: (args: Parameters<typeof api.updateChecklistItem>[0]) =>
      api.updateChecklistItem(args),
    onSuccess: invalidate,
    onError: (e) => setActionError(errMsg(e)),
  });
  const setStepKb = useMutation({
    mutationFn: (args: Parameters<typeof api.setChecklistItemKbLinks>[0]) =>
      api.setChecklistItemKbLinks(args),
    onSuccess: invalidate,
    onError: (e) => setActionError(errMsg(e)),
  });
  const updateChecklistGroup = useMutation({
    mutationFn: async ({ ids, done }: { ids: number[]; done: boolean }) => {
      for (const id of ids) await api.updateChecklistItem({ id, done });
    },
    onSuccess: invalidate,
    onError: (e) => {
      invalidate();
      setActionError(errMsg(e));
    },
  });
  const deleteChecklist = useMutation({
    mutationFn: (id: number) => api.deleteChecklistItem({ id }),
    onSuccess: invalidate,
    onError: (e) => setActionError(errMsg(e)),
  });
  const addDecision = useMutation({
    mutationFn: (text: string) => api.createDecision({ projectId, text }),
    onSuccess: () => {
      invalidate();
      setDecisionDraft("");
    },
    onError: (e) => setDecisionError(errMsg(e)),
  });
  const updateDecision = useMutation({
    mutationFn: (args: Parameters<typeof api.updateDecision>[0]) => api.updateDecision(args),
    onSuccess: () => {
      invalidate();
      setReplaceFor(null);
      setReplaceDraft("");
    },
    onError: (e) => setActionError(errMsg(e)),
  });
  const deleteDecision = useMutation({
    mutationFn: (id: number) => api.deleteDecision({ id }),
    onSuccess: invalidate,
    onError: (e) => setActionError(errMsg(e)),
  });
  const addFeature = useMutation({
    mutationFn: (title: string) => api.createFeature({ projectId, title }),
    onSuccess: () => {
      invalidate();
      setFeatureDraft("");
      setFeatureError(null);
    },
    onError: (e) => setFeatureError(errMsg(e)),
  });
  const updateFeature = useMutation({
    mutationFn: (args: Parameters<typeof api.updateFeature>[0]) => api.updateFeature(args),
    onSuccess: () => {
      invalidate();
      setEditingFeatureId(null);
    },
    onError: (e) => setActionError(errMsg(e)),
  });
  const deleteFeature = useMutation({
    mutationFn: (id: number) => api.deleteFeature({ id }),
    onSuccess: invalidate,
    onError: (e) => setActionError(errMsg(e)),
  });
  const deleteKb = useMutation({
    mutationFn: (id: number) => api.deleteKb({ id }),
    onSuccess: invalidate,
    onError: (e) => setActionError(errMsg(e)),
  });

  const toggleKb = (id: number) =>
    setExpandedKb((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  if (detail.isPending) {
    return <p className="py-10 text-center text-sm text-[var(--dim)]">Loading project…</p>;
  }
  if (detail.error || !detail.data) {
    return (
      <div className="py-10 text-center">
        <p className="text-sm font-semibold text-[var(--text)]">
          {detail.error ? errMsg(detail.error) : "Project not found."}
        </p>
        <button type="button" className={`${ghostBtn} mt-4`} onClick={onBack}>
          Back to projects
        </button>
      </div>
    );
  }

  const { project, stages, decisions, features, linkedKb, flows } = detail.data;
  const featuresDone = features.filter((f) => f.done).length;
  const notesValue = notesDraft ?? project.notes;
  // This project's knowledge entries in full (listKb order is by
  // title), for the Knowledge tab.
  const projectKb = (kb.data?.entries ?? []).filter((e) =>
    e.projectIds.includes(projectId),
  );

  // The stage the pipeline grid + inspector are showing: the tapped
  // stage when there is one, otherwise the stage you're in, otherwise
  // the first stage.
  const selectedStage =
    stages.find((s) => s.id === selectedStageId) ??
    stages.find((s) => s.isCurrent) ??
    stages[0];
  const selectedIndex = selectedStage ? stages.indexOf(selectedStage) : -1;
  const nextStage =
    selectedIndex >= 0 && selectedIndex < stages.length - 1
      ? stages[selectedIndex + 1]
      : undefined;

  // The stage expanded in the stack below the grid: the user's pick
  // when there is one, otherwise the current stage (the first stage
  // when none is marked current). A pick that no longer exists - a
  // deleted stage, or one left over from another project - falls back
  // the same way, so a stage is always open until the user collapses
  // them all on purpose.
  const fallbackOpenId =
    stages.find((s) => s.isCurrent)?.id ?? stages[0]?.id ?? null;
  const openId =
    openStageId === undefined
      ? fallbackOpenId
      : openStageId == null
        ? null
        : stages.some((s) => s.id === openStageId)
          ? openStageId
          : fallbackOpenId;

  /** Open a stage in the stack and select it in the grid + inspector
      above, keeping all three in sync. From the grid, also scroll the
      opened stack row into view. */
  const openStage = (id: number, scroll: boolean) => {
    setSelectedStageId(id);
    setOpenStageId(id);
    if (scroll) pendingScrollRef.current = id;
  };

  /** Jump from a stage's "Read for this stage" list to that entry on
      the Knowledge tab: switch tab, expand the entry, scroll to it. */
  const openStageKb = (kbId: number) => {
    changeTab("knowledge");
    setExpandedKb((prev) => new Set(prev).add(kbId));
    pendingKbRef.current = kbId;
  };

  // Stage workflows stay in context; project-wide flows have their own
  // tab so they are not tucked into whichever stage happens to be current.
  const flowsForStage = (stage: Stage) => flows.filter((flow) => flow.stageId === stage.id);

  const copyText = async (text: string): Promise<boolean> => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        // Fallback for webviews without the async clipboard API.
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        ta.remove();
        if (!ok) throw new Error("copy failed");
      }
      return true;
    } catch {
      return false;
    }
  };

  const copyProject = async () => {
    if (await copyText(buildCopyText(detail.data))) {
      setCopyError(null);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } else {
      setCopied(false);
      setCopyError("Copy failed - your browser blocked clipboard access.");
    }
  };

  const copyStageBrief = async () => {
    if (!selectedStage) return;
    const text = buildStageCopyText(
      project.name,
      selectedStage,
      selectedIndex,
      stages.length,
    );
    if (await copyText(text)) {
      setCopyError(null);
      setStageCopied(true);
      window.setTimeout(() => setStageCopied(false), 2000);
    } else {
      setStageCopied(false);
      setCopyError("Copy failed - your browser blocked clipboard access.");
    }
  };

  const copyGovernance = async () => {
    const text = buildGovernanceCopyText(
      project.name,
      project.lockedDecisions,
      project.quirks,
    );
    if (await copyText(text)) {
      setCopyError(null);
      setGovCopied(true);
      window.setTimeout(() => setGovCopied(false), 2000);
    } else {
      setGovCopied(false);
      setCopyError("Copy failed - your browser blocked clipboard access.");
    }
  };

  const submitDecision = (ev: FormEvent) => {
    ev.preventDefault();
    if (!decisionDraft.trim()) {
      setDecisionError("Write the decision first.");
      return;
    }
    setDecisionError(null);
    addDecision.mutate(decisionDraft.trim());
  };

  return (
    <div>
      <button type="button" className={smallGhostBtn} onClick={onBack}>
        ← All projects
      </button>

      {/* Header: title, status stamp and Edit sit together in one row -
          the stamp no longer floats alone at the far edge of a wide
          screen, which made the whole header look stretched. The
          description below runs the full width of the page, as asked. */}
      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="font-display text-2xl font-extrabold tracking-tight text-[var(--text)] sm:text-3xl">
          {project.name}
        </h1>
        {/* The two stamps are quick-change dropdowns: tap a stamp,
            pick the new value and it saves at once through
            updateProject - the same stored fields the cards, board
            and Manage table read, so they all show the new value. */}
        <StatusStamp
          status={project.status}
          disabled={updateProject.isPending}
          onChange={(v) =>
            updateProject.mutate({
              id: projectId,
              status: v as Detail["project"]["status"],
            })
          }
        />
        <OpStatusStamp
          status={project.operationalStatus}
          disabled={updateProject.isPending}
          onChange={(v) =>
            updateProject.mutate({
              id: projectId,
              operationalStatus: v as Detail["project"]["operationalStatus"],
            })
          }
        />
        <span className="flex-1" />
        <span className="inline-flex flex-col items-end gap-1">
          <button
            type="button"
            className={`${smallGhostBtn} gap-1.5`}
            onClick={() => void copyProject()}
            aria-label="Copy the whole project as text"
          >
            {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            {copied ? "Copied" : "Copy"}
          </button>
          {copyError && <span className="text-xs font-medium text-[var(--danger)]">{copyError}</span>}
        </span>
        <button type="button" className={smallGhostBtn} onClick={() => setEditProject(true)}>
          Edit project
        </button>
      </div>
      {project.idea && (
        <p className="mt-3 text-base leading-relaxed text-[var(--text)]">{project.idea}</p>
      )}
      <p className="mt-4 flex flex-wrap items-center gap-1.5">
        <PriorityBadge priority={project.priority} />
        {project.category && (
          <span className="rounded-full bg-[var(--card-cream)] px-2 py-0.5 text-xs font-bold text-[var(--card-cream-ink)]">
            {project.category}
          </span>
        )}
        <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-xs font-semibold text-[var(--dim)]">
          <Clock size={12} aria-hidden="true" />
          Last extracted · {project.lastExtractedAt ? formatDateTimeLabel(project.lastExtractedAt) : "not recorded yet"}
        </span>
        <button
          type="button"
          className="inline-flex min-h-0 items-center rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-xs font-semibold text-[var(--text)]"
          onClick={() => markExtracted.mutate()}
          disabled={markExtracted.isPending}
        >
          {markExtracted.isPending ? "Marking…" : "Mark extracted now"}
        </button>
        {/* Assessment group: complexity, difficulty and MVP time sit on
            the RIGHT side of this same header facts row as their own
            section - pushed right with ml-auto and set apart by a
            divider and a clear gap, not a separate row. Complexity and
            Difficulty badges are coloured by level (blue low, neutral
            medium, orange high, red top - see LevelBadge in ui.tsx);
            MVP time is not a severity, so its badge always stays
            neutral. The target date closes the group, right after MVP
            time: same small-caps label pattern, but its value is a
            highlighted solid accent pill with a Target icon, so it
            does not read as just another label; overdue turns it to
            the danger styling instead. On narrow screens the group
            wraps under the chips, which is fine. Only the values that
            exist are shown; the group hides when all four are empty. */}
        {(project.complexity || project.difficulty || project.mvpTime || project.targetDate) && (
          <span className="ml-auto inline-flex flex-wrap items-center gap-x-4 gap-y-1.5 border-l border-[var(--border)] pl-4">
            {project.complexity && (
              <span className="inline-flex items-center gap-2">
                <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--dim)]">Complexity</span>
                <LevelBadge value={project.complexity} />
              </span>
            )}
            {project.difficulty && (
              <span className="inline-flex items-center gap-2">
                <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--dim)]">Difficulty</span>
                <LevelBadge value={project.difficulty} />
              </span>
            )}
            {project.mvpTime && (
              <span className="inline-flex items-center gap-2">
                <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--dim)]">MVP time</span>
                <span className="inline-flex items-center rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-xs font-bold text-[var(--text)]">
                  {project.mvpTime}
                </span>
              </span>
            )}
            {project.targetDate && (
              <span className="inline-flex items-center gap-2">
                <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--dim)]">Target date</span>
                {isOverdue(project.targetDate) && !isClosedProject(project) ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[var(--danger-border)] bg-[var(--danger-bg)] px-2 py-0.5 text-xs font-bold text-[var(--danger)]">
                    <TriangleAlert size={12} aria-hidden="true" />
                    Overdue · {formatDateLabel(project.targetDate)}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)] px-2 py-0.5 text-xs font-bold text-[var(--accent-ink)]">
                    <Target size={12} aria-hidden="true" />
                    {formatDateLabel(project.targetDate)}
                  </span>
                )}
              </span>
            )}
          </span>
        )}
      </p>
      {project.audience && (
        <p className="mt-2.5 flex items-center gap-2 text-sm">
          <Users size={15} className="shrink-0 text-[var(--dim)]" aria-hidden="true" />
          <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--dim)]">For</span>
          <span className="font-semibold text-[var(--text)]">{project.audience}</span>
        </p>
      )}

      {/* Project sections. The header above stays put; everything
          that used to stack down one long page lives under its tab.
          Gold marks the active tab only - a small accent on the
          neutral base, never a status colour. The Knowledge tab
          renders this project's linked entries in full, in the same
          card design as the Knowledge section. */}
      <div
        className="mt-5 grid grid-cols-3 border-b border-[var(--border)] sm:flex"
        role="tablist"
        aria-label="Project sections"
      >
        {(
          [
            { key: "overview", label: "Overview" },
            {
              key: "stages",
              label: stages.length ? `Stages (${stages.length})` : "Stages",
            },
            {
              key: "features",
              label: features.length
                ? `Features (${featuresDone}/${features.length})`
                : "Features",
            },
            {
              key: "flows",
              label: flows.length ? `Flows (${flows.length})` : "Flows",
            },
            {
              key: "knowledge",
              label: linkedKb.length
                ? `Knowledge (${linkedKb.length})`
                : "Knowledge",
            },
            {
              key: "calls",
              label: decisions.length ? `Calls (${decisions.length})` : "Calls",
            },
            {
              key: "resources",
              label: resourcesAll.length ? `Resources (${resourcesAll.length})` : "Resources",
            },
          ] as { key: DetailTab; label: string }[]
        ).map((t) => (
          <button
            key={t.key}
            type="button"
            id={`project-${projectId}-${t.key}-tab`}
            role="tab"
            aria-selected={tab === t.key}
            tabIndex={tab === t.key ? 0 : -1}
            className={`hq-compact relative min-w-0 px-1 py-2 text-center font-display text-[13px] font-bold tracking-tight whitespace-nowrap sm:flex-1 sm:px-3.5 sm:text-left sm:text-sm ${
              tab === t.key ? "text-[var(--text)]" : "text-[var(--dim)]"
            }`}
            onClick={() => changeTab(t.key)}
            onKeyDown={(event) => {
              const currentIndex = DETAIL_TAB_KEYS.indexOf(t.key);
              let nextIndex = currentIndex;
              if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % DETAIL_TAB_KEYS.length;
              else if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + DETAIL_TAB_KEYS.length) % DETAIL_TAB_KEYS.length;
              else if (event.key === "Home") nextIndex = 0;
              else if (event.key === "End") nextIndex = DETAIL_TAB_KEYS.length - 1;
              else return;
              event.preventDefault();
              const nextTab = DETAIL_TAB_KEYS[nextIndex]!;
              changeTab(nextTab);
              document.getElementById(`project-${projectId}-${nextTab}-tab`)?.focus();
            }}
          >
            {t.label}
            {tab === t.key && (
              <span
                aria-hidden="true"
                className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-[var(--gold-solid)]"
              />
            )}
          </button>
        ))}
      </div>

      <FormError message={actionError} />

      {tab === "overview" && (
        <div role="tabpanel" aria-labelledby={`project-${projectId}-overview-tab`} tabIndex={0}>
      {/* Progress strip, after the reference dashboard: a big mono
          percentage, stages/steps verified counts, the bar labelled
          with the current stage and Copy stage brief
          actions - then the money row (estimated / spent / saved /
          budget) the old at-a-glance card carried. */}
      {(() => {
        const totalCheck = stages.reduce((a, s) => a + s.checklist.length, 0);
        const doneCheck = stages.reduce((a, s) => a + s.checklist.filter((c) => c.done).length, 0);
        const doneStages = stages.filter((s) => s.status === "done").length;
        const parts: number[] = [];
        if (stages.length) parts.push(doneStages / stages.length);
        if (totalCheck) parts.push(doneCheck / totalCheck);
        const pct = parts.length ? Math.round((parts.reduce((a, b) => a + b, 0) / parts.length) * 100) : 0;
        const spent = stages.reduce((a, s) => a + s.spentCost, 0);
        const totalCost = stages.reduce((a, s) => a + s.stageCost, 0);
        // Estimated vs actual for the gear already bought: the estimate
        // of those same items against what was really paid (actual price
        // where recorded, estimate otherwise). Positive = came in under
        // the estimate, negative = over.
        const boughtEstimated = stages.reduce(
          (a, s) =>
            a +
            s.equipment
              .filter((e) => e.bought)
              .reduce((x, e) => x + (e.cost ?? 0) * e.quantity, 0),
          0,
        );
        const anyBought = stages.some((s) => s.equipment.some((e) => e.bought));
        const variance = boughtEstimated - spent;
        const currentStage = stages.find((s) => s.isCurrent);
        const currentIndex = currentStage ? stages.indexOf(currentStage) : -1;
        return (
          <div className="mt-5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5">
            <div className="flex flex-col gap-4 md:flex-row md:items-center">
              <div className="flex items-center gap-4">
                <p className="tnum font-mono text-4xl font-bold tracking-tight text-[var(--teal)]">
                  {pct}%
                </p>
                <div>
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text)]">
                      Project progress
                    </span>
                    {currentStage && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--success-bg)] px-2 py-0.5 text-xs font-bold text-[var(--success)]">
                        <span className="relative flex h-2 w-2">
                          <span aria-hidden="true" className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--success-solid)] opacity-60 motion-reduce:animate-none" />
                          <span aria-hidden="true" className="relative inline-flex h-2 w-2 rounded-full bg-[var(--success-solid)]" />
                        </span>
                        Active: Stage {currentIndex + 1}
                      </span>
                    )}
                  </p>
                  <p className="tnum mt-0.5 text-xs text-[var(--dim)]">
                    {doneStages}/{stages.length} stages done · {doneCheck}/{totalCheck} steps done
                  </p>
                </div>
              </div>
              <div className="min-w-0 flex-1">
                <div className="mb-1.5 flex items-baseline justify-between gap-3 text-xs text-[var(--dim)]">
                  <span className="min-w-0 truncate">
                    {currentStage
                      ? `Stage ${currentIndex + 1}: ${currentStage.title}`
                      : stages.length
                        ? "No current stage set"
                        : "No stages yet"}
                  </span>
                  <span className="shrink-0 font-medium text-[var(--teal)]">
                    {currentStage
                      ? "You are here"
                      : doneStages === stages.length && stages.length > 0
                        ? "All stages done"
                        : "In progress"}
                  </span>
                </div>
                <div
                  className="h-2.5 w-full overflow-hidden rounded-full border border-[var(--border)] bg-[var(--surface-alt)] p-0.5"
                  role="progressbar"
                  aria-valuenow={pct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Project progress"
                >
                  <div
                    className="h-full rounded-full bg-[var(--teal-solid)] transition-all duration-300"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <button
                  type="button"
                  className={`${smallGhostBtn} gap-1.5 border-[var(--teal-solid)] font-semibold text-[var(--teal)]`}
                  disabled={!selectedStage}
                  onClick={() => void copyStageBrief()}
                >
                  {stageCopied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                  {stageCopied ? "Copied" : "Copy stage brief"}
                </button>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 border-t border-[var(--border)] pt-4 text-center sm:grid-cols-4">
              <div><p className="tnum text-sm font-bold text-[var(--text)]">{money(totalCost)}</p><p className="mt-0.5 text-xs text-[var(--dim)]">Estimated gear budget</p></div>
              <div><p className="tnum text-sm font-bold text-[var(--text)]">{money(spent)}</p><p className="mt-0.5 text-xs text-[var(--dim)]">Actual spent</p></div>
              <div>
                <p className={`tnum text-sm font-bold ${!anyBought ? "text-[var(--text)]" : variance >= 0 ? "text-[var(--success)]" : "text-[var(--danger)]"}`}>
                  {!anyBought ? "-" : variance >= 0 ? `Saved ${money(variance)}` : `Over by ${money(-variance)}`}
                </p>
                <p className="mt-0.5 text-xs text-[var(--dim)]">Difference on bought gear</p>
              </div>
              <div><p className="tnum text-sm font-bold text-[var(--text)]">{project.budget != null ? money(project.budget) : "-"}</p><p className="mt-0.5 text-xs text-[var(--dim)]">Project budget</p></div>
            </div>
            {project.budget != null && project.budget > 0 && (
              <div className="mt-3"><ProgressBar percent={Math.round((spent / project.budget) * 100)} label="Budget used" /></div>
            )}
          </div>
        );
      })()}

      {/* Why / Success / Risks panels: always dark like the project
          cards, with the reference image's heading colours (amber Why,
          mint Success, salmon Risks) and roomier padding. Same fonts
          and sizes as before - only colour and spacing changed. Risks
          render one stored line per row, sorted by level (HIGH first,
          then MED, then LOW, unset last), hairline-separated, each with
          a coloured severity chip
          (HIGH red, MED orange, LOW blue) parsed from a marker at the
          start of the line; a short "Label:" lead-in is bolded in
          white, the rest of the line stays soft. */}
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
          {project.why && (
            <div className="rounded-[var(--radius)] border border-[var(--card-border)] bg-[var(--card-bg)] p-5">
              <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[var(--note-amber)]"><Info size={16} strokeWidth={2.5} aria-hidden="true" /> Why this project</p>
              <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-[var(--card-text)]">{project.why}</p>
            </div>
          )}
          {project.successCriteria && (
            <div className="rounded-[var(--radius)] border border-[var(--card-border)] bg-[var(--card-bg)] p-5">
              <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[var(--note-mint)]"><CircleCheck size={16} strokeWidth={2.5} aria-hidden="true" /> What success looks like</p>
              <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-[var(--card-text)]">{project.successCriteria}</p>
            </div>
          )}
          <div className="rounded-[var(--radius)] border border-[var(--card-border)] bg-[var(--card-bg)] p-5 sm:col-span-2">
            <div className="flex items-start justify-between gap-3">
              <p className="flex items-center gap-2 pt-1 text-xs font-bold uppercase tracking-wide text-[var(--note-salmon)]"><TriangleAlert size={16} strokeWidth={2.5} aria-hidden="true" /> Risks &amp; open questions</p>
              <button
                type="button"
                className="hq-compact inline-flex shrink-0 items-center rounded-md border border-[var(--card-chip-border)] px-2.5 text-xs font-semibold text-[var(--card-soft)] disabled:opacity-50"
                disabled={updateProject.isPending}
                onClick={() => {
                  if (!riskAdding) {
                    setRiskAdding(true);
                    setRiskDraft("");
                  }
                }}
              >
                <Plus size={14} aria-hidden="true" /> Add
              </button>
            </div>
            <p className="mt-1.5 text-xs text-[var(--card-dim)]">Sorted by level, highest first. Tap a label to set or change a risk&apos;s level: HIGH, MED or LOW.</p>
            {project.risks.split("\n").filter((l) => l.trim()).length === 0 && !riskAdding && (
              <p className="py-3 text-sm text-[var(--card-dim)]">No risks yet. Add the first one with the Add button.</p>
            )}
            <div className="mt-2 divide-y divide-[var(--card-border)]">
              {riskAdding && (
                <div className="py-3">
                  <div className="flex gap-2">
                    <input
                      className={inputCls}
                      value={riskDraft}
                      maxLength={300}
                      autoFocus
                      placeholder="Describe the risk or open question"
                      aria-label="New risk text"
                      onChange={(e) => setRiskDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") saveRiskAdd();
                        if (e.key === "Escape") setRiskAdding(false);
                      }}
                    />
                    <button type="button" className="hq-compact inline-flex shrink-0 items-center rounded-md border border-[var(--card-chip-border)] px-2.5 text-xs font-semibold text-[var(--card-soft)] disabled:opacity-50" disabled={updateProject.isPending || !riskDraft.trim()} onClick={saveRiskAdd}>
                      Save
                    </button>
                    <button type="button" className="hq-compact inline-flex shrink-0 items-center rounded-md border border-[var(--card-chip-border)] px-2.5 text-xs font-semibold text-[var(--card-soft)]" onClick={() => setRiskAdding(false)}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}
              {project.risks
                .split("\n")
                .map((l) => l.trim())
                .filter(Boolean)
                .map((rawLine, lineIndex) => ({ rawLine, lineIndex }))
                .sort(
                  (a, b) =>
                    RISK_SEVERITY_RANK[parseRiskLine(a.rawLine).severity ?? "none"] -
                    RISK_SEVERITY_RANK[parseRiskLine(b.rawLine).severity ?? "none"],
                )
                .map(({ rawLine, lineIndex: i }) => {
                  const { severity, text } = parseRiskLine(rawLine);
                  const m = text.match(/^([^:]{1,40}:)\s*(.*)$/s);
                  const meta = severity ? RISK_SEVERITY_META[severity] : null;
                  const next = RISK_SEVERITY_CYCLE[severity ?? "none"];
                  if (editingRisk === i) {
                    return (
                      <div key={i} className="py-3">
                        <div className="flex gap-2">
                          <input
                            className={inputCls}
                            value={riskEditText}
                            maxLength={300}
                            autoFocus
                            aria-label="Edit risk text"
                            onChange={(e) => setRiskEditText(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") saveRiskEdit(i);
                              if (e.key === "Escape") setEditingRisk(null);
                            }}
                          />
                          <button type="button" className="hq-compact inline-flex shrink-0 items-center rounded-md border border-[var(--card-chip-border)] px-2.5 text-xs font-semibold text-[var(--card-soft)] disabled:opacity-50" disabled={updateProject.isPending || !riskEditText.trim()} onClick={() => saveRiskEdit(i)}>
                            Save
                          </button>
                          <button type="button" className="hq-compact inline-flex shrink-0 items-center rounded-md border border-[var(--card-chip-border)] px-2.5 text-xs font-semibold text-[var(--card-soft)]" onClick={() => setEditingRisk(null)}>
                            Cancel
                          </button>
                        </div>
                      </div>
                    );
                  }
                  return (
                    <div key={i} className="flex items-start gap-2.5 py-3 text-sm leading-relaxed text-[var(--card-soft)]">
                      <span className="shrink-0">
                        <button
                          type="button"
                          disabled={updateProject.isPending}
                          onClick={() =>
                            updateProject.mutate({
                              id: projectId,
                              risks: withRiskSeverity(project.risks, i, next),
                            })
                          }
                          aria-label={
                            severity
                              ? `Risk level: ${meta?.label}. Tap to change the level.`
                              : "Risk level not set. Tap to set the level."
                          }
                          title={severity ? `Level ${meta?.label} - tap to change` : "Tap to set the level"}
                          className="hq-inline inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 align-middle text-[11px] font-bold tracking-wide disabled:opacity-50"
                          style={
                            meta
                              ? { backgroundColor: meta.bg, color: meta.color, borderColor: meta.border }
                              : { borderStyle: "dashed", borderColor: "var(--card-chip-border)", color: "var(--card-dim)" }
                          }
                        >
                          {meta ? meta.label : "SET LEVEL"}
                        </button>
                      </span>
                      <p className="min-w-0 flex-1">
                        {m ? (
                          <>
                            <span className="font-bold text-[var(--card-text)]">{m[1]}</span> {m[2]}
                          </>
                        ) : (
                          text
                        )}
                      </p>
                      <span className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          className={compactIconBtn}
                          aria-label={`Edit risk: ${text}`}
                          disabled={updateProject.isPending}
                          onClick={() => {
                            setEditingRisk(i);
                            setRiskEditText(text);
                          }}
                        >
                          <Pencil size={13} aria-hidden="true" />
                        </button>
                        <ConfirmDeleteIcon
                          label={`Delete risk: ${text}`}
                          pending={updateProject.isPending}
                          compact
                          onConfirm={() =>
                            updateProject.mutate({
                              id: projectId,
                              risks: withoutRiskLine(project.risks, i),
                            })
                          }
                        />
                      </span>
                    </div>
                  );
                })}
            </div>
          </div>
      </div>

      {/* Locked Decisions & Quirk Log: the governance panel under the
          Risks panel, same always-dark card family. Critical quirks
          (lines starting with "CRITICAL") surface first as red
          callouts; locked decisions and the remaining quirks follow
          as hairline-separated rows with bold "Label:" lead-ins.
          The Copy button copies just this panel as plain text. */}
      {govAdding && (
        <Sheet title="Add to Locked Decisions & Quirk Log" onClose={() => setGovAdding(false)}>
          <div className="grid gap-4">
            <div>
              <span className="mb-1 block text-xs font-semibold text-[var(--dim)]">Section</span>
              <span className="inline-flex gap-1 rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5" role="group" aria-label="Section">
                {(
                  [
                    ["locked", "Locked decisions"],
                    ["quirk", "Quirk log"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={govSection === value}
                    className={`hq-compact rounded-full px-3.5 py-1 text-[13px] font-semibold whitespace-nowrap ${govSection === value ? "bg-[var(--text)] text-[var(--bg)]" : "text-[var(--dim)]"}`}
                    onClick={() => setGovSection(value)}
                  >
                    {label}
                  </button>
                ))}
              </span>
            </div>
            <div>
              <label className={labelCls} htmlFor="gov-new-entry">Entry</label>
              <p className="mb-1 text-xs text-[var(--dim)]">
                {govSection === "locked"
                  ? "Start with a short label and a colon (e.g. \"Stack: ...\") to bold the label."
                  : "Start with CRITICAL to surface it as a red warning at the top of the panel."}
              </p>
              <textarea
                id="gov-new-entry"
                className={inputCls}
                rows={3}
                value={govDraft}
                maxLength={300}
                autoFocus
                placeholder={govSection === "locked" ? "A settled call that must not be re-opened" : "A workaround or gotcha"}
                onChange={(e) => setGovDraft(e.target.value)}
              />
            </div>
            {updateProject.isError && (
              <p className="text-sm text-[var(--danger)]">Could not save. Try again.</p>
            )}
            <div className="flex gap-2">
              <button type="button" className={primaryBtn} disabled={updateProject.isPending || !govDraft.trim()} onClick={saveGovAdd}>
                Add entry
              </button>
              <button type="button" className={ghostBtn} onClick={() => setGovAdding(false)}>
                Cancel
              </button>
            </div>
          </div>
        </Sheet>
      )}
      {(() => {
        const lockedRows = governanceLines(project.lockedDecisions).map((line, idx) => ({ line, idx }));
        const quirkRows = governanceLines(project.quirks).map((line, idx) => ({ line, idx }));
        const critical = quirkRows.filter((r) => isCriticalQuirk(r.line));
        const restQuirks = quirkRows.filter((r) => !isCriticalQuirk(r.line));
        const panelBtn = "hq-compact inline-flex shrink-0 items-center rounded-md border border-[var(--card-chip-border)] px-2.5 text-xs font-semibold text-[var(--card-soft)] disabled:opacity-50";
        const renderEditor = () => (
          <div className="flex gap-2">
            <input
              className={inputCls}
              value={govEditText}
              maxLength={300}
              autoFocus
              aria-label="Edit entry text"
              onChange={(e) => setGovEditText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") saveGovEdit();
                if (e.key === "Escape") setEditingGov(null);
              }}
            />
            <button type="button" className={panelBtn} disabled={updateProject.isPending || !govEditText.trim()} onClick={saveGovEdit}>
              Save
            </button>
            <button type="button" className={panelBtn} onClick={() => setEditingGov(null)}>
              Cancel
            </button>
          </div>
        );
        const renderButtons = (field: GovField, idx: number, line: string) => (
          <span className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              className={compactIconBtn}
              aria-label={`Edit entry: ${line}`}
              disabled={updateProject.isPending}
              onClick={() => {
                setEditingGov({ field, index: idx });
                setGovEditText(line);
              }}
            >
              <Pencil size={13} aria-hidden="true" />
            </button>
            <ConfirmDeleteIcon
              label={`Delete entry: ${line}`}
              pending={updateProject.isPending}
              compact
              onConfirm={() => deleteGovLine(field, idx)}
            />
          </span>
        );
        const renderRow = (field: GovField, { line, idx }: { line: string; idx: number }) => {
          if (editingGov?.field === field && editingGov.index === idx) {
            return (
              <div key={`${field}-${idx}`} className="py-3">
                {renderEditor()}
              </div>
            );
          }
          const m = line.match(/^([^:]{1,40}:)\s*(.*)$/s);
          return (
            <div key={`${field}-${idx}`} className="flex items-start gap-2.5 py-3 text-sm leading-relaxed text-[var(--card-soft)]">
              <p className="min-w-0 flex-1">
                {m ? (
                  <>
                    <span className="font-bold text-[var(--card-text)]">{m[1]}</span> {m[2]}
                  </>
                ) : (
                  line
                )}
              </p>
              {renderButtons(field, idx, line)}
            </div>
          );
        };
        return (
          <div className="mt-4 rounded-[var(--radius)] border border-[var(--card-border)] bg-[var(--card-bg)] p-5">
            <div className="flex items-start justify-between gap-3">
              <p className="flex items-center gap-2 pt-1 text-xs font-bold uppercase tracking-wide text-[var(--gold-solid)]">
                <Lock size={16} strokeWidth={2.5} aria-hidden="true" /> Locked Decisions &amp; Quirk Log
              </p>
              <span className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  className={panelBtn}
                  disabled={updateProject.isPending}
                  onClick={() => {
                    if (!govAdding) {
                      setGovSection("locked");
                      setGovDraft("");
                      setGovAdding(true);
                    }
                  }}
                >
                  <Plus size={14} aria-hidden="true" /> Add
                </button>
                <button
                  type="button"
                  className={panelBtn}
                  onClick={() => void copyGovernance()}
                  aria-label="Copy locked decisions and quirk log"
                >
                  {govCopied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                  {govCopied ? "Copied" : "Copy"}
                </button>
              </span>
            </div>
            {lockedRows.length === 0 && quirkRows.length === 0 && (
              <p className="py-3 text-sm text-[var(--card-dim)]">Nothing logged yet. Add the first entry with the Add button.</p>
            )}
            {critical.length > 0 && (
              <div className="mt-3 space-y-2">
                {critical.map(({ line, idx }) => {
                  const body = line.replace(/^critical\s*(quirk)?\s*:?\s*/i, "");
                  const editing = editingGov?.field === "quirk" && editingGov.index === idx;
                  return (
                    <div
                      key={`crit-${idx}`}
                      className="rounded-md border p-3"
                      style={{
                        backgroundColor: "color-mix(in srgb, #ee5253 12%, var(--card-bg))",
                        borderColor: "color-mix(in srgb, #ee5253 50%, var(--card-bg))",
                      }}
                    >
                      {editing ? (
                        renderEditor()
                      ) : (
                        <>
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-xs font-bold uppercase tracking-wide text-[var(--danger)]">
                              Critical quirk
                            </p>
                            {renderButtons("quirk", idx, line)}
                          </div>
                          <p className="mt-1 text-sm leading-relaxed text-[var(--card-text)]">{body || line}</p>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            {lockedRows.length > 0 && (
              <div
                className="relative mt-4 overflow-hidden rounded-md"
                style={{ backgroundColor: "color-mix(in srgb, #006fee 10%, var(--card-bg))" }}
              >
                <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1" style={{ backgroundColor: "#006fee" }} />
                <div className="px-4 py-3">
                  <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-[var(--buy)]">
                    <Lock size={12} strokeWidth={2.5} aria-hidden="true" /> Locked decisions
                  </p>
                  <div className="divide-y divide-[color-mix(in_srgb,#006fee_32%,transparent)]">
                    {lockedRows.map((r) => renderRow("locked", r))}
                  </div>
                </div>
              </div>
            )}
            {restQuirks.length > 0 && (
              <div
                className="relative mt-4 overflow-hidden rounded-md"
                style={{ backgroundColor: "color-mix(in srgb, #ff9f43 10%, var(--card-bg))" }}
              >
                <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1" style={{ backgroundColor: "#ff9f43" }} />
                <div className="px-4 py-3">
                  <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-[var(--note-amber)]">
                    <Wrench size={12} strokeWidth={2.5} aria-hidden="true" /> Quirk log
                  </p>
                  <div className="divide-y divide-[color-mix(in_srgb,#ff9f43_32%,transparent)]">
                    {restQuirks.map((r) => renderRow("quirk", r))}
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* Next action - the one thing to do next, always visible */}
      <div className="mt-4 rounded-[var(--radius)] border-l-4 border-[var(--text)] bg-[var(--surface)] p-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">
          Next action
        </p>
        {editingNext ? (
          <form
            className="mt-2 flex gap-2"
            onSubmit={(ev) => {
              ev.preventDefault();
              updateProject.mutate({ id: projectId, nextAction: nextDraft });
            }}
          >
            <input
              className={inputCls}
              {...FIELDS.updateProject.nextAction}
              aria-label="Next action"
              value={nextDraft}
              onChange={(e) => setNextDraft(e.target.value)}
            />
            <button type="submit" className={primaryBtn} disabled={updateProject.isPending}>
              Save
            </button>
          </form>
        ) : (
          <div className="mt-1 flex items-start justify-between gap-3">
            <p className="text-base font-medium text-[var(--text)]">
              {project.nextAction || "Not set yet - what's the one next step?"}
            </p>
            <button
              type="button"
              className={smallGhostBtn}
              onClick={() => {
                setNextDraft(project.nextAction);
                setEditingNext(true);
              }}
            >
              Edit
            </button>
          </div>
        )}
      </div>

      {/* Blocked / waiting on - visible whenever set, one tap to clear */}
      {(project.blockedBy || editingBlocked) && (
        <div className="mt-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-alt)] p-3">
          <p className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-[var(--text)]">
            <Pause size={13} strokeWidth={2.5} aria-hidden="true" /> Blocked / waiting on
          </p>
          {editingBlocked ? (
            <form
              className="mt-2 flex gap-2"
              onSubmit={(ev) => {
                ev.preventDefault();
                updateProject.mutate({ id: projectId, blockedBy: blockedDraft });
              }}
            >
              <input
                className={inputCls}
                {...FIELDS.updateProject.blockedBy}
                aria-label="Blocked by / waiting on"
                placeholder="What's it waiting on? Leave blank to clear."
                value={blockedDraft}
                onChange={(e) => setBlockedDraft(e.target.value)}
              />
              <button type="submit" className={primaryBtn} disabled={updateProject.isPending}>
                Save
              </button>
            </form>
          ) : (
            <div className="mt-1 flex items-start justify-between gap-3">
              <p className="text-base font-medium text-[var(--text)]">{project.blockedBy}</p>
              <span className="flex shrink-0 gap-2">
                <button
                  type="button"
                  className={smallGhostBtn}
                  onClick={() => {
                    setBlockedDraft(project.blockedBy);
                    setEditingBlocked(true);
                  }}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className={smallGhostBtn}
                  onClick={() => updateProject.mutate({ id: projectId, blockedBy: "" })}
                >
                  Clear
                </button>
              </span>
            </div>
          )}
        </div>
      )}
      {!project.blockedBy && !editingBlocked && (
        <button
          type="button"
          className={`${smallGhostBtn} mt-2`}
          onClick={() => {
            setBlockedDraft("");
            setEditingBlocked(true);
          }}
        >
          <Pause size={13} strokeWidth={2.5} aria-hidden="true" /> Mark as blocked / waiting on…
        </button>
      )}

        </div>
      )}

      {tab === "stages" && (
        <div role="tabpanel" aria-labelledby={`project-${projectId}-stages-tab`} tabIndex={0}>
      {/* Roadmap - the pipeline layout from the reference dashboard:
          a stage grid (tick the box to mark a stage done, tap a card
          to inspect it) beside a stage inspector, with the selected
          stage's full working detail in a panel underneath. */}
      <SectionTitle
        right={
          <button type="button" className={smallGhostBtn} onClick={() => setStageForm({})}>
            + Add stage
          </button>
        }
      >
        Roadmap - stages
      </SectionTitle>

      {stages.length === 0 && (
        <p className="rounded-[var(--radius)] border border-dashed border-[var(--border)] p-4 text-sm text-[var(--dim)]">
          No stages yet. Break the project into stages - what to do at each one, how, what
          not to do, and the gear for that stage only.
        </p>
      )}

      {stages.length > 0 && selectedStage && (
        <>
          <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-12">
            {/* Stage grid */}
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5 xl:col-span-8">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
                <p className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-[var(--teal-solid)]" aria-hidden="true" />
                  <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text)]">
                    {stages.length} sequential stages
                  </span>
                  <span className="rounded-full border border-[var(--warning-border)] bg-[var(--warning-bg)] px-2 py-0.5 text-[10px] font-semibold text-[var(--warning)]">
                    In order - do not skip
                  </span>
                </p>
                <span className="text-xs text-[var(--dim)]">
                  Tick the box to mark done · Tap a card to open its stage below
                </span>
              </div>
              <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {stages.map((s, idx) => {
                  const isSel = s.id === selectedStage.id;
                  const sDone = s.checklist.filter((c) => c.done).length;
                  const sPct =
                    s.checklist.length > 0
                      ? Math.round((sDone / s.checklist.length) * 100)
                      : s.status === "done"
                        ? 100
                        : null;
                  const deliverable =
                    s.outcome.trim().split("\n")[0] ||
                    s.whatToDo.trim().split("\n")[0] ||
                    "";
                  return (
                    <div
                      key={s.id}
                      className={`pipeline-card flex items-start gap-2.5 rounded-xl border bg-[var(--surface-alt)] p-2.5 ${
                        isSel
                          ? "is-selected"
                          : s.status === "done"
                            ? "border-[var(--success-border)]"
                            : "border-[var(--border)]"
                      }`}
                    >
                      <button
                        type="button"
                        aria-label={
                          s.status === "done"
                            ? `Reopen stage ${idx + 1}: ${s.title}`
                            : `Mark stage ${idx + 1} done: ${s.title}`
                        }
                        aria-pressed={s.status === "done"}
                        className={`hq-compact mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border ${
                          s.status === "done"
                            ? "border-[var(--teal-solid)] bg-[var(--teal-solid)] text-white"
                            : "border-[var(--dim)] bg-[var(--surface)]"
                        }`}
                        onClick={() =>
                          updateStageStatus.mutate({
                            id: s.id,
                            status: s.status === "done" ? "not_started" : "done",
                          })
                        }
                      >
                        {s.status === "done" && (
                          <Check size={13} strokeWidth={3.5} aria-hidden="true" />
                        )}
                      </button>
                      <button
                        type="button"
                        aria-label={`Inspect stage ${idx + 1}: ${s.title}`}
                        aria-pressed={isSel}
                        className="hq-inline min-w-0 flex-1 text-left"
                        onClick={() => openStage(s.id, true)}
                      >
                        <span className="flex items-center justify-between gap-1">
                          <span
                            className={`truncate text-xs font-semibold ${
                              s.status === "done"
                                ? "text-[var(--dim)] line-through"
                                : "text-[var(--text)]"
                            }`}
                          >
                            {idx + 1}. {s.title}
                          </span>
                          {s.status === "done" ? (
                            <span className="shrink-0 rounded border border-[var(--success-border)] bg-[var(--success-bg)] px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-[var(--success)]">
                              Done
                            </span>
                          ) : s.isCurrent ? (
                            <span className="shrink-0 rounded border border-[var(--success-border)] bg-[var(--success-bg)] px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-[var(--success)]">
                              Current
                            </span>
                          ) : (
                            <span className="tnum shrink-0 font-mono text-[10px] text-[var(--dim)]">
                              #{String(idx + 1).padStart(2, "0")}
                            </span>
                          )}
                        </span>
                        {deliverable && (
                          <span className="mt-0.5 block truncate text-xs text-[var(--dim)]">
                            {deliverable}
                          </span>
                        )}
                        <span className="tnum mt-1 block text-[11px] text-[var(--dim)]">
                          {s.checklist.length > 0 && (
                            <>
                              {sDone}/{s.checklist.length} steps · {sPct}%
                              {s.equipment.length > 0 ? " · " : ""}
                            </>
                          )}
                          {s.equipment.length > 0 && <>Est {money(s.stageCost)}</>}
                        </span>
                        {sPct !== null && (
                          <span className="mt-1.5 flex items-center gap-2">
                            <span
                              className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--border)]"
                              aria-hidden="true"
                            >
                              <span
                                className="block h-full rounded-full bg-[var(--success-solid)]"
                                style={{ width: `${sPct}%` }}
                              />
                            </span>
                            <span className="tnum text-[11px] font-semibold text-[var(--dim)]">
                              {sPct}%
                            </span>
                          </span>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Stage inspector */}
            <aside
              key={selectedStage.id}
              className="inspector-in rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5 xl:col-span-4"
              aria-label={`Stage ${selectedIndex + 1} inspector`}
            >
              <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--teal-solid)] bg-[var(--teal-bg)] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[var(--teal)]">
                  Stage {selectedIndex + 1} of {stages.length}
                </span>
                <span className="font-mono text-xs text-[var(--dim)]">Stage inspector</span>
              </div>
              <h3 className="mt-3 font-display text-lg font-extrabold leading-snug tracking-tight text-[var(--text)]">
                {selectedStage.title}
              </h3>
              <p className="mt-0.5 text-xs font-medium text-[var(--teal)]">
                {selectedStage.isCurrent
                  ? "Current stage"
                  : STAGE_STATUS_LABEL[selectedStage.status]}
                {selectedStage.durationLabel && <> · {selectedStage.durationLabel}</>}
                {selectedStage.targetDate && (
                  <> · Target {formatDateLabel(selectedStage.targetDate)}</>
                )}
              </p>
              {selectedStage.outcome && (
                <div className="mt-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--dim)]">
                    Deliverable - done when
                  </p>
                  <div className="mt-1">
                    <StructuredText text={selectedStage.outcome} />
                  </div>
                </div>
              )}
              <div className="mt-4 grid grid-cols-2 gap-2.5">
                <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-alt)] p-2.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--dim)]">
                    Steps
                  </p>
                  {selectedStage.checklist.length > 0 ? (
                    <>
                      <p className="tnum mt-1 text-xs text-[var(--text)]">
                        {selectedStage.checklist.filter((c) => c.done).length}/
                        {selectedStage.checklist.length} done ·{" "}
                        {Math.round(
                          (selectedStage.checklist.filter((c) => c.done).length /
                            selectedStage.checklist.length) *
                            100,
                        )}
                        %
                      </p>
                      <span
                        className="mt-1.5 block h-1.5 w-full overflow-hidden rounded-full bg-[var(--border)]"
                        role="progressbar"
                        aria-valuenow={Math.round(
                          (selectedStage.checklist.filter((c) => c.done).length /
                            selectedStage.checklist.length) *
                            100,
                        )}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-label="Stage steps progress"
                      >
                        <span
                          className="block h-full rounded-full bg-[var(--success-solid)]"
                          style={{
                            width: `${Math.round(
                              (selectedStage.checklist.filter((c) => c.done).length /
                                selectedStage.checklist.length) *
                                100,
                            )}%`,
                          }}
                        />
                      </span>
                    </>
                  ) : (
                    <p className="mt-1 text-xs text-[var(--dim)]">No steps yet</p>
                  )}
                </div>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-alt)] p-2.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--dim)]">
                    Gear
                  </p>
                  {selectedStage.equipment.length > 0 ? (
                    <p className="tnum mt-1 text-xs leading-relaxed text-[var(--text)]">
                      Est {money(selectedStage.stageCost)}
                      <br />
                      Spent {money(selectedStage.spentCost)}
                    </p>
                  ) : (
                    <p className="mt-1 text-xs text-[var(--dim)]">No gear for this stage</p>
                  )}
                </div>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                {selectedStage.status !== "done" ? (
                  <button
                    type="button"
                    className={smallGhostBtn}
                    onClick={() =>
                      updateStageStatus.mutate({ id: selectedStage.id, status: "done" })
                    }
                  >
                    Mark done
                  </button>
                ) : (
                  <button
                    type="button"
                    className={smallGhostBtn}
                    onClick={() =>
                      updateStageStatus.mutate({ id: selectedStage.id, status: "not_started" })
                    }
                  >
                    Reopen
                  </button>
                )}
                {selectedStage.status !== "current" && !selectedStage.isCurrent && (
                  <button
                    type="button"
                    className={smallGhostBtn}
                    onClick={() =>
                      updateStageStatus.mutate({ id: selectedStage.id, status: "current" })
                    }
                  >
                    Make current
                  </button>
                )}
              </div>
              <ReadForThisStage
                stage={selectedStage}
                linkedKb={linkedKb}
                onOpen={openStageKb}
                compact
              />
              <ResourcesForThisStage
                stage={selectedStage}
                resources={resourcesAll}
                onAttach={() => setAttachStage(selectedStage)}
                onPreview={setPreviewResource}
                compact
              />
              <div className="mt-5 border-t border-[var(--border)] pt-4">
                <div className="rounded-xl border border-[var(--warning-border)] bg-[var(--warning-bg)] p-3">
                  <p className="text-xs font-semibold text-[var(--warning)]">
                    {nextStage ? "Up next" : "Final stage"}
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed text-[var(--text)]">
                    {nextStage
                      ? `Stage ${selectedIndex + 2} - ${nextStage.title}. It follows this one in order; the full working detail for the selected stage is in the stage stack below.`
                      : "This is the last stage in the roadmap. Its full working detail is in the stage stack below."}
                  </p>
                </div>
              </div>
            </aside>
          </div>

          {/* Stage stack - every stage stays on the page in order:
              the stages before and after the open one sit collapsed
              as slim rows above and below it, and only the open stage
              shows its full working detail. The current stage starts
              open. Tapping a collapsed row opens it here; tapping a
              card in the sequential grid above opens its stage here
              and scrolls down to it. */}
          <div className="mt-4 space-y-3">
            {stages.map((stage, index) => {
              const isOpen = stage.id === openId;
              const stepsDone = stage.checklist.filter((c) => c.done).length;
              const stepsPct =
                stage.checklist.length > 0
                  ? Math.round((stepsDone / stage.checklist.length) * 100)
                  : stage.status === "done"
                    ? 100
                    : null;
              const workflowGuide = parseProjectWorkflow(stage);
              const deliverable =
                stage.outcome.trim().split("\n")[0] ||
                stage.whatToDo.trim().split("\n")[0] ||
                "";
              return (
                <div
                  key={stage.id}
                  id={`stage-stack-${stage.id}`}
                  className="flex scroll-mt-24 items-stretch gap-2"
                >
                  <div className="flex shrink-0 flex-col items-center justify-center gap-1">
                    <button
                      type="button"
                      className={smallGhostBtn}
                      data-move-arrow="up"
                      aria-label={`Move ${stage.title} up`}
                      disabled={index === 0}
                      onClick={() => {
                        pendingFollowRef.current = {
                          stageId: stage.id,
                          direction: "up",
                          order: stages.map((s) => s.id).join(","),
                        };
                        moveStage.mutate({ id: stage.id, direction: "up" });
                      }}
                    >
                      <ArrowUp size={14} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className={smallGhostBtn}
                      data-move-arrow="down"
                      aria-label={`Move ${stage.title} down`}
                      disabled={index === stages.length - 1}
                      onClick={() => {
                        pendingFollowRef.current = {
                          stageId: stage.id,
                          direction: "down",
                          order: stages.map((s) => s.id).join(","),
                        };
                        moveStage.mutate({ id: stage.id, direction: "down" });
                      }}
                    >
                      <ArrowDown size={14} aria-hidden="true" />
                    </button>
                  </div>
                  <section
                  aria-label={`Stage ${index + 1} detail: ${stage.title}`}
                  className={`min-w-0 flex-1 overflow-hidden rounded-2xl border bg-[var(--surface)] ${
                    stage.isCurrent
                      ? "border-[var(--success-border)] shadow-[0_0_0_1px_var(--success-border)]"
                      : "border-[var(--border)]"
                  }`}
                >
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-label={`${isOpen ? "Collapse" : "Expand"} stage ${index + 1}: ${stage.title}`}
                    className={`flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-left sm:px-5 ${
                      isOpen ? "border-b border-[var(--border)]" : ""
                    }`}
                    onClick={() => {
                      if (isOpen) {
                        setOpenStageId(null);
                      } else {
                        openStage(stage.id, true);
                      }
                    }}
                  >
                    <span
                      aria-hidden="true"
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 font-display text-sm font-extrabold ${
                        stage.status === "done" || stage.isCurrent
                          ? "border-[var(--success-solid)] bg-[var(--success-solid)] text-[var(--success-solid-ink)]"
                          : "border-[var(--border)] bg-[var(--surface-alt)] text-[var(--dim)]"
                      }`}
                    >
                      {stage.status === "done" ? (
                        <Check size={16} strokeWidth={3} aria-hidden="true" />
                      ) : (
                        index + 1
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-bold uppercase tracking-wider text-[var(--dim)]">
                        Stage {index + 1} of {stages.length}
                        {isOpen ? " - working detail" : ""}
                      </span>
                      <span className="block font-display text-sm font-bold leading-snug tracking-tight text-[var(--text)]">
                        {stage.title}
                      </span>
                      {!isOpen && deliverable && (
                        <span className="mt-0.5 block truncate text-sm text-[var(--dim)]">
                          {deliverable}
                        </span>
                      )}
                      {((!isOpen &&
                        (stage.checklist.length > 0 || stage.equipment.length > 0)) ||
                        stage.targetDate) && (
                        <span className="tnum mt-0.5 block text-xs text-[var(--dim)]">
                          {!isOpen && stage.checklist.length > 0 && (
                            <>
                              {stepsDone}/{stage.checklist.length} steps · {stepsPct}%
                              {stage.equipment.length > 0 ? " · " : ""}
                            </>
                          )}
                          {!isOpen && stage.equipment.length > 0 && (
                            <>Est {money(stage.stageCost)}</>
                          )}
                          {stage.targetDate && (
                            <>
                              {!isOpen &&
                              (stage.checklist.length > 0 || stage.equipment.length > 0)
                                ? " · "
                                : ""}
                              <span
                                className={`inline-flex items-center gap-1 ${
                                  isOverdue(stage.targetDate) && stage.status !== "done"
                                    ? "font-semibold text-[var(--danger)]"
                                    : ""
                                }`}
                              >
                                {isOverdue(stage.targetDate) && stage.status !== "done" ? (
                                  <TriangleAlert size={12} aria-hidden="true" />
                                ) : (
                                  <Target size={12} aria-hidden="true" />
                                )}
                                {formatDateLabel(stage.targetDate)}
                              </span>
                            </>
                          )}
                        </span>
                      )}
                      {stepsPct !== null && (
                        <span className="mt-1.5 flex max-w-md items-center gap-2">
                          <span
                            className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--border)]"
                            aria-hidden="true"
                          >
                            <span
                              className="block h-full rounded-full bg-[var(--success-solid)]"
                              style={{ width: `${stepsPct}%` }}
                            />
                          </span>
                          <span className="tnum text-[11px] font-semibold text-[var(--dim)]">
                            {stepsPct}%
                          </span>
                        </span>
                      )}
                    </span>
                    {!isOpen && stage.status === "done" && (
                      <span className="shrink-0 rounded border border-[var(--success-border)] bg-[var(--success-bg)] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[var(--success)]">
                        Done
                      </span>
                    )}
                    {stage.isCurrent && (
                      <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--buy-bg)] px-2 py-0.5 text-xs font-bold text-[var(--buy)]">
                        <span className="relative flex h-2 w-2">
                          <span aria-hidden="true" className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--buy-solid)] opacity-60 motion-reduce:animate-none" />
                          <span aria-hidden="true" className="relative inline-flex h-2 w-2 rounded-full bg-[var(--buy-solid)]" />
                        </span>
                        You are here
                      </span>
                    )}
                    {isOpen ? (
                      <ChevronDown size={18} className="shrink-0 text-[var(--dim)]" aria-hidden="true" />
                    ) : (
                      <ChevronRight size={18} className="shrink-0 text-[var(--dim)]" aria-hidden="true" />
                    )}
                  </button>
                  {isOpen && (
                    <div className="stage-body-in px-4 pb-5 pt-4 sm:px-5">
              <ProjectWorkflowDashboard
                key={stage.id}
                guide={workflowGuide}
                stageId={stage.id}
                onEditStage={() => setStageForm({ stage })}
                stageDone={stage.status === "done"}
                checklist={stage.checklist}
                linkedKb={linkedKb}
                onOpenKb={openStageKb}
                onSetStepKb={async ({ itemId, kbIds }) => {
                  try {
                    await setStepKb.mutateAsync({ itemId, kbIds });
                    return true;
                  } catch {
                    return false;
                  }
                }}
                pending={addChecklist.isPending || materializeWorkflowSteps.isPending || updateChecklist.isPending || updateChecklistGroup.isPending}
                deletingPending={deleteChecklist.isPending}
                onToggleWorkflowStep={async (args) => {
                  try {
                    if (args.ids.length > 0) {
                      await updateChecklistGroup.mutateAsync({ ids: args.ids, done: args.done });
                    } else if (args.done) {
                      const guidanceTexts = stage.checklist.length === 0 && stage.whatToDo.trim()
                        ? [...new Set(workflowGuide.steps.map((step) => step.text.trim().slice(0, 300)).filter(Boolean))]
                        : [];
                      if (guidanceTexts.length > 1) {
                        await materializeWorkflowSteps.mutateAsync({
                          stageId: args.stageId,
                          texts: guidanceTexts,
                          completeText: args.text,
                        });
                      } else {
                        const created = await addChecklist.mutateAsync({
                          stageId: args.stageId,
                          text: args.text.slice(0, 300),
                        });
                        await updateChecklist.mutateAsync({ id: created.id, done: true });
                      }
                    } else {
                      return false;
                    }
                    return true;
                  } catch {
                    return false;
                  }
                }}
                onAddWorkflowStep={async ({ text, insertAt }) => {
                  try {
                    const guidanceTexts = stage.checklist.length === 0 && stage.whatToDo.trim()
                      ? [...new Set(workflowGuide.steps.map((step) => step.text.trim().slice(0, 300)).filter(Boolean))]
                      : [];
                    const normalizedText = text.trim().replace(/\s+/g, " ").toLowerCase();
                    if (guidanceTexts.length > 0) {
                      const alreadyIncluded = guidanceTexts.some(
                        (stepText) => stepText.replace(/\s+/g, " ").toLowerCase() === normalizedText,
                      );
                      await materializeWorkflowSteps.mutateAsync({
                        stageId: stage.id,
                        texts: guidanceTexts,
                      });
                      if (!alreadyIncluded) {
                        await addChecklist.mutateAsync({ stageId: stage.id, text, insertAt });
                      }
                    } else {
                      await addChecklist.mutateAsync({ stageId: stage.id, text, insertAt });
                    }
                    return true;
                  } catch {
                    return false;
                  }
                }}
                onUpdateWorkflowStep={async (args) => {
                  try {
                    await updateChecklist.mutateAsync(args);
                    return true;
                  } catch {
                    return false;
                  }
                }}
                onDeleteWorkflowStep={async (id) => {
                  try {
                    await deleteChecklist.mutateAsync(id);
                    return true;
                  } catch {
                    return false;
                  }
                }}
              />
              {stage.outcome && (
                <div className="mt-4 rounded-md border border-[var(--border)] bg-[var(--surface-alt)] px-3.5 py-3">
                  <p className="flex items-center gap-1.5 font-display text-sm font-bold text-[var(--text)]"><Check size={15} strokeWidth={3} aria-hidden="true" /> Done when</p>
                  <div className="mt-1"><StructuredText text={stage.outcome} /></div>
                </div>
              )}
              {(stage.how || stage.whatNotToDo) && (
                <details className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--surface)]">
                  <summary className="cursor-pointer px-3.5 py-3 text-sm font-semibold text-[var(--text)]">
                    Full stage guidance
                    <span className="ml-2 text-xs font-normal text-[var(--dim)]">
                      How · What not to do
                    </span>
                  </summary>
                  <div className="space-y-5 border-t border-[var(--border)] px-3.5 pb-4 pt-3">
                    {stage.how && (
                      <div>
                        <p className="font-display text-sm font-bold text-[var(--text)]">How</p>
                        <div className="mt-1.5"><StructuredText text={stage.how} /></div>
                      </div>
                    )}
                    {stage.whatNotToDo && (
                      <div className="rounded-md border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3.5 py-3">
                        <p className="font-display text-sm font-bold text-[var(--danger)]">What NOT to do</p>
                        <div className="mt-1"><StructuredText text={stage.whatNotToDo} /></div>
                      </div>
                    )}
                  </div>
                </details>
              )}
              <ReadForThisStage stage={stage} linkedKb={linkedKb} onOpen={openStageKb} />
              <ResourcesForThisStage stage={stage} resources={resourcesAll} onAttach={() => setAttachStage(stage)} onPreview={setPreviewResource} />
              {stage.equipment.length > 0 && <StageBudget stage={stage} />}

              {/* Equipment by bucket - each bucket is its own panel,
                  colour-coded blue (Buy now) / orange (Buy later) /
                  red (Don't buy yet) via its tinted header band, border
                  and badge, with format differences on top (solid /
                  outline / dashed + ban icon). All three panels show
                  whenever the stage has any gear, even when a bucket is
                  empty. */}
              {stage.equipment.length > 0 && (
              <div className="mt-4 space-y-4">
                {BUCKETS.map(({ key }) => {
                  const items = stage.equipment.filter((e) => e.bucket === key);
                  const meta = BUCKET_META[key];
                  const subtotal = items.reduce(
                    (a, e) => a + (e.cost ?? 0) * e.quantity,
                    0,
                  );
                  const anyBoughtHere = items.some((e) => e.bought);
                  const paidSubtotal = items
                    .filter((e) => e.bought)
                    .reduce((a, e) => a + (e.actualCost ?? e.cost ?? 0) * e.quantity, 0);
                  return (
                    <div
                      key={key}
                      className={`overflow-hidden rounded-md border ${meta.panelCls}`}
                    >
                      <div
                        className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2 ${meta.headCls}`}
                      >
                        <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="inline-flex items-center gap-1.5 font-display text-sm font-extrabold uppercase tracking-wide">
                            {key === "dont_buy_yet" && <Ban size={14} strokeWidth={2.5} aria-hidden="true" />}
                            {meta.label}
                          </span>
                          <span className="text-xs font-medium normal-case">
                            {meta.hint}
                          </span>
                        </p>
                        <p className="tnum text-xs font-bold">
                          {items.length} item{items.length === 1 ? "" : "s"}
                          {subtotal > 0 && <> · Est {money(subtotal)}</>}
                          {anyBoughtHere && <> · Paid {money(paidSubtotal)}</>}
                        </p>
                      </div>
                      {items.length === 0 ? (
                        <p className="px-3 py-2 text-xs text-[var(--dim)]">
                          Nothing in this bucket for this stage.
                        </p>
                      ) : (
                        <EquipmentTable
                          items={items}
                          bucketLabel={meta.label}
                          accentCls={meta.accentCls}
                          onToggleBought={(item, bought) =>
                            updateEquipment.mutate({ id: item.id, bought })
                          }
                          onEdit={(item) => setEquipForm({ stageId: stage.id, item })}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
              )}
              <button
                type="button"
                className={`${smallGhostBtn} mt-2`}
                onClick={() => setEquipForm({ stageId: stage.id })}
              >
                + Add equipment
              </button>

              {/* Workflows live inside their stage: the flow's steps,
                  progress and loop count render here, in the stage's
                  own working detail. */}
              <StageFlows
                projectId={projectId}
                stageId={stage.id}
                flows={flowsForStage(stage)}
                onError={setActionError}
              />

              {/* Stage controls */}
              <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-4">
                <span className="flex-1" />
                <ConfirmDelete
                  label="Delete stage"
                  pending={deleteStage.isPending}
                  onConfirm={() => deleteStage.mutate(stage.id)}
                />
              </div>
                    </div>
                  )}
                </section>
                </div>
              );
            })}
          </div>
        </>
      )}

        </div>
      )}

      {tab === "features" && (
        <div role="tabpanel" aria-labelledby={`project-${projectId}-features-tab`} tabIndex={0}>
          <SectionTitle
            right={
              features.length ? (
                <span className="tnum text-sm font-semibold text-[var(--dim)]">
                  {featuresDone}/{features.length} done
                </span>
              ) : undefined
            }
          >
            Features
          </SectionTitle>
          <p className="text-sm text-[var(--dim)]">
            What the finished project will have, one feature per line. Tick a
            feature when it is complete.
          </p>
          {features.length > 0 && (
            <div className="mt-4 max-w-md">
              <ProgressBar percent={Math.round((featuresDone / features.length) * 100)} />
            </div>
          )}
          <form
            className="mt-4 flex max-w-2xl gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const title = featureDraft.trim();
              if (!title) {
                setFeatureError("Write the feature first.");
                return;
              }
              addFeature.mutate(title);
            }}
          >
            <input
              className={inputCls}
              value={featureDraft}
              maxLength={300}
              placeholder="Add a feature, for example: Offline mode"
              aria-label="New feature title"
              onChange={(event) => {
                setFeatureDraft(event.target.value);
                setFeatureError(null);
              }}
            />
            <button type="submit" className={`${primaryBtn} shrink-0`} disabled={addFeature.isPending}>
              <Plus size={16} aria-hidden="true" /> Add feature
            </button>
          </form>
          {featureError && (
            <p className="mt-2 text-sm font-medium text-[var(--danger)]" role="alert">
              {featureError}
            </p>
          )}
          {features.length === 0 ? (
            <p className="mt-6 text-sm text-[var(--dim)]">
              No features yet. Add the first one above.
            </p>
          ) : (
            <ul className="mt-4 max-w-2xl divide-y divide-[var(--border)] rounded-[14px] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--card-shadow)]">
              {features.map((feature) => (
                <li key={feature.id} className="flex items-center gap-3 px-4 py-2.5">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={feature.done}
                    aria-label={`Mark feature ${feature.done ? "not done" : "done"}: ${feature.title}`}
                    className={`hq-inline flex h-6 w-6 shrink-0 items-center justify-center rounded-md border transition-colors ${
                      feature.done
                        ? "border-[var(--success-solid)] bg-[var(--success-solid)] text-[var(--success-solid-ink)]"
                        : "border-[var(--card-chip-border)] bg-[var(--surface)] text-transparent hover:border-[var(--success-solid)]"
                    }`}
                    onClick={() => updateFeature.mutate({ id: feature.id, done: !feature.done })}
                  >
                    <Check size={15} strokeWidth={3} aria-hidden="true" />
                  </button>
                  {editingFeatureId === feature.id ? (
                    <form
                      className="flex min-w-0 flex-1 gap-2"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const title = featureEditDraft.trim();
                        if (title) updateFeature.mutate({ id: feature.id, title });
                      }}
                    >
                      <input
                        className={inputCls}
                        value={featureEditDraft}
                        maxLength={300}
                        autoFocus
                        aria-label="Feature title"
                        onChange={(event) => setFeatureEditDraft(event.target.value)}
                      />
                      <button type="submit" className={`${smallGhostBtn} shrink-0`}>
                        Save
                      </button>
                      <button
                        type="button"
                        className={`${smallGhostBtn} shrink-0`}
                        onClick={() => setEditingFeatureId(null)}
                      >
                        Cancel
                      </button>
                    </form>
                  ) : (
                    <>
                      <span
                        className={`min-w-0 flex-1 text-sm ${
                          feature.done
                            ? "text-[var(--dim)] line-through"
                            : "font-medium text-[var(--text)]"
                        }`}
                      >
                        {feature.title}
                      </span>
                      <button
                        type="button"
                        className={compactIconBtn}
                        aria-label={`Rename feature: ${feature.title}`}
                        onClick={() => {
                          setEditingFeatureId(feature.id);
                          setFeatureEditDraft(feature.title);
                        }}
                      >
                        <Pencil size={13} aria-hidden="true" />
                      </button>
                      <ConfirmDelete
                        label="Delete"
                        pending={deleteFeature.isPending}
                        onConfirm={() => deleteFeature.mutate(feature.id)}
                      />
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {tab === "flows" && (
        <ProjectFlows
          projectId={projectId}
          flows={flows}
          stages={stages}
          onError={setActionError}
        />
      )}

      {tab === "calls" && (
        <div role="tabpanel" aria-labelledby={`project-${projectId}-calls-tab`} tabIndex={0}>
      {/* Decisions */}
      <SectionTitle>Decisions made</SectionTitle>
      {decisions.length === 0 ? (
        <p className="text-sm text-[var(--dim)]">
          Nothing recorded yet. When you settle something - a platform, a budget, a supplier,
          note it here so it isn&apos;t re-argued later.
        </p>
      ) : (
        <ul className="space-y-2">
          {decisions.map((d) => (
            <li
              key={d.id}
              className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3"
            >
              <p
                className={`text-sm ${
                  d.replacedBy ? "text-[var(--dim)] line-through" : "text-[var(--text)]"
                }`}
              >
                {d.text}
              </p>
              {d.replacedBy && (
                <p className="mt-1 text-sm text-[var(--text)]">
                  <span className="font-semibold text-[var(--text)]">Replaced by:</span>{" "}
                  {d.replacedBy}
                </p>
              )}
              <p className="mt-1 text-xs text-[var(--dim)]">
                {new Date(d.createdAt).toLocaleDateString("en-GB", {
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                })}
              </p>
              {replaceFor === d.id ? (
                <form
                  className="mt-2"
                  onSubmit={(ev) => {
                    ev.preventDefault();
                    if (!replaceDraft.trim()) {
                      setReplaceError("Write what replaced it - or clear the field to undo.");
                      return;
                    }
                    setReplaceError(null);
                    updateDecision.mutate({ id: d.id, replacedBy: replaceDraft.trim() });
                  }}
                >
                  <div className="flex gap-2">
                    <input
                      className={inputCls}
                      {...FIELDS.updateDecision.replacedBy}
                      aria-label="Replacement decision"
                      placeholder="What replaced it?"
                      value={replaceDraft}
                      onChange={(e) => setReplaceDraft(e.target.value)}
                    />
                    <button type="submit" className={primaryBtn}>
                      Save
                    </button>
                  </div>
                  <FormError message={replaceError} />
                </form>
              ) : (
                <div className="mt-2 flex gap-2">
                  {!d.replacedBy && (
                    <button
                      type="button"
                      className={smallGhostBtn}
                      onClick={() => {
                        setReplaceFor(d.id);
                        setReplaceDraft("");
                      }}
                    >
                      Mark replaced
                    </button>
                  )}
                  <ConfirmDelete
                    label="Delete"
                    pending={deleteDecision.isPending}
                    onConfirm={() => deleteDecision.mutate(d.id)}
                  />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={submitDecision} className="mt-3 flex gap-2">
        <input
          className={inputCls}
          {...FIELDS.createDecision.text}
          aria-label="New decision"
          placeholder="Record a decision…"
          value={decisionDraft}
          onChange={(e) => setDecisionDraft(e.target.value)}
        />
        <button type="submit" className={primaryBtn} disabled={addDecision.isPending}>
          Add
        </button>
      </form>
      <FormError message={decisionError} />
        </div>
      )}

      {/* Knowledge tab: this project's linked entries in full, in the
          same card design as the Knowledge section - KEY POINTS panel
          on the card, and the bento grid of section cards (rules
          checklists, folder trees, spec cards) when expanded - so the
          knowledge is readable right here on the project page. */}
      {tab === "knowledge" && (
        <div role="tabpanel" aria-labelledby={`project-${projectId}-knowledge-tab`} tabIndex={0}>
          <SectionTitle
            right={
              <button
                type="button"
                className={smallGhostBtn}
                onClick={() => setKbForm({})}
              >
                + Add knowledge
              </button>
            }
          >
            Knowledge for this project
          </SectionTitle>
          {kb.isPending && (
            <p className="text-sm text-[var(--dim)]">Loading knowledge…</p>
          )}
          {kb.error && (
            <p className="text-sm font-semibold text-[var(--text)]">
              Couldn&apos;t load the knowledge base.
            </p>
          )}
          {kb.data && projectKb.length === 0 && (
            <p className="rounded-[var(--radius)] border border-dashed border-[var(--border)] p-4 text-sm text-[var(--dim)]">
              No knowledge is linked to this project yet. Add an entry here and
              link it to this project, or link an existing entry from the
              Knowledge section - either way it then shows on this tab in full.
            </p>
          )}
          {projectKb.length > 1 && (
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <p className="min-w-0 flex-1 text-sm text-[var(--dim)]">
                {projectKb.length} entries linked to this project. Tap an entry
                to collapse or expand it.
              </p>
              <button
                type="button"
                className={smallGhostBtn}
                onClick={() =>
                  setExpandedKb(new Set(projectKb.map((e) => e.id)))
                }
              >
                Expand all
              </button>
              <button
                type="button"
                className={smallGhostBtn}
                onClick={() => setExpandedKb(new Set())}
              >
                Collapse all
              </button>
            </div>
          )}
          {projectKb.length > 0 && (
            <ul className="space-y-3">
              {projectKb.map((entry) => {
                const isOpen = expandedKb.has(entry.id);
                const keyPoints = extractKeyPoints(entry.body);
                const hasDetail =
                  stripKeyPointsSection(entry.body).trim().length > 0;
                const preview =
                  keyPoints.length === 0 ? kbPreview(entry.body) : "";
                return (
                  <li
                    key={entry.id}
                    id={`kb-entry-${entry.id}`}
                    className="scroll-mt-4 overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]"
                  >
                    <button
                      type="button"
                      className="flex w-full items-center gap-3 border-b-2 border-[var(--text)] px-4 py-3 text-left"
                      aria-expanded={isOpen}
                      onClick={() => toggleKb(entry.id)}
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-[var(--accent)] text-[var(--accent-ink)]">
                        <BookOpen size={18} aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1 font-display text-lg font-extrabold leading-snug tracking-tight text-[var(--text)]">
                        {entry.title}
                      </span>
                      <span className="shrink-0 text-[var(--dim)]">
                        {isOpen ? (
                          <ChevronDown size={18} aria-hidden="true" />
                        ) : (
                          <ChevronRight size={18} aria-hidden="true" />
                        )}
                      </span>
                    </button>
                    <div className="p-4">
                      <KeyPointsPanel points={keyPoints} />
                      {preview && (
                        <p className="text-sm leading-relaxed text-[var(--dim)]">
                          {preview}
                        </p>
                      )}
                      {isOpen && (
                        <div className="stage-body-in mt-3 border-t border-[var(--border)] pt-3">
                          {hasDetail ? (
                            <KbDetailBody entry={entry} />
                          ) : entry.body ? (
                            <p className="text-sm text-[var(--dim)]">
                              The key points above are the whole entry - no
                              extra detail written.
                            </p>
                          ) : (
                            <p className="text-sm text-[var(--dim)]">
                              No notes written yet.
                            </p>
                          )}
                          <div className="mt-3 flex flex-wrap gap-2 border-t border-[var(--border)] pt-3">
                            <button
                              type="button"
                              className={smallGhostBtn}
                              onClick={() => setKbForm({ entry })}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className={smallGhostBtn}
                              onClick={() => onOpenKb(entry.id)}
                            >
                              Open in Knowledge section
                            </button>
                            <ConfirmDelete
                              label="Delete entry"
                              pending={deleteKb.isPending}
                              onConfirm={() => deleteKb.mutate(entry.id)}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {tab === "overview" && resourcesAll.length > 0 && (
        <div>
          <SectionTitle
            right={
              <button type="button" className={smallGhostBtn} onClick={() => changeTab("resources")}>
                Open Resources tab
              </button>
            }
          >
            Resources
          </SectionTitle>
          <ul className="flex flex-wrap gap-2">
            {[...resourcesAll].slice(-6).reverse().map((resource) => {
              const isImage = resource.kind === "file" && resource.mimeType.startsWith("image/");
              const href = resource.kind === "web"
                ? safeExternalUrl(resource.url)
                : resource.available ? `/attachments/${resource.id}/content` : null;
              const visual = isImage && resource.available ? (
                <img src={`/attachments/${resource.id}/content`} alt="" width={112} height={56} loading="lazy" decoding="async" className="h-full w-full bg-[#0c0c0e] object-contain" />
              ) : resource.kind === "web" ? (
                <Link2 size={20} aria-hidden="true" className="text-[var(--dim)]" />
              ) : !resource.available ? (
                <FileWarning size={20} aria-hidden="true" className="text-[var(--danger)]" />
              ) : (
                <FileText size={20} aria-hidden="true" className="text-[var(--dim)]" />
              );
              const cardCls = "flex w-28 flex-col overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]";
              return (
                <li key={resource.id}>
                  {resource.kind === "web" && href ? (
                    <a className={cardCls} href={href} target="_blank" rel="noopener noreferrer" title={resource.name}>
                      <span className="flex h-14 items-center justify-center overflow-hidden bg-[var(--surface-alt)]">{visual}</span>
                      <span className="truncate px-1.5 py-1 text-[11px] font-medium text-[var(--text)]">{resource.name}</span>
                    </a>
                  ) : (
                    <button type="button" className={`${cardCls} text-left`} onClick={() => setPreviewResource(resource)} title={resource.name}>
                      <span className="flex h-14 items-center justify-center overflow-hidden bg-[var(--surface-alt)]">{visual}</span>
                      <span className="truncate px-1.5 py-1 text-[11px] font-medium text-[var(--text)]">{resource.name}</span>
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {resourcesAll.length > 6 && (
            <p className="mt-2 text-xs text-[var(--dim)]">Showing the 6 most recent of {resourcesAll.length}.</p>
          )}
        </div>
      )}

      {tab === "overview" && (
        <div>
      {/* My notes */}
      <SectionTitle>My notes</SectionTitle>
      <textarea
        className={inputCls}
        {...FIELDS.updateProject.notes}
        aria-label="My notes for this project"
        rows={5}
        value={notesValue}
        onChange={(e) => setNotesDraft(e.target.value)}
        placeholder="Your own free notes on this project - anything goes."
      />
      {notesDraft !== null && notesDraft !== project.notes && (
        <button
          type="button"
          className={`${primaryBtn} mt-2`}
          disabled={updateProject.isPending}
          onClick={() =>
            updateProject.mutate(
              { id: projectId, notes: notesDraft },
              { onSuccess: () => setNotesDraft(null) },
            )
          }
        >
          Save notes
        </button>
      )}

      {/* Source chats: quiet bookkeeping at the very bottom of the page -
          how many chats were extracted into this project, and whether the
          extracted chat text is stored locally. Deliberately not on the
          project cards in the list. */}
      <div className="mt-10 border-t border-[var(--border)] pt-4">
        <p className="text-xs font-semibold tracking-wide text-[var(--dim)] uppercase">
          Source chats
        </p>
        <dl className="mt-2 space-y-1.5 text-sm text-[var(--dim)]">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <dt>Chats extracted into this project:</dt>
            <dd className="font-semibold text-[var(--text)]">
              {project.sourceChatCount != null
                ? project.sourceChatCount
                : "Not recorded yet"}
            </dd>
          </div>
          <div className="flex flex-wrap items-baseline gap-x-2">
            <dt>Chat stored locally:</dt>
            <dd className="font-semibold text-[var(--text)]">
              {project.chatStoredLocally == null
                ? "Not recorded yet"
                : project.chatStoredLocally
                  ? "Yes"
                  : "No"}
            </dd>
          </div>
        </dl>

        {chatCountDraft === null ? (
          <button
            type="button"
            className={`${smallGhostBtn} mt-3`}
            onClick={() => {
              setChatCountDraft(
                project.sourceChatCount != null
                  ? String(project.sourceChatCount)
                  : "",
              );
              setChatCountError(null);
            }}
          >
            <Pencil size={13} aria-hidden /> Edit source chat info
          </button>
        ) : (
          <form
            className="mt-3"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              const trimmed = chatCountDraft.trim();
              const parsed = trimmed === "" ? null : Number(trimmed);
              if (
                parsed !== null &&
                (!Number.isInteger(parsed) || parsed < 0 || parsed > 999)
              ) {
                setChatCountError(
                  "Enter a whole number of chats (0-999), or leave it blank.",
                );
                return;
              }
              const storedChoice =
                e.currentTarget.querySelector<HTMLInputElement>(
                  'input[name="chat-stored-locally"]:checked',
                )?.value ?? "unknown";
              updateProject.mutate(
                {
                  id: projectId,
                  sourceChatCount: parsed,
                  chatStoredLocally:
                    storedChoice === "yes"
                      ? true
                      : storedChoice === "no"
                        ? false
                        : null,
                },
                {
                  onSuccess: () => {
                    setChatCountDraft(null);
                    setChatCountError(null);
                  },
                },
              );
            }}
          >
            <div className="flex flex-wrap items-end gap-4">
              <div>
                <label
                  htmlFor="source-chat-count"
                  className="text-xs font-semibold text-[var(--dim)]"
                >
                  Chats extracted
                </label>
                <input
                  id="source-chat-count"
                  className={`${inputCls} tnum mt-1 w-28`}
                  {...FIELDS.updateProject.sourceChatCount}
                  inputMode="numeric"
                  placeholder="e.g. 2"
                  value={chatCountDraft}
                  onChange={(e) => setChatCountDraft(e.target.value)}
                />
              </div>
              <fieldset>
                <legend className="text-xs font-semibold text-[var(--dim)]">
                  Chat stored locally
                </legend>
                <div className="mt-1 flex flex-wrap gap-4">
                  {(
                    [
                      { value: "yes", label: "Yes" },
                      { value: "no", label: "No" },
                      { value: "unknown", label: "Not recorded" },
                    ] as const
                  ).map((opt) => (
                    <label
                      key={opt.value}
                      className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-[var(--text)]"
                    >
                      <input
                        type="radio"
                        name="chat-stored-locally"
                        value={opt.value}
                        className="h-5 w-5 accent-[var(--accent)]"
                        defaultChecked={
                          opt.value ===
                          (project.chatStoredLocally == null
                            ? "unknown"
                            : project.chatStoredLocally
                              ? "yes"
                              : "no")
                        }
                      />
                      {opt.label}
                    </label>
                  ))}
                </div>
              </fieldset>
            </div>
            {chatCountError && <FormError message={chatCountError} />}
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="submit"
                className={primaryBtn}
                disabled={updateProject.isPending}
              >
                Save
              </button>
              <button
                type="button"
                className={ghostBtn}
                onClick={() => {
                  setChatCountDraft(null);
                  setChatCountError(null);
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>

      <div className="mt-8 border-t border-[var(--border)] pt-4">
        <ConfirmDelete
          label="Delete this project"
          pending={deleteProject.isPending}
          onConfirm={() => deleteProject.mutate()}
        />
      </div>
        </div>
      )}

      {tab === "resources" && (
        <div role="tabpanel" aria-labelledby={`project-${projectId}-resources-tab`} tabIndex={0}>
          <ProjectResourcesTab projectId={projectId} />
        </div>
      )}

      <ResourcePreviewDialog resource={previewResource} onClose={() => setPreviewResource(null)} />
      {attachStage && (
        <AttachResourcesSheet
          projectId={projectId}
          stage={attachStage}
          stageLabel={`Stage ${stages.findIndex((s) => s.id === attachStage.id) + 1} - ${attachStage.title}`}
          resources={resourcesAll}
          onClose={() => setAttachStage(null)}
        />
      )}
      {kbForm && (
        <KbForm
          entry={kbForm.entry}
          projects={projects}
          onClose={() => setKbForm(null)}
        />
      )}
      {editProject && (
        <ProjectForm
          project={project}
          onClose={() => setEditProject(false)}
          onSaved={() => setEditProject(false)}
        />
      )}
      {stageForm && (
        <StageForm
          projectId={projectId}
          stage={stageForm.stage}
          stagePosition={
            stageForm.stage
              ? stages.findIndex((s) => s.id === stageForm.stage?.id) + 1
              : undefined
          }
          stageCount={stages.length}
          onMoved={(stageId) => {
            pendingFollowRef.current = {
              stageId,
              direction: null,
              order: stages.map((s) => s.id).join(","),
            };
          }}
          projectKb={linkedKb}
          onClose={() => setStageForm(null)}
        />
      )}
      {equipForm && (
        <EquipmentForm
          stageId={equipForm.stageId}
          item={equipForm.item}
          onClose={() => setEquipForm(null)}
        />
      )}
    </div>
  );
}

/**
 * Stage budget strip: the stage's equipment money at a glance -
 * estimated budget (every item's estimated price), actual spent (what
 * the bought items really cost, using the recorded actual price and
 * falling back to the estimate), and the difference between the two
 * for the bought items: green "Saved" when purchases came in under
 * estimate, red "Over by" when they cost more.
 */
function StageBudget({ stage }: { stage: Stage }) {
  const estimated = stage.stageCost;
  const actual = stage.spentCost;
  const bought = stage.equipment.filter((e) => e.bought);
  const boughtEstimated = bought.reduce((a, e) => a + (e.cost ?? 0) * e.quantity, 0);
  const variance = boughtEstimated - actual;
  return (
    <div className="mt-6">
      <p className="font-display text-sm font-bold text-[var(--text)]">Stage budget</p>
      <div className="mt-2 grid grid-cols-3 gap-2 text-center">
        <div className="rounded-md border border-[var(--border)] bg-[var(--surface-alt)] px-2 py-2.5">
          <p className="tnum text-sm font-bold text-[var(--text)]">{money(estimated)}</p>
          <p className="mt-0.5 text-xs text-[var(--dim)]">Estimated</p>
        </div>
        <div className="rounded-md border border-[var(--border)] bg-[var(--surface-alt)] px-2 py-2.5">
          <p className="tnum text-sm font-bold text-[var(--text)]">{money(actual)}</p>
          <p className="mt-0.5 text-xs text-[var(--dim)]">Actual spent</p>
        </div>
        <div className="rounded-md border border-[var(--border)] bg-[var(--surface-alt)] px-2 py-2.5">
          <p
            className={`tnum text-sm font-bold ${
              bought.length === 0
                ? "text-[var(--text)]"
                : variance >= 0
                  ? "text-[var(--success)]"
                  : "text-[var(--danger)]"
            }`}
          >
            {bought.length === 0
              ? "-"
              : variance >= 0
                ? `Saved ${money(variance)}`
                : `Over by ${money(-variance)}`}
          </p>
          <p className="mt-0.5 text-xs text-[var(--dim)]">Difference</p>
        </div>
      </div>
    </div>
  );
}

/**
 * One bucket's equipment as a HeroUI Table (secondary variant, per the
 * HeroUI table docs): bought checkbox, item (with note / supplier /
 * product link), right-aligned price, Edit. Item and Price columns are
 * sortable via HeroUI's sortable column headers; rows follow the docs'
 * structure - bordered rows on a uniform surface, neutral hover shade,
 * no striping. Bought items read as done through their checkbox and
 * struck-through name. The price cell shows the estimated total, and -
 * once an actual price is recorded - what was really paid plus the
 * saved/over difference against the estimate.
 */
function EquipmentTable({
  items,
  bucketLabel,
  accentCls,
  onToggleBought,
  onEdit,
}: {
  items: Equipment[];
  bucketLabel: string;
  accentCls: string;
  onToggleBought: (item: Equipment, bought: boolean) => void;
  onEdit: (item: Equipment) => void;
}) {
  const [sort, setSort] = useState<TableSort | null>(null);
  const sorted = applySort(items, sort, (item, column) =>
    column === "price"
      ? item.cost != null
        ? item.cost * item.quantity
        : null
      : item.name.toLowerCase(),
  );
  return (
    <Table variant="secondary" className="hq-table">
      <Table.ScrollContainer>
        <Table.Content
          aria-label={`${bucketLabel} equipment`}
          sortDescriptor={sort ?? undefined}
          onSortChange={(d) =>
            setSort({ column: String(d.column), direction: d.direction })
          }
        >
          <Table.Header>
            <Table.Column id="bought" className="w-12">
              <span className="sr-only">Bought</span>
            </Table.Column>
            <Table.Column id="item" isRowHeader allowsSorting>
              {({ sortDirection }) => (
                <SortHeaderLabel sortDirection={sortDirection}>Item</SortHeaderLabel>
              )}
            </Table.Column>
            <Table.Column id="price" allowsSorting className="w-28 text-right">
              {({ sortDirection }) => (
                <SortHeaderLabel sortDirection={sortDirection} align="right">
                  Est. price
                </SortHeaderLabel>
              )}
            </Table.Column>
            <Table.Column id="actions" className="w-12">
              <span className="sr-only">Actions</span>
            </Table.Column>
          </Table.Header>
          <Table.Body>
            {sorted.map((item) => (
              <Table.Row
                key={item.id}
                id={item.id}
              >
                <Table.Cell>
                  <label className="flex min-h-11 min-w-11 cursor-pointer items-center">
                    <input
                      type="checkbox"
                      aria-label={`Mark ${item.name} as bought`}
                      className={`h-6 w-6 ${accentCls}`}
                      checked={item.bought}
                      onChange={(e) => onToggleBought(item, e.target.checked)}
                    />
                  </label>
                </Table.Cell>
                <Table.Cell>
                  <span
                    className={`font-medium break-words ${
                      item.bought ? "text-[var(--dim)] line-through" : ""
                    }`}
                  >
                    {item.name}
                    {item.quantity > 1 ? ` × ${item.quantity}` : ""}
                  </span>
                  {item.note && (
                    <span className="block text-xs break-words text-[var(--dim)]">{item.note}</span>
                  )}
                  {(item.supplier || item.link) && (() => {
                    const safeUrl = safeExternalUrl(item.link);
                    return (
                      <span className="flex flex-wrap items-center gap-x-2 text-xs text-[var(--dim)]">
                        {item.supplier && <span>{item.supplier}</span>}
                        {safeUrl && (
                          <a
                            href={safeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-semibold whitespace-nowrap text-[var(--text)] underline underline-offset-2"
                          >
                            View product <ExternalLink size={12} aria-hidden="true" />
                          </a>
                        )}
                      </span>
                    );
                  })()}
                </Table.Cell>
                <Table.Cell className="text-right">
                  <span className="tnum block whitespace-nowrap">
                    {money(item.cost != null ? item.cost * item.quantity : null)}
                  </span>
                  {item.actualCost != null && (
                    <span className="tnum block whitespace-nowrap text-xs text-[var(--dim)]">
                      Paid {money(item.actualCost * item.quantity)}
                    </span>
                  )}
                  {item.actualCost != null &&
                    item.cost != null &&
                    item.cost !== item.actualCost && (
                      <span
                        className={`tnum block text-xs font-bold ${
                          item.actualCost < item.cost
                            ? "text-[var(--success)]"
                            : "text-[var(--danger)]"
                        }`}
                      >
                        {item.actualCost < item.cost
                          ? `Saved ${money((item.cost - item.actualCost) * item.quantity)}`
                          : `Over ${money((item.actualCost - item.cost) * item.quantity)}`}
                      </span>
                    )}
                </Table.Cell>
                <Table.Cell>
                  <button
                    type="button"
                    className={smallGhostBtn}
                    aria-label={`Edit ${item.name}`}
                    onClick={() => onEdit(item)}
                  >
                    <Pencil size={14} aria-hidden="true" />
                  </button>
                </Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table.Content>
      </Table.ScrollContainer>
    </Table>
  );
}

function WorkflowStepForm({
  stepCount,
  pending,
  initial,
  onSubmit,
  onClose,
}: {
  stepCount: number;
  pending: boolean;
  initial?: { title: string; description: string; step: number };
  onSubmit: (args: { text: string; position?: number }) => Promise<boolean>;
  onClose: () => void;
}) {
  const editing = initial !== undefined;
  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [step, setStep] = useState(initial ? String(initial.step) : "");
  const [error, setError] = useState<string | null>(null);

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    const cleanTitle = title.trim().replace(/\s+/g, " ");
    const cleanDescription = description.trim().replace(/\s+/g, " ");
    if (!cleanTitle && !cleanDescription) {
      setError("Write a title or a description first.");
      return;
    }
    let position: number | undefined;
    const stepText = step.trim();
    if (stepText) {
      const parsed = Number(stepText);
      if (!Number.isInteger(parsed) || parsed < 1) {
        setError(
          editing
            ? "Step must be a whole number, 1 or more."
            : "Step must be a whole number, 1 or more - or leave it empty for the last step.",
        );
        return;
      }
      position = parsed;
    } else if (editing) {
      setError("Step must be a whole number, 1 or more.");
      return;
    }
    const text =
      cleanTitle && cleanDescription ? `${cleanTitle} - ${cleanDescription}` : cleanTitle || cleanDescription;
    setError(null);
    if (await onSubmit({ text, position })) onClose();
    else setError(editing ? "Could not save the step. Try again." : "Could not add the step. Try again.");
  };

  return (
    <Sheet title={editing ? "Edit workflow step" : "Add workflow step"} onClose={onClose}>
      <form onSubmit={(ev) => void submit(ev)} className="space-y-3">
        <div>
          <label className={labelCls} htmlFor="workflow-step-title">
            Title (optional)
          </label>
          <input
            id="workflow-step-title"
            className={inputCls}
            placeholder="e.g. Mix the ingredients"
            maxLength={58}
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setError(null);
            }}
          />
        </div>
        <div>
          <label className={labelCls} htmlFor="workflow-step-description">
            Description
          </label>
          <textarea
            id="workflow-step-description"
            className={inputCls}
            placeholder="What to do in this step (optional)"
            rows={3}
            maxLength={239}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
        <div>
          <label className={labelCls} htmlFor="workflow-step-position">
            Step
          </label>
          <input
            id="workflow-step-position"
            className={inputCls}
            type="number"
            min={1}
            max={editing ? stepCount : stepCount + 1}
            step={1}
            inputMode="numeric"
            placeholder={editing ? undefined : "Last step"}
            value={step}
            onChange={(e) => {
              setStep(e.target.value);
              setError(null);
            }}
            aria-describedby="workflow-step-position-hint"
          />
          <p id="workflow-step-position-hint" className="mt-1 text-xs text-[var(--dim)]">
            {editing
              ? `This step is currently step ${initial.step} of ${stepCount}. A different number moves it there - the steps in between shift to fill.`
              : `Leave empty to add it as the last step. A number places it there - the steps after it move down one.${
                  stepCount > 0 ? ` This stage has ${stepCount} step${stepCount === 1 ? "" : "s"}.` : ""
                }`}
          </p>
        </div>
        <FormError message={error} />
        <button
          type="submit"
          className={primaryBtn}
          disabled={pending || (!title.trim() && !description.trim())}
        >
          {editing ? "Save step" : "Add step"}
        </button>
      </form>
    </Sheet>
  );
}
