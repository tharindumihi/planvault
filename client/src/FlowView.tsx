import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
ArrowLeft,
ArrowRight,
Box,
Check,
CircleDot,
ClipboardCheck,
Cog,
FileDown,
FlaskConical,
Hammer,
Layers,
Lightbulb,
Package,
PenTool,
Printer,
Repeat,
RotateCcw,
Ruler,
Spline,
Workflow,
Wrench,
type LucideIcon,
} from "lucide-react";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import {
ConfirmDelete,
FormError,
ProgressBar,
Sheet,
ghostBtn,
inputCls,
labelCls,
primaryBtn,
smallGhostBtn,
} from "./ui";

const FIELDS = actionFields<typeof Actions>();

type Flow = ApiResponse<typeof api, "getProject">["flows"][number];
type FlowStep = Flow["steps"][number];
type Stage = ApiResponse<typeof api, "getProject">["stages"][number];

/** Step icons, picked per step in the step form. The key is stored on the
    step; an empty or unknown key falls back to the step number. */
const STEP_ICONS: Record<string, LucideIcon> = {
  sketch: PenTool,
  extrude: Box,
  holes: CircleDot,
  fillets: Spline,
  export: FileDown,
  print: Printer,
  test: FlaskConical,
  modify: Wrench,
  loop: RotateCcw,
  layers: Layers,
  measure: Ruler,
  settings: Cog,
  package: Package,
  repeat: Repeat,
  build: Hammer,
  idea: Lightbulb,
  check: ClipboardCheck,
};

const STEP_ICON_OPTIONS: { key: string; label: string }[] = [
  { key: "", label: "Step number (no icon)" },
  { key: "sketch", label: "Sketch / draw" },
  { key: "extrude", label: "Shape / extrude" },
  { key: "holes", label: "Hole" },
  { key: "fillets", label: "Curve / fillet" },
  { key: "export", label: "Export / file" },
  { key: "print", label: "Print" },
  { key: "test", label: "Test / experiment" },
  { key: "modify", label: "Modify / tools" },
  { key: "loop", label: "Loop back" },
  { key: "layers", label: "Layers" },
  { key: "measure", label: "Measure" },
  { key: "settings", label: "Settings" },
  { key: "package", label: "Package" },
  { key: "repeat", label: "Repeat" },
  { key: "build", label: "Build / make" },
  { key: "idea", label: "Idea" },
  { key: "check", label: "Checklist" },
];

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : "Something went wrong. Try again.";
}

function segBtn(active: boolean): string {
  return `inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium ${
    active
      ? "border-[var(--text)] bg-[var(--text)] text-[var(--bg)]"
      : "border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
  }`;
}

/** The workflows that live inside one stage, rendered in the stage's
    expanded view: each flow keeps its full interactive card (tappable
    steps, advance, loop counting), and a new workflow added here is
    assigned to this stage. */
export function StageFlows({
  projectId,
  stageId,
  flows,
  onError,
}: {
  projectId: number;
  stageId: number;
  flows: Flow[];
  onError: (message: string) => void;
}) {
  const [flowForm, setFlowForm] = useState<{ flow?: Flow } | null>(null);
  if (flows.length === 0) {
    return (
      <div className="mt-6">
        <button type="button" className={smallGhostBtn} onClick={() => setFlowForm({})}>
          + Add workflow to this stage
        </button>
        {flowForm && (
          <FlowForm
            projectId={projectId}
            stageId={stageId}
            flow={flowForm.flow}
            onClose={() => setFlowForm(null)}
          />
        )}
      </div>
    );
  }
  return (
    <div className="mt-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-display text-sm font-bold text-[var(--text)]">
          Workflow{flows.length === 1 ? "" : "s"} for this stage
        </p>
        <button type="button" className={smallGhostBtn} onClick={() => setFlowForm({})}>
          + Add workflow
        </button>
      </div>
      <div className="mt-3 space-y-4">
        {flows.map((flow) => (
          <FlowCard
            key={flow.id}
            flow={flow}
            onError={onError}
            onEditFlow={() => setFlowForm({ flow })}
          />
        ))}
      </div>

      {flowForm && (
        <FlowForm
          projectId={projectId}
          stageId={stageId}
          flow={flowForm.flow}
          onClose={() => setFlowForm(null)}
        />
      )}
    </div>
  );
}

/** Project-wide workflow library. Stage cards keep their in-context
    controls, while this view makes every saved flow discoverable from
    one place and gives new project flows a visible home. */
export function ProjectFlows({
  projectId,
  flows,
  stages,
  onError,
}: {
  projectId: number;
  flows: Flow[];
  stages: Stage[];
  onError: (message: string) => void;
}) {
  const [flowForm, setFlowForm] = useState<{ flow?: Flow } | null>(null);
  const stepCount = flows.reduce((total, flow) => total + flow.steps.length, 0);
  const doneCount = flows.reduce(
    (total, flow) => total + flow.steps.filter((step) => step.status === "done").length,
    0,
  );
  const openFlowCount = flows.filter(
    (flow) => flow.steps.length > 0 && flow.steps.some((step) => step.status !== "done"),
  ).length;

  return (
    <div
      role="tabpanel"
      aria-labelledby={`project-${projectId}-flows-tab`}
      tabIndex={0}
      className="mt-5 space-y-4"
    >
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--teal-bg)] text-[var(--teal)]">
              <Workflow size={21} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="font-display text-xl font-extrabold tracking-tight text-[var(--text)]">
                Interactive workflows
              </h2>
              <p className="mt-1 max-w-[70ch] text-sm leading-relaxed text-[var(--dim)]">
                Save useful chat workflows here as guided steps. Open a step to read its details,
                update progress, and follow the sequence without searching through stage notes.
              </p>
            </div>
          </div>
          {flows.length > 0 && (
            <button
              type="button"
              className={`${smallGhostBtn} gap-1.5 border-[var(--teal-solid)] font-semibold text-[var(--teal)]`}
              onClick={() => setFlowForm({})}
            >
              <Workflow size={16} aria-hidden="true" />
              Add workflow
            </button>
          )}
        </div>

        {flows.length > 0 && (
          <dl className="mt-5 grid grid-cols-3 gap-2 border-t border-[var(--border)] pt-4 sm:gap-3">
            <div className="rounded-xl bg-[var(--surface-alt)] p-3">
              <dt className="text-xs font-medium text-[var(--dim)]">Saved flows</dt>
              <dd className="tnum mt-1 font-display text-xl font-extrabold text-[var(--text)]">{flows.length}</dd>
            </div>
            <div className="rounded-xl bg-[var(--surface-alt)] p-3">
              <dt className="text-xs font-medium text-[var(--dim)]">Open flows</dt>
              <dd className="tnum mt-1 font-display text-xl font-extrabold text-[var(--text)]">{openFlowCount}</dd>
            </div>
            <div className="rounded-xl bg-[var(--surface-alt)] p-3">
              <dt className="text-xs font-medium text-[var(--dim)]">Steps completed</dt>
              <dd className="tnum mt-1 font-display text-xl font-extrabold text-[var(--text)]">
                {doneCount}<span className="text-sm font-semibold text-[var(--dim)]"> / {stepCount}</span>
              </dd>
            </div>
          </dl>
        )}
      </section>

      {flows.length === 0 ? (
        <section className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-5 py-10 text-center">
          <p className="font-display text-lg font-bold text-[var(--text)]">No workflows saved yet</p>
          <p className="mx-auto mt-1 max-w-[55ch] text-sm leading-relaxed text-[var(--dim)]">
            Bring over an ordered flow from a chat: give it a title, a short purpose, and paste one
            step per line. You can add step details and loop-backs after saving it.
          </p>
          <button
            type="button"
            className={`${smallGhostBtn} mt-4 gap-1.5 border-[var(--teal-solid)] font-semibold text-[var(--teal)]`}
            onClick={() => setFlowForm({})}
          >
            <Workflow size={16} aria-hidden="true" />
            Create the first flow
          </button>
        </section>
      ) : (
        <div className="space-y-4">
          {flows.map((flow) => {
            const stage = stages.find((item) => item.id === flow.stageId);
            return (
              <section key={flow.id} aria-label={`${flow.title} workflow`}>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1">
                  <p className="text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">
                    {stage ? stage.title : "Project-wide flow"}
                  </p>
                  <p className="text-xs text-[var(--dim)]">
                    {flow.steps.length} {flow.steps.length === 1 ? "step" : "steps"}
                  </p>
                </div>
                <FlowCard
                  flow={flow}
                  onError={onError}
                  onEditFlow={() => setFlowForm({ flow })}
                />
              </section>
            );
          })}
        </div>
      )}

      {flowForm && (
        <FlowForm
          projectId={projectId}
          stageId={flowForm.flow?.stageId ?? undefined}
          flow={flowForm.flow}
          onClose={() => setFlowForm(null)}
        />
      )}
    </div>
  );
}

export function FlowCard({
  flow,
  onError,
  onEditFlow,
}: {
  flow: Flow;
  onError: (message: string) => void;
  onEditFlow: () => void;
}) {
  const queryClient = useQueryClient();
  const invalidate = () => void queryClient.invalidateQueries();
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [stepForm, setStepForm] = useState<{ step?: FlowStep } | null>(null);

  const advance = useMutation({
    mutationFn: () => api.advanceFlow({ flowId: flow.id }),
    onSuccess: invalidate,
    onError: (e) => onError(errMsg(e)),
  });
  const reset = useMutation({
    mutationFn: () => api.resetFlow({ flowId: flow.id }),
    onSuccess: invalidate,
    onError: (e) => onError(errMsg(e)),
  });
  const deleteFlow = useMutation({
    mutationFn: () => api.deleteFlow({ id: flow.id }),
    onSuccess: invalidate,
    onError: (e) => onError(errMsg(e)),
  });
  const setStatus = useMutation({
    mutationFn: (args: { id: number; status: FlowStep["status"] }) =>
      api.setFlowStepStatus(args),
    onSuccess: invalidate,
    onError: (e) => onError(errMsg(e)),
  });
  const moveStep = useMutation({
    mutationFn: (args: { id: number; direction: "up" | "down" }) => api.moveFlowStep(args),
    onSuccess: invalidate,
    onError: (e) => onError(errMsg(e)),
  });
  const deleteStep = useMutation({
    mutationFn: (id: number) => api.deleteFlowStep({ id }),
    onSuccess: () => {
      invalidate();
      setSelectedId(null);
    },
    onError: (e) => onError(errMsg(e)),
  });

  const steps = flow.steps;
  const doneCount = steps.filter((s) => s.status === "done").length;
  const current =
    steps.find((s) => s.status === "doing") ?? steps.find((s) => s.status !== "done");
  const allDone = steps.length > 0 && doneCount === steps.length;
  const loopStep = steps.find((s) => s.loopBack);
  const selected = selectedId != null ? steps.find((s) => s.id === selectedId) : undefined;
  const selectedIndex = selected ? steps.findIndex((s) => s.id === selected.id) : -1;

  return (
    <section
      aria-label={flow.title}
      className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="flex flex-wrap items-center gap-2 font-display text-lg font-bold tracking-tight text-[var(--text)]">
            <Repeat size={18} aria-hidden="true" className="shrink-0 text-[var(--dim)]" />
            {flow.title}
            {flow.loops > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--success-bg)] px-2 py-0.5 text-xs font-bold text-[var(--success)]">
                <RotateCcw size={12} aria-hidden="true" />
                {flow.loops} loop{flow.loops === 1 ? "" : "s"} done
              </span>
            )}
          </h3>
          {flow.note && (
            <p className="mt-1 max-w-[75ch] text-sm text-[var(--dim)]">{flow.note}</p>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <button type="button" className={smallGhostBtn} onClick={() => setStepForm({})}>
            + Add step
          </button>
          <button type="button" className={smallGhostBtn} onClick={onEditFlow}>
            Edit flow
          </button>
        </div>
      </div>

      {steps.length > 0 && (
        <div className="mt-3">
          <div className="mb-1.5 flex items-baseline justify-between gap-3">
            <p className="text-xs font-semibold text-[var(--dim)]">
              {doneCount} of {steps.length} steps done
              {current && !allDone && (
                <>
                  {" "}· now on{" "}
                  <span className="font-bold text-[var(--text)]">{current.title}</span>
                </>
              )}
            </p>
            {flow.loops > 0 && (
              <p className="text-xs text-[var(--dim)]">Loop {flow.loops + 1} in progress</p>
            )}
          </div>
          <ProgressBar percent={Math.round((doneCount / steps.length) * 100)} />
        </div>
      )}

      {steps.length === 0 ? (
        <p className="mt-3 rounded-md border border-dashed border-[var(--border)] px-3 py-2 text-sm text-[var(--dim)]">
          No steps yet - add the first step of the process.
        </p>
      ) : (
        <ol className="mt-4 flex flex-wrap items-center gap-y-3" aria-label={`${flow.title} steps`}>
          {steps.map((step, i) => (
            <li key={step.id} className="flex items-center">
              <FlowNode
                step={step}
                index={i}
                selected={selectedId === step.id}
                onSelect={() => setSelectedId(selectedId === step.id ? null : step.id)}
              />
              {i < steps.length - 1 && (
                <span aria-hidden="true" className="mx-1 shrink-0 text-[var(--dim)]">
                  <ArrowRight size={18} />
                </span>
              )}
            </li>
          ))}
        </ol>
      )}

      {loopStep && (
        <p className="mt-3 flex items-start gap-2 rounded-md border border-dashed border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2 text-xs text-[var(--dim)]">
          <RotateCcw size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
          <span>
            <span className="font-semibold text-[var(--text)]">{loopStep.title}</span> loops
            back to the start - finishing it restarts the flow and counts one full loop.
          </span>
        </p>
      )}

      {/* Advance / completion bar */}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {current && (
          <button
            type="button"
            className={`${ghostBtn} border-[var(--teal-solid)] font-semibold text-[var(--teal)]`}
            disabled={advance.isPending}
            onClick={() => advance.mutate()}
          >
            {current.loopBack ? (
              <>
                <RotateCcw size={16} aria-hidden="true" />
                Finish “{current.title}” - complete loop {flow.loops + 1} &amp; restart
              </>
            ) : (
              <>
                <Check size={16} aria-hidden="true" />
                Done: {current.title} - next step
              </>
            )}
          </button>
        )}
        {allDone && (
          <p className="inline-flex items-center gap-1.5 rounded-md bg-[var(--success-bg)] px-3 py-2 text-sm font-semibold text-[var(--success)]">
            <Check size={16} strokeWidth={3} aria-hidden="true" />
            Flow complete - every step done.
          </p>
        )}
        {steps.length > 0 && (
          <button
            type="button"
            className={smallGhostBtn}
            disabled={reset.isPending}
            onClick={() => reset.mutate()}
          >
            <RotateCcw size={14} aria-hidden="true" /> Restart flow
          </button>
        )}
      </div>

      {/* Selected step detail */}
      {selected && (
        <div className="mt-3 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5">
          <div className="flex items-start justify-between gap-2">
            <p className="font-display text-sm font-bold text-[var(--text)]">
              Step {selectedIndex + 1} of {steps.length} · {selected.title}
            </p>
            <button
              type="button"
              className={smallGhostBtn}
              onClick={() => setSelectedId(null)}
            >
              Close
            </button>
          </div>
          {selected.detail ? (
            <p className="mt-1 max-w-[75ch] whitespace-pre-wrap text-sm text-[var(--text)]">
              {selected.detail}
            </p>
          ) : (
            <p className="mt-1 text-sm text-[var(--dim)]">
              No detail written for this step yet - edit the step to add what to watch for.
            </p>
          )}
          {selected.loopBack && (
            <p className="mt-1 flex items-center gap-1 text-xs font-semibold text-[var(--dim)]">
              <RotateCcw size={12} aria-hidden="true" /> This step loops the flow back to
              the start.
            </p>
          )}
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">
              Status
            </span>
            {(
              [
                { key: "todo", label: "To do" },
                { key: "doing", label: "Doing" },
                { key: "done", label: "Done" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                aria-pressed={selected.status === opt.key}
                className={segBtn(selected.status === opt.key)}
                onClick={() => setStatus.mutate({ id: selected.id, status: opt.key })}
              >
                {opt.label}
              </button>
            ))}
            <span className="mx-1 hidden h-6 w-px bg-[var(--border)] sm:block" aria-hidden="true" />
            <button
              type="button"
              className={smallGhostBtn}
              aria-label={`Move ${selected.title} earlier`}
              disabled={selectedIndex <= 0}
              onClick={() => moveStep.mutate({ id: selected.id, direction: "up" })}
            >
              <ArrowLeft size={14} aria-hidden="true" />
            </button>
            <button
              type="button"
              className={smallGhostBtn}
              aria-label={`Move ${selected.title} later`}
              disabled={selectedIndex >= steps.length - 1}
              onClick={() => moveStep.mutate({ id: selected.id, direction: "down" })}
            >
              <ArrowRight size={14} aria-hidden="true" />
            </button>
            <button
              type="button"
              className={smallGhostBtn}
              onClick={() => setStepForm({ step: selected })}
            >
              Edit step
            </button>
            <ConfirmDelete
              label="Delete step"
              pending={deleteStep.isPending}
              onConfirm={() => deleteStep.mutate(selected.id)}
            />
          </div>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-3">
        <ConfirmDelete
          label="Delete flow"
          pending={deleteFlow.isPending}
          onConfirm={() => deleteFlow.mutate()}
        />
      </div>

      {stepForm && (
        <StepForm
          flowId={flow.id}
          step={stepForm.step}
          onClose={() => setStepForm(null)}
        />
      )}
    </section>
  );
}

function FlowNode({
  step,
  index,
  selected,
  onSelect,
}: {
  step: FlowStep;
  index: number;
  selected: boolean;
  onSelect: () => void;
}) {
  const Icon = STEP_ICONS[step.icon];
  const statusLabel =
    step.status === "done" ? "Done" : step.status === "doing" ? "Doing now" : "To do";
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={`Step ${index + 1}: ${step.title} - ${statusLabel}${step.loopBack ? ", loops back to the start" : ""}`}
      onClick={onSelect}
      className={`flex min-h-[104px] w-[104px] flex-col items-center justify-center gap-1.5 rounded-xl border px-2 py-2.5 text-center sm:w-[118px] ${
        step.loopBack ? "border-dashed" : ""
      } ${
        selected
          ? "border-[var(--text)] shadow-[0_0_0_2px_var(--bg),0_0_0_4px_var(--text)]"
          : step.status === "doing"
            ? "border-[var(--text)]"
            : "border-[var(--border)]"
      } bg-[var(--surface)]`}
    >
      <span
        aria-hidden="true"
        className={`flex h-10 w-10 items-center justify-center rounded-full font-display text-sm font-extrabold ${
          step.status === "done"
            ? "bg-[var(--success-solid)] text-[var(--success-solid-ink)]"
            : step.status === "doing"
              ? "bg-[var(--text)] text-[var(--bg)]"
              : "bg-[var(--surface-alt)] text-[var(--dim)]"
        }`}
      >
        {step.status === "done" ? (
          <Check size={18} strokeWidth={3} />
        ) : Icon ? (
          <Icon size={19} />
        ) : (
          index + 1
        )}
      </span>
      <span className="text-sm font-semibold leading-tight text-[var(--text)]">
        {step.title}
      </span>
      <span
        className={`flex items-center gap-1 text-xs font-medium ${
          step.status === "done"
            ? "text-[var(--success)]"
            : step.status === "doing"
              ? "font-bold text-[var(--text)]"
              : "text-[var(--dim)]"
        }`}
      >
        {step.loopBack && <RotateCcw size={11} aria-hidden="true" />}
        {step.loopBack ? "Loops back" : statusLabel}
      </span>
    </button>
  );
}

function FlowForm({
  projectId,
  stageId,
  flow,
  onClose,
}: {
  projectId: number;
  stageId?: number;
  flow?: Flow;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState(flow?.title ?? "");
  const [note, setNote] = useState(flow?.note ?? "");
  const [stepsText, setStepsText] = useState("");
  const [error, setError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: async () => {
      if (flow) return api.updateFlow({ id: flow.id, title: title.trim(), note });
      const steps = stepsText
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => ({ title: line }));
      return api.createFlow({
        projectId,
        stageId: stageId ?? null,
        title: title.trim(),
        note,
        steps,
      });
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
      setError("Give the workflow a name first.");
      return;
    }
    setError(null);
    save.mutate();
  };

  return (
    <Sheet title={flow ? "Edit workflow" : "Add workflow"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div>
          <label className={labelCls} htmlFor="flow-title">
            Workflow name
          </label>
          <input
            id="flow-title"
            className={inputCls}
            {...FIELDS.createFlow.title}
            placeholder="e.g. Recipe test loop"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
        <div>
          <label className={labelCls} htmlFor="flow-note">
            What is this process for? (optional)
          </label>
          <textarea
            id="flow-note"
            className={inputCls}
            {...FIELDS.createFlow.note}
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
        {!flow && (
          <div>
            <label className={labelCls} htmlFor="flow-steps">
              Steps - one per line, in order (optional)
            </label>
            <textarea
              id="flow-steps"
              className={inputCls}
              rows={6}
              placeholder={"Open the source diagram\nCheck the next step\nFollow the action\nConfirm the result"}
              value={stepsText}
              onChange={(e) => setStepsText(e.target.value)}
            />
            <p className="mt-1 text-xs text-[var(--dim)]">
              Paste one ordered step per line. After saving, tap each step to add its detail, icon, or loop-back.
            </p>
          </div>
        )}
        <FormError message={error} />
        <button type="submit" className={primaryBtn} disabled={save.isPending}>
          {flow ? "Save workflow" : "Add workflow"}
        </button>
      </form>
    </Sheet>
  );
}

function StepForm({
  flowId,
  step,
  onClose,
}: {
  flowId: number;
  step?: FlowStep;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState(step?.title ?? "");
  const [detail, setDetail] = useState(step?.detail ?? "");
  const [icon, setIcon] = useState(step?.icon ?? "");
  const [loopBack, setLoopBack] = useState(step?.loopBack ?? false);
  const [error, setError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: async () =>
      step
        ? api.updateFlowStep({ id: step.id, title: title.trim(), detail, icon, loopBack })
        : api.addFlowStep({ flowId, title: title.trim(), detail, icon, loopBack }),
    onSuccess: () => {
      void queryClient.invalidateQueries();
      onClose();
    },
    onError: (e) => setError(errMsg(e)),
  });

  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    if (!title.trim()) {
      setError("Give the step a name first.");
      return;
    }
    setError(null);
    save.mutate();
  };

  return (
    <Sheet title={step ? "Edit step" : "Add step"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div>
          <label className={labelCls} htmlFor="step-title">
            Step name
          </label>
          <input
            id="step-title"
            className={inputCls}
            {...FIELDS.addFlowStep.title}
            placeholder="e.g. Bake a test batch"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
        <div>
          <label className={labelCls} htmlFor="step-detail">
            Detail - what to do / watch for (optional)
          </label>
          <textarea
            id="step-detail"
            className={inputCls}
            {...FIELDS.addFlowStep.detail}
            rows={3}
            value={detail}
            onChange={(e) => setDetail(e.target.value)}
          />
        </div>
        <div>
          <label className={labelCls} htmlFor="step-icon">
            Icon
          </label>
          <select
            id="step-icon"
            className={inputCls}
            value={icon}
            onChange={(e) => setIcon(e.target.value)}
          >
            {STEP_ICON_OPTIONS.map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        <label className="flex min-h-11 cursor-pointer items-center gap-2">
          <input
            type="checkbox"
            className="h-6 w-6 shrink-0 accent-[var(--text)]"
            checked={loopBack}
            onChange={(e) => setLoopBack(e.target.checked)}
          />
          <span className="text-sm text-[var(--text)]">
            Completing this step loops the flow back to the start (counts one full loop)
          </span>
        </label>
        <FormError message={error} />
        <button type="submit" className={primaryBtn} disabled={save.isPending}>
          {step ? "Save step" : "Add step"}
        </button>
      </form>
    </Sheet>
  );
}
