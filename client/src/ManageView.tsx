import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Table } from "@heroui/react";
import { Pencil, Eye, Trash2 } from "lucide-react";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiRequest, type ApiResponse } from "./api";
import { ProjectForm } from "./forms";
import {
DEV_STAGE_META,
OP_STATUS_META,
SectionTitle,
SortHeaderLabel,
applySort,
ghostBtn,
LEVEL_OPTIONS,
levelTone,
type TableSort,
} from "./ui";

const FIELDS = actionFields<typeof Actions>();

type ProjectRow = ApiResponse<typeof api, "getOverview">["projects"][number];
type UpdateArgs = ApiRequest<typeof api, "updateProject">;

// Lifecycle order for the Development Stage sort (not alphabetical).
const STAGE_ORDER: Record<string, number> = {
  idea: 0,
  research: 1,
  planning: 2,
  building: 3,
  prototype: 4,
  operational: 5,
  expansion: 6,
};
// Operational Status sort: live projects first, closed ones last.
const OP_ORDER: Record<string, number> = {
  active: 0,
  on_hold: 1,
  dormant: 2,
  rejected: 3,
  archived: 4,
};
const PRIORITY_ORDER: Record<string, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};
// The Complexity / Difficulty scale (LEVEL_OPTIONS) is shared from ui.tsx.
const LEVEL_ORDER: Record<string, number> = Object.fromEntries(
  LEVEL_OPTIONS.map((v, i) => [v.toLowerCase(), i]),
);

function levelTextColor(value: string): string | undefined {
  const tone = levelTone(value);
  if (tone === "low") return "var(--buy)";
  if (tone === "high") return "var(--warning)";
  if (tone === "top") return "var(--danger)";
  return "var(--dim)";
}

const cellSelectCls =
  "w-full min-w-0 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm font-semibold text-[var(--text)] disabled:opacity-50";

// Coloured dropdowns: only the selected value's text carries the
// value's colour (set via the select's own `color` style). The control
// itself - background, border, arrow - stays the neutral cellSelectCls
// style, and the open option list is kept neutral by the
// .hq-value-select rule in theme.css.
const valueSelectCls = `${cellSelectCls} hq-value-select`;

// Compact dropdowns for the narrower columns (Operational Status,
// Priority, Complexity, Difficulty): smaller text and tight side
// padding so the longest values ("On Hold", "Critical",
// "Extremely high") still fit in full inside the slimmer column
// widths - the text is never clipped to make the column narrower.
const compactSelectCls =
  "w-full min-w-0 rounded-md border border-[var(--border)] bg-[var(--surface)] px-0.5 py-1.5 text-[11.5px] font-semibold text-[var(--text)] disabled:opacity-50";
const compactValueSelectCls = `${compactSelectCls} hq-value-select`;

// View / Edit / Delete in the Actions cell: one shared compact size
// for all three, so the row reads as a matched set on a single line.
// Delete differs only by its red danger colours; it still opens the
// same confirmation popup.
const actionBtn =
  "hq-compact inline-flex shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-md border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text)] disabled:opacity-50";
const actionDangerBtn =
  "hq-compact inline-flex shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-md border border-[var(--danger-border)] bg-[var(--danger-bg)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--danger)] disabled:opacity-50";

export function ManageView({
  projects,
  loading,
  onOpenProject,
}: {
  projects: ProjectRow[];
  loading: boolean;
  onOpenProject: (id: number) => void;
}) {
  const queryClient = useQueryClient();
  const [sort, setSort] = useState<TableSort | null>(null);
  const [editId, setEditId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProjectRow | null>(null);
  const deleteDialogRef = useRef<HTMLDialogElement | null>(null);
  // MVP time inline edit: which row is being edited, and its draft text.
  const [mvpEditId, setMvpEditId] = useState<number | null>(null);
  const [mvpDraft, setMvpDraft] = useState("");

  const fieldOptions = useQuery({
    queryKey: ["fieldOptions"],
    queryFn: () => api.listFieldOptions({}),
  });
  const categoryOptions = [
    ...new Set([
      ...(fieldOptions.data?.categories ?? []),
      ...projects.map((p) => p.category).filter((c) => c !== ""),
    ]),
  ].sort((a, b) => a.localeCompare(b));

  const updateProject = useMutation({
    mutationFn: (args: UpdateArgs) => api.updateProject(args),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["overview"] });
      void queryClient.invalidateQueries({ queryKey: ["project", editId] });
    },
  });
  const pendingId = updateProject.isPending
    ? updateProject.variables?.id
    : undefined;

  const deleteProject = useMutation({
    mutationFn: (id: number) => api.deleteProject({ id }),
    onSuccess: () => {
      setDeleteTarget(null);
      void queryClient.invalidateQueries({ queryKey: ["overview"] });
    },
  });

  // The full Edit form needs the complete project record, not the
  // overview summary, so it is fetched on demand when Edit is tapped.
  const editProjectQuery = useQuery({
    queryKey: ["project", editId],
    queryFn: () => api.getProject({ id: editId! }),
    enabled: editId !== null,
  });

  useEffect(() => {
    const dialog = deleteDialogRef.current;
    if (!dialog) return;
    if (deleteTarget && !dialog.open) dialog.showModal();
    else if (!deleteTarget && dialog.open) dialog.close();
  }, [deleteTarget]);

  const sorted = applySort(projects, sort, (p, column) => {
    switch (column) {
      case "name":
        return p.name.toLowerCase();
      case "category":
        return p.category ? p.category.toLowerCase() : null;
      case "status":
        return STAGE_ORDER[p.status] ?? null;
      case "operationalStatus":
        return OP_ORDER[p.operationalStatus] ?? null;
      case "priority":
        return PRIORITY_ORDER[p.priority] ?? null;
      case "complexity":
        return p.complexity
          ? (LEVEL_ORDER[p.complexity.trim().toLowerCase()] ?? 99)
          : null;
      case "difficulty":
        return p.difficulty
          ? (LEVEL_ORDER[p.difficulty.trim().toLowerCase()] ?? 99)
          : null;
      case "mvpTime":
        return p.mvpTime ? p.mvpTime.toLowerCase() : null;
      default:
        return null;
    }
  });

  const saveMvp = (p: ProjectRow) => {
    setMvpEditId(null);
    if (mvpDraft.trim() !== p.mvpTime) {
      updateProject.mutate({ id: p.id, mvpTime: mvpDraft.trim() });
    }
  };

  const levelSelect = (
    p: ProjectRow,
    field: "complexity" | "difficulty",
    label: string,
  ) => {
    const value = p[field];
    // Keep a stored value selectable even if it sits outside the
    // standard scale, so the dropdown never shows a blank by mistake.
    const options =
      value && !LEVEL_OPTIONS.includes(value)
        ? [value, ...LEVEL_OPTIONS]
        : LEVEL_OPTIONS;
    return (
      <select
        className={compactValueSelectCls}
        style={{ color: value ? levelTextColor(value) : undefined }}
        aria-label={`${label} for ${p.name}`}
        value={value}
        disabled={pendingId === p.id}
        onChange={(e) =>
          updateProject.mutate({ id: p.id, [field]: e.target.value })
        }
      >
        <option value="">Not set</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    );
  };

  return (
    // -mt-6 pulls this page's heading up against the tab bar: the
    // shared SectionTitle carries mt-10 (40px), and the negative
    // margin collapses with it to leave a small 16px gap on this page
    // only. Nothing inside the section (heading spacing, table) moves
    // relative to itself.
    <section className="-mt-6">
      <SectionTitle level={1}>
        Manage projects{" "}
        {!loading && (
          <span className="text-[var(--dim)]">({projects.length})</span>
        )}
      </SectionTitle>
      {loading && <p className="text-sm text-[var(--dim)]">Loading…</p>}
      {!loading && projects.length === 0 && (
        <p className="rounded-[var(--radius)] border border-dashed border-[var(--border)] p-4 text-sm text-[var(--dim)]">
          No projects yet. Add one from the Projects tab and it will show up
          here.
        </p>
      )}
      {!loading && projects.length > 0 && (
        <Table className="hq-table hq-manage-table">
          <Table.ScrollContainer>
            <Table.Content
              className="min-w-[84.75rem]"
              aria-label="All projects"
              sortDescriptor={sort ?? undefined}
              onSortChange={(d) =>
                setSort({ column: String(d.column), direction: d.direction })
              }
            >
              <Table.Header>
                <Table.Column id="name" isRowHeader allowsSorting className="w-56">
                  {({ sortDirection }) => (
                    <SortHeaderLabel sortDirection={sortDirection}>
                      Project
                    </SortHeaderLabel>
                  )}
                </Table.Column>
                <Table.Column id="category" allowsSorting className="w-44">
                  {({ sortDirection }) => (
                    <SortHeaderLabel sortDirection={sortDirection}>
                      Category
                    </SortHeaderLabel>
                  )}
                </Table.Column>
                <Table.Column id="status" allowsSorting className="w-36">
                  {({ sortDirection }) => (
                    <SortHeaderLabel sortDirection={sortDirection}>
                      Development Stage
                    </SortHeaderLabel>
                  )}
                </Table.Column>
                <Table.Column id="operationalStatus" allowsSorting className="w-36">
                  {({ sortDirection }) => (
                    <SortHeaderLabel sortDirection={sortDirection}>
                      Operational Status
                    </SortHeaderLabel>
                  )}
                </Table.Column>
                <Table.Column id="priority" allowsSorting className="w-[5.5rem]">
                  {({ sortDirection }) => (
                    <SortHeaderLabel sortDirection={sortDirection}>
                      Priority
                    </SortHeaderLabel>
                  )}
                </Table.Column>
                <Table.Column id="complexity" allowsSorting className="w-[7.5rem]">
                  {({ sortDirection }) => (
                    <SortHeaderLabel sortDirection={sortDirection}>
                      Complexity
                    </SortHeaderLabel>
                  )}
                </Table.Column>
                <Table.Column id="difficulty" allowsSorting className="w-[7.5rem]">
                  {({ sortDirection }) => (
                    <SortHeaderLabel sortDirection={sortDirection}>
                      Difficulty
                    </SortHeaderLabel>
                  )}
                </Table.Column>
                <Table.Column id="mvpTime" allowsSorting className="w-[7.25rem]">
                  {({ sortDirection }) => (
                    <SortHeaderLabel sortDirection={sortDirection}>
                      MVP time
                    </SortHeaderLabel>
                  )}
                </Table.Column>
                <Table.Column id="actions" className="w-56">
                  Actions
                </Table.Column>
              </Table.Header>
              <Table.Body>
                {sorted.map((p) => {
                  const stageMeta = DEV_STAGE_META[p.status];
                  const opMeta = OP_STATUS_META[p.operationalStatus];
                  return (
                    <Table.Row key={p.id} id={p.id}>
                      <Table.Cell>
                        <span className="font-semibold break-words text-[var(--text)]">
                          {p.name}
                        </span>
                      </Table.Cell>
                      <Table.Cell>
                        <select
                          className={cellSelectCls}
                          aria-label={`Category for ${p.name}`}
                          value={p.category}
                          disabled={pendingId === p.id}
                          onChange={(e) =>
                            updateProject.mutate({
                              id: p.id,
                              category: e.target.value,
                            })
                          }
                        >
                          <option value="">No category</option>
                          {categoryOptions.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </Table.Cell>
                      <Table.Cell>
                        <select
                          className={valueSelectCls}
                          style={{ color: stageMeta?.text }}
                          aria-label={`Development Stage for ${p.name}`}
                          value={p.status}
                          disabled={pendingId === p.id}
                          onChange={(e) =>
                            updateProject.mutate({
                              id: p.id,
                              status: e.target.value as ProjectRow["status"],
                            })
                          }
                        >
                          {Object.entries(DEV_STAGE_META).map(([v, m]) => (
                            <option key={v} value={v}>
                              {m.label}
                            </option>
                          ))}
                        </select>
                      </Table.Cell>
                      <Table.Cell>
                        <select
                          className={compactValueSelectCls}
                          style={{ color: opMeta?.text }}
                          aria-label={`Operational Status for ${p.name}`}
                          value={p.operationalStatus}
                          disabled={pendingId === p.id}
                          onChange={(e) =>
                            updateProject.mutate({
                              id: p.id,
                              operationalStatus: e.target
                                .value as ProjectRow["operationalStatus"],
                            })
                          }
                        >
                          {Object.entries(OP_STATUS_META).map(([v, m]) => (
                            <option key={v} value={v}>
                              {m.label}
                            </option>
                          ))}
                        </select>
                      </Table.Cell>
                      <Table.Cell>
                        <select
                          className={compactSelectCls}
                          aria-label={`Priority for ${p.name}`}
                          value={p.priority}
                          disabled={pendingId === p.id}
                          onChange={(e) =>
                            updateProject.mutate({
                              id: p.id,
                              priority: e.target
                                .value as ProjectRow["priority"],
                            })
                          }
                        >
                          <option value="low">Low</option>
                          <option value="medium">Medium</option>
                          <option value="high">High</option>
                          <option value="critical">Critical</option>
                        </select>
                      </Table.Cell>
                      <Table.Cell>{levelSelect(p, "complexity", "Complexity")}</Table.Cell>
                      <Table.Cell>{levelSelect(p, "difficulty", "Difficulty")}</Table.Cell>
                      <Table.Cell>
                        {mvpEditId === p.id ? (
                          <input
                            className={`${cellSelectCls} font-medium`}
                            {...FIELDS.updateProject.mvpTime}
                            aria-label={`MVP time for ${p.name}`}
                            value={mvpDraft}
                            autoFocus
                            onChange={(e) => setMvpDraft(e.target.value)}
                            onBlur={() => saveMvp(p)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                                e.preventDefault();
                                saveMvp(p);
                              } else if (e.key === "Escape") {
                                e.preventDefault();
                                setMvpEditId(null);
                              }
                            }}
                          />
                        ) : (
                          <button
                            type="button"
                            className="hq-compact w-full rounded-md px-2 py-1.5 text-left text-sm font-medium text-[var(--text)]"
                            aria-label={`Edit MVP time for ${p.name}`}
                            onClick={() => {
                              setMvpDraft(p.mvpTime);
                              setMvpEditId(p.id);
                            }}
                          >
                            {p.mvpTime || (
                              <span className="text-[var(--dim)]">Set MVP time</span>
                            )}
                          </button>
                        )}
                      </Table.Cell>
                      <Table.Cell>
                        <span className="flex flex-nowrap items-center gap-1.5">
                          <button
                            type="button"
                            className={actionBtn}
                            aria-label={`View ${p.name}`}
                            onClick={() => onOpenProject(p.id)}
                          >
                            <Eye size={12} aria-hidden="true" />
                            View
                          </button>
                          <button
                            type="button"
                            className={actionBtn}
                            aria-label={`Edit ${p.name}`}
                            onClick={() => setEditId(p.id)}
                          >
                            <Pencil size={12} aria-hidden="true" />
                            Edit
                          </button>
                          <button
                            type="button"
                            className={actionDangerBtn}
                            aria-label={`Delete ${p.name}`}
                            onClick={() => setDeleteTarget(p)}
                          >
                            <Trash2 size={12} aria-hidden="true" />
                            Delete
                          </button>
                        </span>
                      </Table.Cell>
                    </Table.Row>
                  );
                })}
              </Table.Body>
            </Table.Content>
          </Table.ScrollContainer>
          <Table.Footer>
            <span className="text-xs">
              Pick a value in any dropdown and it saves straight away. Tap the
              MVP time cell to type a new value, then press Enter. Tap a
              column heading to sort.
            </span>
          </Table.Footer>
        </Table>
      )}

      {editId !== null && editProjectQuery.data && (
        <ProjectForm
          project={editProjectQuery.data.project}
          onClose={() => setEditId(null)}
          onSaved={() => setEditId(null)}
        />
      )}
      {editId !== null && editProjectQuery.isPending && (
        <p className="mt-3 text-sm text-[var(--dim)]">Loading the edit form…</p>
      )}
      {editId !== null && editProjectQuery.isError && (
        <p className="mt-3 text-sm font-semibold text-[var(--danger)]">
          Could not load that project for editing.{" "}
          <button
            type="button"
            className="underline underline-offset-2"
            onClick={() => setEditId(null)}
          >
            Dismiss
          </button>
        </p>
      )}

      <dialog
        ref={deleteDialogRef}
        aria-labelledby="manage-delete-title"
        aria-describedby="manage-delete-desc"
        onClose={() => setDeleteTarget(null)}
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
        className="m-0 mt-auto w-full max-w-md rounded-t-2xl border-0 bg-[var(--bg)] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-[var(--text)] shadow-xl backdrop:bg-black/45 sm:m-auto sm:rounded-2xl"
      >
          {deleteTarget && <>
            <h1
              id="manage-delete-title"
              className="font-display text-lg font-bold tracking-tight text-[var(--text)]"
            >
              Delete &ldquo;{deleteTarget.name}&rdquo;?
            </h1>
            <p id="manage-delete-desc" className="mt-2 text-sm text-[var(--dim)]">
              This permanently deletes the project together with its stages,
              checklists, equipment, decisions and knowledge links. This
              cannot be undone.
            </p>
            {deleteProject.isError && (
              <p className="mt-2 text-sm font-semibold text-[var(--danger)]">
                The delete did not go through. Try again.
              </p>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                className={ghostBtn}
                autoFocus
                disabled={deleteProject.isPending}
                onClick={() => deleteDialogRef.current?.close()}
              >
                Cancel
              </button>
              <button
                type="button"
                className="inline-flex items-center justify-center gap-1.5 rounded-[var(--radius)] bg-[var(--danger-solid)] px-4 py-2 text-sm font-bold text-[var(--danger-solid-ink)] disabled:opacity-50"
                disabled={deleteProject.isPending}
                onClick={() => deleteProject.mutate(deleteTarget.id)}
              >
                <Trash2 size={15} aria-hidden="true" />
                {deleteProject.isPending ? "Deleting…" : "Delete project"}
              </button>
            </div>
          </>}
      </dialog>
    </section>
  );
}
