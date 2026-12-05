import { useState, type FormEvent, type SyntheticEvent } from "react";
import { X } from "lucide-react";
import { FilePathInput } from "./ProjectResourcesTab";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import {
BucketBadge,
ConfirmDelete,
FormError,
LEVEL_OPTIONS,
Sheet,
inputCls,
labelCls,
primaryBtn,
smallGhostBtn,
toDateTimeLocalValue,
} from "./ui";

/**
 * Dropdown for the Complexity / Difficulty fields. Options are the shared
 * LEVEL_OPTIONS scale (the same list the Manage table uses). A saved value
 * outside the scale is kept as an extra selected option so opening and
 * saving the form never silently changes it; blank stays possible.
 */
function LevelSelect({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const shown = value && !LEVEL_OPTIONS.includes(value) ? [value, ...LEVEL_OPTIONS] : LEVEL_OPTIONS;
  return (
    <select id={id} className={inputCls} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Not set</option>
      {shown.map((o) => (
        <option key={o} value={o}>{o}</option>
      ))}
    </select>
  );
}

const FIELDS = actionFields<typeof Actions>();

type ProjectDetailData = ApiResponse<typeof api, "getProject">;
type Project = ProjectDetailData["project"];
type Stage = ProjectDetailData["stages"][number];
type Equipment = Stage["equipment"][number];
type KbEntry = ApiResponse<typeof api, "listKb">["entries"][number];

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : "Something went wrong. Try again.";
}

/** Keep ARIA validation state aligned with the browser's post-interaction state. */
function syncUserInvalid(event: SyntheticEvent<HTMLFormElement>) {
  const control = event.target;
  if (
    !(control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement || control instanceof HTMLSelectElement) ||
    !control.dataset.error
  ) return;

  const errorId = control.dataset.error;
  const invalid = control.matches(":user-invalid");
  control.setAttribute("aria-invalid", String(invalid));
  const describedBy = new Set((control.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean));
  if (invalid) describedBy.add(errorId);
  else describedBy.delete(errorId);
  if (describedBy.size) control.setAttribute("aria-describedby", [...describedBy].join(" "));
  else control.removeAttribute("aria-describedby");
}

const validationHandlers = {
  onBlurCapture: syncUserInvalid,
  onInputCapture: syncUserInvalid,
  onChangeCapture: syncUserInvalid,
  onInvalidCapture: syncUserInvalid,
};

/**
 * Dropdown for the category / audience fields. Options come from the saved
 * list (plus values already in use); the user can add a new option or remove
 * the selected one from the list without leaving the form.
 */
function OptionSelect({
  id,
  label,
  kind,
  value,
  options,
  emptyLabel,
  onChange,
}: {
  id: string;
  label: string;
  kind: "category" | "audience";
  value: string;
  options: string[];
  emptyLabel: string;
  onChange: (v: string) => void;
}) {
  const queryClient = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  const addOption = useMutation({
    mutationFn: (v: string) => api.addFieldOption({ kind, value: v }),
    onSuccess: (_data, v) => {
      void queryClient.invalidateQueries();
      onChange(v);
      setDraft("");
      setAdding(false);
      setError(null);
    },
    onError: (e) => setError(errMsg(e)),
  });
  const removeOption = useMutation({
    mutationFn: (v: string) => api.deleteFieldOption({ kind, value: v }),
    onSuccess: (_data, v) => {
      void queryClient.invalidateQueries();
      if (v === value) onChange("");
    },
    onError: (e) => setError(errMsg(e)),
  });

  const shown = value && !options.includes(value) ? [value, ...options] : options;

  const submitNew = () => {
    const v = draft.trim();
    if (!v) {
      setError("Type the new option first.");
      return;
    }
    setError(null);
    addOption.mutate(v);
  };

  return (
    <div>
      <label className={labelCls} htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        className={inputCls}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{emptyLabel}</option>
        {shown.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
      <div className="mt-1.5 flex flex-wrap gap-2">
        <button
          type="button"
          className={smallGhostBtn}
          onClick={() => {
            setAdding((a) => !a);
            setError(null);
          }}
        >
          {adding ? "Cancel" : "+ Add new option"}
        </button>
        {value !== "" && options.includes(value) && (
          <ConfirmDelete
            label={`Remove "${value}" from list`}
            confirmLabel="Tap again to remove"
            pending={removeOption.isPending}
            onConfirm={() => removeOption.mutate(value)}
          />
        )}
      </div>
      {adding && (
        <div className="mt-2 flex gap-2">
          <input
            className={inputCls}
            {...FIELDS.addFieldOption.value}
            aria-label={`New ${label.toLowerCase()} option`}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Type the new option…"
          />
          <button
            type="button"
            className={primaryBtn}
            disabled={addOption.isPending}
            onClick={submitNew}
          >
            Add
          </button>
        </div>
      )}
      <FormError message={error} />
    </div>
  );
}

export function ProjectForm({
  project,
  onClose,
  onSaved,
}: {
  project?: Project;
  onClose: () => void;
  onSaved: (id: number) => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(project?.name ?? "");
  const [idea, setIdea] = useState(project?.idea ?? "");
  const [category, setCategory] = useState(project?.category ?? "");
  const [audience, setAudience] = useState(project?.audience ?? "");
  const [status, setStatus] = useState(project?.status ?? "idea");
  const [operationalStatus, setOperationalStatus] = useState(project?.operationalStatus ?? "active");
  const [priority, setPriority] = useState(project?.priority ?? "medium");
  const [complexity, setComplexity] = useState(project?.complexity ?? "");
  const [difficulty, setDifficulty] = useState(project?.difficulty ?? "");
  const [mvpTime, setMvpTime] = useState(project?.mvpTime ?? "");
  const [targetDate, setTargetDate] = useState(project?.targetDate ?? "");
  const [lastExtracted, setLastExtracted] = useState(toDateTimeLocalValue(project?.lastExtractedAt));
  const [budget, setBudget] = useState(project?.budget != null ? String(project.budget) : "");
  const [why, setWhy] = useState(project?.why ?? "");
  const [successCriteria, setSuccessCriteria] = useState(project?.successCriteria ?? "");
  const [nextAction, setNextAction] = useState(project?.nextAction ?? "");
  const [blockedBy, setBlockedBy] = useState(project?.blockedBy ?? "");
  const [risks, setRisks] = useState(project?.risks ?? "");
  const [lockedDecisions, setLockedDecisions] = useState(project?.lockedDecisions ?? "");
  const [quirks, setQuirks] = useState(project?.quirks ?? "");
  const [notes, setNotes] = useState(project?.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);

  const fieldOptions = useQuery({
    queryKey: ["fieldOptions"],
    queryFn: () => api.listFieldOptions({}),
  });

  const save = useMutation({
    mutationFn: async () => {
      const parsedBudget = budget.trim() === "" ? null : Number(budget);
      if (parsedBudget !== null && (Number.isNaN(parsedBudget) || parsedBudget < 0)) throw new Error("Budget must be a number, or left blank.");
      const extractedIso = lastExtracted ? new Date(lastExtracted).toISOString() : null;
      if (project) {
        await api.updateProject({
          id: project.id,
          name,
          idea,
          category,
          audience,
          status,
          operationalStatus,
          priority,
          complexity,
          difficulty,
          mvpTime,
          targetDate,
          budget: parsedBudget,
          why,
          successCriteria,
          nextAction,
          blockedBy,
          risks,
          lockedDecisions,
          quirks,
          notes,
          lastExtractedAt: extractedIso,
        });
        return project.id;
      }
      const res = await api.createProject({
        name,
        idea,
        category,
        audience,
        status,
        operationalStatus,
        priority,
        complexity,
        difficulty,
        mvpTime,
        targetDate,
        budget: parsedBudget,
        why,
        successCriteria,
        nextAction,
        blockedBy,
        risks,
        lockedDecisions,
        quirks,
        notes,
        lastExtractedAt: extractedIso,
      });
      return res.id;
    },
    onSuccess: (id) => {
      void queryClient.invalidateQueries();
      onSaved(id);
    },
    onError: (e) => setError(errMsg(e)),
  });

  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    if (!name.trim()) {
      setNameError("Project name is required.");
      ev.currentTarget.querySelector<HTMLInputElement>("#pf-name")?.focus();
      return;
    }
    setNameError(null);
    save.mutate();
  };

  return (
    <Sheet title={project ? "Edit project" : "Add project"} onClose={onClose}>
      <form onSubmit={submit} {...validationHandlers} className="space-y-3">
        <div>
          <label className={labelCls} htmlFor="pf-name">Project name</label>
          <input
            id="pf-name"
            className={inputCls}
            {...FIELDS.createProject.name}
            required
            pattern=".*\S.*"
            title="Enter at least one non-space character."
            aria-invalid="false"
            data-error="pf-name-error"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (e.currentTarget.validity.valid) setNameError(null);
            }}
            onBlur={(e) => {
              if (!e.currentTarget.validity.valid) setNameError("Project name is required.");
            }}
            onInvalid={() => setNameError("Project name is required.")}
            placeholder="e.g. A new website for the corner bakery"
          />
          {nameError && <FormError id="pf-name-error" announce={false} message={nameError} />}
        </div>
        <div>
          <label className={labelCls} htmlFor="pf-idea">The idea, in one line</label>
          <input
            id="pf-idea"
            className={inputCls}
            {...FIELDS.createProject.idea}
            value={idea}
            onChange={(e) => setIdea(e.target.value)}
            placeholder="What is this, in a single sentence?"
          />
        </div>
        <OptionSelect
          id="pf-category"
          label="Category"
          kind="category"
          value={category}
          options={fieldOptions.data?.categories ?? []}
          emptyLabel="No category"
          onChange={setCategory}
        />
        <OptionSelect
          id="pf-audience"
          label="Target audience"
          kind="audience"
          value={audience}
          options={fieldOptions.data?.audiences ?? []}
          emptyLabel="Not set"
          onChange={setAudience}
        />
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelCls} htmlFor="pf-status">Development Stage</label>
            <select
              id="pf-status"
              className={inputCls}
              value={status}
              onChange={(e) => setStatus(e.target.value as typeof status)}
            >
              <option value="idea">Idea</option>
              <option value="research">Research</option>
              <option value="planning">Planning</option>
              <option value="building">Building</option>
              <option value="prototype">Prototype</option>
              <option value="operational">Operational</option>
              <option value="expansion">Expansion</option>
            </select>
          </div>
          <div>
            <label className={labelCls} htmlFor="pf-priority">Priority</label>
            <select id="pf-priority" className={inputCls} value={priority} onChange={(e) => setPriority(e.target.value as typeof priority)}>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="critical">Critical</option>
            </select>
          </div>
        </div>
        <div>
          <label className={labelCls} htmlFor="pf-op-status">Operational Status</label>
          <select
            id="pf-op-status"
            className={inputCls}
            value={operationalStatus}
            onChange={(e) => setOperationalStatus(e.target.value as typeof operationalStatus)}
          >
            <option value="active">Active</option>
            <option value="on_hold">On Hold</option>
            <option value="dormant">Dormant</option>
            <option value="rejected">Rejected</option>
            <option value="archived">Archived</option>
          </select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelCls} htmlFor="pf-target">Target date</label>
            <input id="pf-target" type="date" className={inputCls} {...FIELDS.createProject.targetDate} value={targetDate} onChange={(e) => setTargetDate(e.target.value)} />
          </div>
          <div>
            <label className={labelCls} htmlFor="pf-budget">Budget (optional)</label>
            <input id="pf-budget" className={`${inputCls} tnum`} inputMode="decimal" {...FIELDS.createProject.budget} value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="e.g. 2500" />
          </div>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className={labelCls} htmlFor="pf-complexity">Complexity</label>
            <LevelSelect id="pf-complexity" value={complexity} onChange={setComplexity} />
          </div>
          <div>
            <label className={labelCls} htmlFor="pf-difficulty">Difficulty</label>
            <LevelSelect id="pf-difficulty" value={difficulty} onChange={setDifficulty} />
          </div>
          <div>
            <label className={labelCls} htmlFor="pf-mvp-time">MVP time</label>
            <input id="pf-mvp-time" className={inputCls} {...FIELDS.createProject.mvpTime} value={mvpTime} onChange={(e) => setMvpTime(e.target.value)} placeholder="e.g. 3-6 months" />
          </div>
        </div>
        <div>
          <label className={labelCls} htmlFor="pf-extracted">Last extracted from chat</label>
          <p id="pf-extracted-hint" className="mb-1 text-xs text-[var(--dim)]">When this card was last updated from its source chat. Leave blank if it was never extracted.</p>
          <div className="flex gap-2">
            <input id="pf-extracted" aria-describedby="pf-extracted-hint" {...FIELDS.createProject.lastExtractedAt} type="datetime-local" className={`${inputCls} flex-1`} value={lastExtracted} onChange={(e) => setLastExtracted(e.target.value)} />
            <button type="button" className={smallGhostBtn} onClick={() => setLastExtracted(toDateTimeLocalValue(new Date().toISOString()))}>
              Set to now
            </button>
          </div>
        </div>
        <div>
          <label className={labelCls} htmlFor="pf-why">Why this project? (motivation)</label>
          <textarea id="pf-why" className={inputCls} rows={2} {...FIELDS.createProject.why} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Why it matters, what problem it solves" />
        </div>
        <div>
          <label className={labelCls} htmlFor="pf-success">What does success look like?</label>
          <textarea id="pf-success" className={inputCls} rows={2} {...FIELDS.createProject.successCriteria} value={successCriteria} onChange={(e) => setSuccessCriteria(e.target.value)} placeholder="e.g. First 10 paying customers, or the stall open every weekend" />
        </div>
        <div>
          <label className={labelCls} htmlFor="pf-next">Next action</label>
          <input
            id="pf-next"
            className={inputCls}
            {...FIELDS.createProject.nextAction}
            value={nextAction}
            onChange={(e) => setNextAction(e.target.value)}
            placeholder="The single next thing to do"
          />
        </div>
        <div>
          <label className={labelCls} htmlFor="pf-blocked">Blocked by / waiting on</label>
          <input
            id="pf-blocked"
            className={inputCls}
            {...FIELDS.createProject.blockedBy}
            value={blockedBy}
            onChange={(e) => setBlockedBy(e.target.value)}
            placeholder="e.g. Waiting on budget approval, a supplier reply… (blank = not blocked)"
          />
        </div>
        <div>
          <label className={labelCls} htmlFor="pf-risks">Risks &amp; open questions</label>
          <p id="pf-risks-hint" className="mb-1 text-xs text-[var(--dim)]">
            One risk per line. Start a line with [HIGH], [MED] or [LOW] to label how serious it is - the label shows in colour on the project page, where you can also tap it to change the level.
          </p>
          <textarea
            id="pf-risks"
            className={inputCls}
            aria-describedby="pf-risks-hint"
            rows={3}
            {...FIELDS.createProject.risks}
            value={risks}
            onChange={(e) => setRisks(e.target.value)}
            placeholder="What could go wrong, and what you still need to decide or find out"
          />
        </div>
        <div>
          <label className={labelCls} htmlFor="pf-locked">Locked decisions</label>
          <p id="pf-locked-hint" className="mb-1 text-xs text-[var(--dim)]">
            One per line, shown in the Locked Decisions &amp; Quirk Log panel under Risks. Start a line with a short label and a colon (e.g. &quot;Stack: …&quot;) to bold the label.
          </p>
          <textarea
            id="pf-locked"
            className={inputCls}
            aria-describedby="pf-locked-hint"
            rows={3}
            {...FIELDS.createProject.lockedDecisions}
            value={lockedDecisions}
            onChange={(e) => setLockedDecisions(e.target.value)}
            placeholder="Settled calls that must not be re-opened, one per line"
          />
        </div>
        <div>
          <label className={labelCls} htmlFor="pf-quirks">Quirk log</label>
          <p id="pf-quirks-hint" className="mb-1 text-xs text-[var(--dim)]">
            One per line. Start a line with CRITICAL to surface it as a red warning callout at the top of the panel.
          </p>
          <textarea
            id="pf-quirks"
            className={inputCls}
            aria-describedby="pf-quirks-hint"
            rows={3}
            {...FIELDS.createProject.quirks}
            value={quirks}
            onChange={(e) => setQuirks(e.target.value)}
            placeholder="Known gotchas and quirks of this project, one per line"
          />
        </div>
        <div>
          <label className={labelCls} htmlFor="pf-notes">My notes</label>
          <textarea
            id="pf-notes"
            className={inputCls}
            rows={4}
            {...FIELDS.createProject.notes}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Anything that doesn't fit the fields above"
          />
        </div>
        <FormError message={error} />
        <button type="submit" className={`${primaryBtn} w-full`} disabled={save.isPending}>
          {save.isPending ? "Saving…" : project ? "Save changes" : "Add project"}
        </button>
      </form>
    </Sheet>
  );
}

export function StageForm({
  projectId,
  stage,
  stagePosition,
  stageCount,
  onMoved,
  projectKb,
  onClose,
}: {
  projectId: number;
  stage?: Stage;
  /** Edit mode only: the stage's current 1-based position and the
      project's stage count, for the Stage number move field. */
  stagePosition?: number;
  stageCount?: number;
  /** Called when the save moved the stage to a new position, so the
      caller can bring the moved stage into view. */
  onMoved?: (stageId: number) => void;
  /** The knowledge entries linked to this project - the pick list for
      the stage's "Read for this stage" list. */
  projectKb?: { id: number; title: string }[];
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState(stage?.title ?? "");
  const [whatToDo, setWhatToDo] = useState(stage?.whatToDo ?? "");
  const [how, setHow] = useState(stage?.how ?? "");
  const [whatNotToDo, setWhatNotToDo] = useState(stage?.whatNotToDo ?? "");
  const [outcome, setOutcome] = useState(stage?.outcome ?? "");
  const [targetDate, setTargetDate] = useState(stage?.targetDate ?? "");
  const [durationLabel, setDurationLabel] = useState(stage?.durationLabel ?? "");
  const [status, setStatus] = useState(stage?.status ?? "not_started");
  const [stageNumber, setStageNumber] = useState(
    stagePosition !== undefined ? String(stagePosition) : "",
  );
  const [readKbIds, setReadKbIds] = useState<number[]>(stage?.kbIds ?? []);
  // Create mode only: the new stage's first steps, equipment and
  // resources, filled in here and saved with the stage (the sections
  // render only when creating; in edit mode those pieces are managed
  // inside the stage itself).
  const [stepRows, setStepRows] = useState<string[]>([""]);
  const [equipRows, setEquipRows] = useState<
    { name: string; bucket: "buy_now" | "buy_later" | "dont_buy_yet"; cost: string }[]
  >([{ name: "", bucket: "buy_now", cost: "" }]);
  const [linkRows, setLinkRows] = useState<{ title: string; url: string }[]>([
    { title: "", url: "" },
  ]);
  const [fileRows, setFileRows] = useState<string[]>([""]);
  const [error, setError] = useState<string | null>(null);
  const [titleError, setTitleError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: async () => {
      if (stage) {
        const parsedNumber = Number.parseInt(stageNumber, 10);
        const moveTo =
          stagePosition !== undefined &&
          Number.isFinite(parsedNumber) &&
          parsedNumber !== stagePosition
            ? parsedNumber
            : undefined;
        await api.updateStage({ id: stage.id, title, whatToDo, how, whatNotToDo, outcome, targetDate, durationLabel, status, ...(moveTo !== undefined ? { moveTo } : {}) });
        if (moveTo !== undefined) onMoved?.(stage.id);
        await api.setStageKbLinks({ stageId: stage.id, kbIds: readKbIds });
      } else {
        // Parse the create-only rows up front, so a bad price or URL
        // stops the save before the stage exists.
        const stepTexts = stepRows.map((row) => row.trim().slice(0, 300)).filter(Boolean);
        const equipParsed = equipRows
          .filter((row) => row.name.trim())
          .map((row) => {
            const parsed = row.cost.trim() === "" ? null : Number(row.cost);
            if (parsed !== null && (Number.isNaN(parsed) || parsed < 0)) {
              throw new Error(`Equipment "${row.name.trim()}": price must be a number, or left blank.`);
            }
            return { name: row.name.trim(), bucket: row.bucket, cost: parsed };
          });
        const linkParsed = linkRows
          .filter((row) => row.url.trim())
          .map((row) => {
            const url = row.url.trim();
            let protocol = "";
            try {
              protocol = new URL(url).protocol;
            } catch {
              throw new Error(`Resource link "${url}" is not a valid URL.`);
            }
            if (protocol !== "http:" && protocol !== "https:") {
              throw new Error(`Resource link "${url}" must use http or https.`);
            }
            return { name: row.title.trim() || url.slice(0, 255), url };
          });
        const filePaths = fileRows.map((row) => row.trim()).filter(Boolean);
        const created = await api.createStage({ projectId, title, whatToDo, how, whatNotToDo, outcome, targetDate, durationLabel, status });
        if (readKbIds.length > 0) {
          await api.setStageKbLinks({ stageId: created.id, kbIds: readKbIds });
        }
        for (const text of stepTexts) {
          await api.createChecklistItem({ stageId: created.id, text });
        }
        for (const item of equipParsed) {
          await api.createEquipment({ stageId: created.id, name: item.name, bucket: item.bucket, cost: item.cost });
        }
        for (const link of linkParsed) {
          await api.createWebResource({ projectId, name: link.name, url: link.url, stageIds: [created.id] });
        }
        for (const path of filePaths) {
          await api.createFileReference({ projectId, path, stageIds: [created.id] });
        }
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries();
      onClose();
    },
    onError: (e) => setError(errMsg(e)),
  });

  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    if (!title.trim()) {
      setTitleError("Stage title is required.");
      ev.currentTarget.querySelector<HTMLInputElement>("#sf-title")?.focus();
      return;
    }
    setTitleError(null);
    save.mutate();
  };

  return (
    <Sheet title={stage ? "Edit stage" : "Add stage"} onClose={onClose}>
      <form onSubmit={submit} {...validationHandlers} className="space-y-3">
        <div>
          <label className={labelCls} htmlFor="sf-title">Stage title</label>
          <input
            id="sf-title"
            className={inputCls}
            {...FIELDS.createStage.title}
            required
            pattern=".*\S.*"
            title="Enter at least one non-space character."
            aria-invalid="false"
            data-error="sf-title-error"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              if (e.currentTarget.validity.valid) setTitleError(null);
            }}
            onBlur={(e) => {
              if (!e.currentTarget.validity.valid) setTitleError("Stage title is required.");
            }}
            onInvalid={() => setTitleError("Stage title is required.")}
            placeholder="e.g. Stage 1 - Set up the basics"
          />
          {titleError && <FormError id="sf-title-error" announce={false} message={titleError} />}
        </div>
        {stage && stagePosition !== undefined && (
          <div>
            <label className={labelCls} htmlFor="sf-number">Stage number</label>
            <input
              id="sf-number"
              type="number"
              min={1}
              max={stageCount}
              className={inputCls}
              value={stageNumber}
              onChange={(e) => setStageNumber(e.target.value)}
            />
            <p className="mt-1 text-xs text-[var(--dim)]">
              Position in the roadmap - stage {stagePosition} of {stageCount}. Change the number to move this stage; the others shift to fill.
            </p>
          </div>
        )}
        <div>
          <label className={labelCls} htmlFor="sf-what">What to do</label>
          <textarea
            id="sf-what"
            className={inputCls}
            rows={3}
            {...FIELDS.createStage.whatToDo}
            value={whatToDo}
            onChange={(e) => setWhatToDo(e.target.value)}
          />
        </div>
        <div>
          <label className={labelCls} htmlFor="sf-how">How</label>
          <textarea
            id="sf-how"
            className={inputCls}
            rows={3}
            {...FIELDS.createStage.how}
            value={how}
            onChange={(e) => setHow(e.target.value)}
          />
        </div>
        <div>
          <label className={labelCls} htmlFor="sf-dont">What NOT to do</label>
          <textarea
            id="sf-dont"
            className={inputCls}
            rows={2}
            {...FIELDS.createStage.whatNotToDo}
            value={whatNotToDo}
            onChange={(e) => setWhatNotToDo(e.target.value)}
            placeholder="Traps to avoid at this stage"
          />
        </div>
        <div>
          <label className={labelCls} htmlFor="sf-outcome">Outcome - what done looks like</label>
          <textarea id="sf-outcome" className={inputCls} rows={2} {...FIELDS.createStage.outcome} value={outcome} onChange={(e) => setOutcome(e.target.value)} placeholder="How you'll know this stage is finished" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelCls} htmlFor="sf-target">Target date</label>
            <input id="sf-target" type="date" className={inputCls} {...FIELDS.createStage.targetDate} value={targetDate} onChange={(e) => setTargetDate(e.target.value)} />
          </div>
          <div>
            <label className={labelCls} htmlFor="sf-duration">Rough duration</label>
            <input id="sf-duration" className={inputCls} {...FIELDS.createStage.durationLabel} value={durationLabel} onChange={(e) => setDurationLabel(e.target.value)} placeholder="e.g. 2 weeks, 1 month" />
          </div>
        </div>
        <div>
          <label className={labelCls} htmlFor="sf-status">Stage status</label>
          <select
            id="sf-status"
            className={inputCls}
            value={status}
            onChange={(e) => setStatus(e.target.value as typeof status)}
          >
            <option value="not_started">Not started</option>
            <option value="current">Current stage</option>
            <option value="done">Done</option>
          </select>
        </div>
        <fieldset aria-describedby="sf-kb-hint">
          <legend className={labelCls}>Read for this stage</legend>
          <p id="sf-kb-hint" className="mb-1.5 text-xs text-[var(--dim)]">
            Knowledge to read while working on this stage. Tick the entries that
            belong here - they show inside the stage and open on the Knowledge tab.
          </p>
          {projectKb && projectKb.length > 0 ? (
            <ul className="space-y-1">
              {projectKb.map((entry) => (
                <li key={entry.id}>
                  <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-[var(--border)] px-3 py-2">
                    <input
                      type="checkbox"
                      className="h-6 w-6 shrink-0 accent-[var(--text)]"
                      checked={readKbIds.includes(entry.id)}
                      onChange={(e) =>
                        setReadKbIds((prev) =>
                          e.target.checked
                            ? [...prev, entry.id]
                            : prev.filter((id) => id !== entry.id),
                        )
                      }
                    />
                    <span className="min-w-0 flex-1 text-sm leading-snug text-[var(--text)]">
                      {entry.title}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-[var(--dim)]">
              No knowledge is linked to this project yet - link entries to the
              project first, then they can be picked here.
            </p>
          )}
        </fieldset>
        {!stage && (
          <>
            <fieldset>
              <legend className={labelCls}>Checklist steps</legend>
              <p className="mb-1.5 text-xs text-[var(--dim)]">
                The stage&apos;s steps, saved in order. Write each as
                &quot;Title - description&quot;, or just a description - the
                title is optional. Empty rows are ignored.
              </p>
              <div className="space-y-2">
                {stepRows.map((row, i) => (
                  <div key={i} className="flex gap-2">
                    <input
                      className={inputCls}
                      value={row}
                      maxLength={300}
                      placeholder={`Step ${i + 1}`}
                      aria-label={`Checklist step ${i + 1}`}
                      onChange={(e) =>
                        setStepRows((prev) => prev.map((r, j) => (j === i ? e.target.value : r)))
                      }
                    />
                    <button
                      type="button"
                      className={smallGhostBtn}
                      aria-label={`Remove step ${i + 1}`}
                      onClick={() => setStepRows((prev) => prev.filter((_, j) => j !== i))}
                    >
                      <X size={14} aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
              <button
                type="button"
                className={`${smallGhostBtn} mt-2`}
                onClick={() => setStepRows((prev) => [...prev, ""])}
              >
                + Add step
              </button>
            </fieldset>
            <fieldset>
              <legend className={labelCls}>Equipment</legend>
              <p className="mb-1.5 text-xs text-[var(--dim)]">
                Things this stage needs, with their bucket and price. Empty
                rows are ignored.
              </p>
              <div className="space-y-2">
                {equipRows.map((row, i) => (
                  <div key={i} className="flex gap-2">
                    <input
                      className={`${inputCls} min-w-0 flex-1`}
                      value={row.name}
                      maxLength={200}
                      placeholder="Item name"
                      aria-label={`Equipment ${i + 1} name`}
                      onChange={(e) =>
                        setEquipRows((prev) =>
                          prev.map((r, j) => (j === i ? { ...r, name: e.target.value } : r)),
                        )
                      }
                    />
                    <select
                      className={`${inputCls} w-32 shrink-0`}
                      value={row.bucket}
                      aria-label={`Equipment ${i + 1} bucket`}
                      onChange={(e) =>
                        setEquipRows((prev) =>
                          prev.map((r, j) =>
                            j === i
                              ? { ...r, bucket: e.target.value as typeof r.bucket }
                              : r,
                          ),
                        )
                      }
                    >
                      <option value="buy_now">Buy Now</option>
                      <option value="buy_later">Buy Later</option>
                      <option value="dont_buy_yet">Don&apos;t Buy Yet</option>
                    </select>
                    <input
                      className={`${inputCls} w-24 shrink-0`}
                      value={row.cost}
                      inputMode="decimal"
                      placeholder="Price"
                      aria-label={`Equipment ${i + 1} price`}
                      onChange={(e) =>
                        setEquipRows((prev) =>
                          prev.map((r, j) => (j === i ? { ...r, cost: e.target.value } : r)),
                        )
                      }
                    />
                    <button
                      type="button"
                      className={smallGhostBtn}
                      aria-label={`Remove equipment ${i + 1}`}
                      onClick={() => setEquipRows((prev) => prev.filter((_, j) => j !== i))}
                    >
                      <X size={14} aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
              <button
                type="button"
                className={`${smallGhostBtn} mt-2`}
                onClick={() =>
                  setEquipRows((prev) => [...prev, { name: "", bucket: "buy_now", cost: "" }])
                }
              >
                + Add equipment
              </button>
            </fieldset>
            <fieldset>
              <legend className={labelCls}>Resources</legend>
              <p className="mb-1.5 text-xs text-[var(--dim)]">
                Links and files for this stage. Files are referenced by
                path only - never copied. Empty rows are ignored.
              </p>
              <p className={`${labelCls} mt-2`}>Web links</p>
              <div className="space-y-2">
                {linkRows.map((row, i) => (
                  <div key={i} className="flex gap-2">
                    <input
                      className={`${inputCls} min-w-0 flex-1`}
                      value={row.title}
                      maxLength={255}
                      placeholder="Link title"
                      aria-label={`Resource link ${i + 1} title`}
                      onChange={(e) =>
                        setLinkRows((prev) =>
                          prev.map((r, j) => (j === i ? { ...r, title: e.target.value } : r)),
                        )
                      }
                    />
                    <input
                      className={`${inputCls} min-w-0 flex-1`}
                      value={row.url}
                      maxLength={2000}
                      placeholder="https://..."
                      aria-label={`Resource link ${i + 1} URL`}
                      onChange={(e) =>
                        setLinkRows((prev) =>
                          prev.map((r, j) => (j === i ? { ...r, url: e.target.value } : r)),
                        )
                      }
                    />
                    <button
                      type="button"
                      className={smallGhostBtn}
                      aria-label={`Remove link ${i + 1}`}
                      onClick={() => setLinkRows((prev) => prev.filter((_, j) => j !== i))}
                    >
                      <X size={14} aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
              <button
                type="button"
                className={`${smallGhostBtn} mt-2`}
                onClick={() => setLinkRows((prev) => [...prev, { title: "", url: "" }])}
              >
                + Add link
              </button>
              <p className={`${labelCls} mt-4`}>Files</p>
              <div className="space-y-2">
                {fileRows.map((row, i) => (
                  <div key={i} className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <FilePathInput
                        id={`sf-file-${i}`}
                        value={row}
                        onChange={(path) =>
                          setFileRows((prev) => prev.map((r, j) => (j === i ? path : r)))
                        }
                      />
                    </div>
                    <button
                      type="button"
                      className={smallGhostBtn}
                      aria-label={`Remove file ${i + 1}`}
                      onClick={() => setFileRows((prev) => prev.filter((_, j) => j !== i))}
                    >
                      <X size={14} aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
              <button
                type="button"
                className={`${smallGhostBtn} mt-2`}
                onClick={() => setFileRows((prev) => [...prev, ""])}
              >
                + Add file
              </button>
            </fieldset>
          </>
        )}
        <FormError message={error} />
        <button type="submit" className={`${primaryBtn} w-full`} disabled={save.isPending}>
          {save.isPending ? "Saving…" : stage ? "Save changes" : "Add stage"}
        </button>
      </form>
    </Sheet>
  );
}

export function EquipmentForm({
  stageId,
  item,
  onClose,
}: {
  stageId: number;
  item?: Equipment;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(item?.name ?? "");
  const [bucket, setBucket] = useState(item?.bucket ?? "buy_now");
  const [cost, setCost] = useState(item?.cost != null ? String(item.cost) : "");
  const [actualCost, setActualCost] = useState(item?.actualCost != null ? String(item.actualCost) : "");
  const [note, setNote] = useState(item?.note ?? "");
  const [supplier, setSupplier] = useState(item?.supplier ?? "");
  const [link, setLink] = useState(item?.link ?? "");
  const [quantity, setQuantity] = useState(item?.quantity != null ? String(item.quantity) : "1");
  const [error, setError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: async () => {
      const parsed = cost.trim() === "" ? null : Number(cost);
      if (parsed !== null && (Number.isNaN(parsed) || parsed < 0)) {
        throw new Error("Estimated cost must be a number, or left blank.");
      }
      const parsedActual = actualCost.trim() === "" ? null : Number(actualCost);
      if (parsedActual !== null && (Number.isNaN(parsedActual) || parsedActual < 0)) {
        throw new Error("Actual cost must be a number, or left blank.");
      }
      const qty = Math.max(1, Math.floor(Number(quantity) || 1));
      if (item) {
        await api.updateEquipment({ id: item.id, name, bucket, cost: parsed, actualCost: parsedActual, note, supplier, link, quantity: qty });
      } else {
        await api.createEquipment({ stageId, name, bucket, cost: parsed, actualCost: parsedActual, note, supplier, link, quantity: qty });
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries();
      onClose();
    },
    onError: (e) => setError(errMsg(e)),
  });

  const remove = useMutation({
    mutationFn: async () => {
      if (item) await api.deleteEquipment({ id: item.id });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries();
      onClose();
    },
    onError: (e) => setError(errMsg(e)),
  });

  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    if (!name.trim()) {
      setNameError("Equipment name is required.");
      ev.currentTarget.querySelector<HTMLInputElement>("#ef-name")?.focus();
      return;
    }
    setNameError(null);
    save.mutate();
  };

  return (
    <Sheet title={item ? "Edit equipment" : "Add equipment"} onClose={onClose}>
      <form onSubmit={submit} {...validationHandlers} className="space-y-3">
        <div>
          <label className={labelCls} htmlFor="ef-name">Equipment</label>
          <input
            id="ef-name"
            className={inputCls}
            {...FIELDS.createEquipment.name}
            required
            pattern=".*\S.*"
            title="Enter at least one non-space character."
            aria-invalid="false"
            data-error="ef-name-error"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (e.currentTarget.validity.valid) setNameError(null);
            }}
            onBlur={(e) => {
              if (!e.currentTarget.validity.valid) setNameError("Equipment name is required.");
            }}
            onInvalid={() => setNameError("Equipment name is required.")}
            placeholder="e.g. Portable card reader"
          />
          {nameError && <FormError id="ef-name-error" announce={false} message={nameError} />}
        </div>
        <div>
          <label className={labelCls} htmlFor="ef-bucket">When to buy</label>
          <select
            id="ef-bucket"
            className={inputCls}
            value={bucket}
            onChange={(e) => setBucket(e.target.value as typeof bucket)}
          >
            <option value="buy_now">Buy now - needed for this stage</option>
            <option value="buy_later">Buy later - only once this stage works</option>
            <option value="dont_buy_yet">Don&apos;t buy yet - hold off for now</option>
          </select>
          <p className="mt-1.5">
            <BucketBadge bucket={bucket} />
          </p>
        </div>
        <p id="ef-cost-hint" className="mb-1 text-xs text-[var(--dim)]">
          Estimated is the price you expect; actual is what you really paid. The
          difference shows on the stage&apos;s budget strip.
        </p>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelCls} htmlFor="ef-cost">Estimated cost</label>
            <input
              id="ef-cost"
              className={`${inputCls} tnum`}
              inputMode="decimal"
              aria-describedby="ef-cost-hint"
              {...FIELDS.createEquipment.cost}
              value={cost}
              onChange={(e) => setCost(e.target.value)}
              placeholder="Expected price"
            />
          </div>
          <div>
            <label className={labelCls} htmlFor="ef-actual">Actual paid</label>
            <input
              id="ef-actual"
              className={`${inputCls} tnum`}
              inputMode="decimal"
              aria-describedby="ef-cost-hint"
              {...FIELDS.createEquipment.actualCost}
              value={actualCost}
              onChange={(e) => setActualCost(e.target.value)}
              placeholder="After buying"
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelCls} htmlFor="ef-qty">Quantity</label>
            <input id="ef-qty" className={`${inputCls} tnum`} inputMode="numeric" {...FIELDS.createEquipment.quantity} value={quantity} onChange={(e) => setQuantity(e.target.value)} />
          </div>
          <div>
            <label className={labelCls} htmlFor="ef-supplier">Supplier / shop</label>
            <input id="ef-supplier" className={inputCls} {...FIELDS.createEquipment.supplier} value={supplier} onChange={(e) => setSupplier(e.target.value)} placeholder="e.g. Local supplier, online store" />
          </div>
        </div>
        <div>
          <label className={labelCls} htmlFor="ef-link">Link (optional)</label>
          <input id="ef-link" className={inputCls} {...FIELDS.createEquipment.link} value={link} onChange={(e) => setLink(e.target.value)} placeholder="Product page URL" />
        </div>
        <div>
          <label className={labelCls} htmlFor="ef-note">Note</label>
          <input
            id="ef-note"
            className={inputCls}
            {...FIELDS.createEquipment.note}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Model, shop, why this one…"
          />
        </div>
        <FormError message={error} />
        <button type="submit" className={`${primaryBtn} w-full`} disabled={save.isPending}>
          {save.isPending ? "Saving…" : item ? "Save changes" : "Add equipment"}
        </button>
        {item && (
          <div className="flex justify-center pt-1">
            <ConfirmDelete
              label="Delete this equipment"
              pending={remove.isPending}
              onConfirm={() => remove.mutate()}
            />
          </div>
        )}
      </form>
    </Sheet>
  );
}

export function KbForm({
  entry,
  projects,
  onClose,
}: {
  entry?: KbEntry;
  projects: { id: number; name: string }[];
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState(entry?.title ?? "");
  const [body, setBody] = useState(entry?.body ?? "");
  const [linked, setLinked] = useState<number[]>(entry?.projectIds ?? []);
  const [error, setError] = useState<string | null>(null);
  const [titleError, setTitleError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: async () => {
      if (entry) {
        await api.updateKb({ id: entry.id, title, body, projectIds: linked });
      } else {
        await api.createKb({ title, body, projectIds: linked });
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries();
      onClose();
    },
    onError: (e) => setError(errMsg(e)),
  });

  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    if (!title.trim()) {
      setTitleError("Knowledge title is required.");
      ev.currentTarget.querySelector<HTMLInputElement>("#kf-title")?.focus();
      return;
    }
    setTitleError(null);
    save.mutate();
  };

  const toggleLink = (id: number) =>
    setLinked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  return (
    <Sheet title={entry ? "Edit knowledge" : "Add knowledge"} onClose={onClose}>
      <form onSubmit={submit} {...validationHandlers} className="space-y-3">
        <div>
          <label className={labelCls} htmlFor="kf-title">Title</label>
          <input
            id="kf-title"
            className={inputCls}
            {...FIELDS.createKb.title}
            required
            pattern=".*\S.*"
            title="Enter at least one non-space character."
            aria-invalid="false"
            data-error="kf-title-error"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              if (e.currentTarget.validity.valid) setTitleError(null);
            }}
            onBlur={(e) => {
              if (!e.currentTarget.validity.valid) setTitleError("Knowledge title is required.");
            }}
            onInvalid={() => setTitleError("Knowledge title is required.")}
            placeholder="e.g. Getting started basics"
          />
          {titleError && <FormError id="kf-title-error" announce={false} message={titleError} />}
        </div>
        <div>
          <label className={labelCls} htmlFor="kf-body">Know-how</label>
          <p id="kf-body-hint" className="mb-1 text-xs text-[var(--dim)]">
            Start with the takeaways - they show highlighted on the card. Add
            the full detail below, such as checklists, prices, and examples.
          </p>
          <textarea
            id="kf-body"
            className={inputCls}
            aria-describedby="kf-body-hint"
            rows={6}
            {...FIELDS.createKb.body}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Add reusable know-how, examples, and details."
          />
        </div>
        {projects.length > 0 && (
          <fieldset>
            <legend className={labelCls}>Applies to projects</legend>
            <div className="space-y-1">
              {projects.map((p) => (
                <label
                  key={p.id}
                  className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-sm text-[var(--text)]"
                >
                  <input
                    type="checkbox"
                    className="h-6 w-6 accent-[var(--text)]"
                    checked={linked.includes(p.id)}
                    onChange={() => toggleLink(p.id)}
                  />
                  {p.name}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <FormError message={error} />
        <button type="submit" className={`${primaryBtn} w-full`} disabled={save.isPending}>
          {save.isPending ? "Saving…" : entry ? "Save changes" : "Add knowledge"}
        </button>
      </form>
    </Sheet>
  );
}
