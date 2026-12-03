import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, ChevronDown, ChevronRight } from "lucide-react";
import { api, type ApiResponse } from "./api";
import { KbForm } from "./forms";
import {
ConfirmDelete,
CopyableText,
DirectoryTree,
HighlightText,
KeyPointsPanel,
PipelineGrid,
RulesChecklist,
SectionTitle,
StructuredText,
extractKeyPoints,
inputCls,
kbSectionCategory,
looksLikeTree,
parsePipelineStages,
smallGhostBtn,
splitKbSections,
stripKeyPointsSection,
} from "./ui";

type KbEntry = ApiResponse<typeof api, "listKb">["entries"][number];

/**
 * Expanded entry body as a bento grid of section cards, after the
 * reference dashboard's knowledge base: a section describing a folder
 * structure becomes the interactive DirectoryTree explorer; a gated
 * stage list or a numbered concept list (KB 19's THE CONCEPTS) becomes
 * the PipelineGrid check-off panel; a rules /
 * checks / warnings section becomes the dark RulesChecklist; every
 * other section (specs, mappings, prices, prose) gets its own bordered
 * card with a header band, two to a row on wide screens. Heading-less
 * intro text and the wide interactive cards span the full row.
 */
export function KbDetailBody({ entry }: { entry: KbEntry }) {
  const detail = stripKeyPointsSection(entry.body);
  const sections = splitKbSections(detail);
  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
      {sections.map((s, i) => {
        if (s.heading && /12 STAGES|PIPELINE|CONCEPTS/.test(s.heading.toUpperCase())) {
          const pipeline = parsePipelineStages(s.body);
          if (pipeline) {
            const isStagePipeline = /12 STAGES|PIPELINE/.test(
              s.heading.toUpperCase(),
            );
            return (
              <div key={i} className="min-w-0 lg:col-span-2">
                <PipelineGrid
                  storageKey={`${entry.id}|${s.heading}`}
                  title={
                    isStagePipeline
                      ? "12-Stage Gated Pipeline (Click to Check Off)"
                      : `${s.heading} (Click to Check Off)`
                  }
                  milestone={pipeline.milestone}
                  stages={pipeline.stages}
                  itemNoun={isStagePipeline ? "stage" : "concept"}
                />
              </div>
            );
          }
        }
        if (s.heading && looksLikeTree(s.body)) {
          return (
            <div key={i} className="min-w-0 lg:col-span-2">
              <DirectoryTree title={s.heading} text={s.body} />
            </div>
          );
        }
        const category = s.heading ? kbSectionCategory(s.heading) : null;
        if (s.heading && category) {
          const rules = s.body
            .split("\n")
            .map((l) => l.trim().replace(/^[•\-–]\s+/, ""))
            .filter(Boolean);
          if (rules.length >= 2) {
            return (
              <div key={i} className="min-w-0 lg:col-span-2">
                <RulesChecklist
                  storageKey={`${entry.id}|${s.heading}`}
                  title={s.heading}
                  rules={rules}
                  defaultCategory={category}
                  appliesTo={`${entry.title} - all sections`}
                />
              </div>
            );
          }
        }
        if (!s.body.trim() && !s.heading) return null;
        return (
          <div
            key={i}
            className={`min-w-0 overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] ${
              s.heading ? "" : "lg:col-span-2"
            }`}
          >
            {s.heading && (
              <div className="border-b border-[var(--border)] bg-[var(--surface-alt)] px-4 py-2.5">
                <h2 className="font-display text-xs font-extrabold uppercase tracking-widest text-[var(--text)]">
                  {s.heading}
                </h2>
              </div>
            )}
            <div className="p-4">
              {s.body.trim() ? (
                <StructuredText text={s.body} fullWidth copyable />
              ) : (
                <p className="text-sm text-[var(--dim)]">Nothing written in this section yet.</p>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** First plain line of the body - the gist shown when an entry has no
 *  KEY POINTS bullets to highlight. */
function bodyPreview(body: string): string {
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

/** First body line containing the search query, for a match snippet. */
function matchSnippet(body: string, query: string): string | null {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return null;
  for (const raw of body.split("\n")) {
    const line = raw.trim().replace(/^[•\-–]\s+/, "");
    if (line.toLowerCase().includes(q)) return line;
  }
  return null;
}

export function KbView({
  projects,
  focusId,
  onOpenProject,
}: {
  projects: { id: number; name: string }[];
  focusId: number | null;
  onOpenProject: (id: number) => void;
}) {
  const queryClient = useQueryClient();
  const kb = useQuery({ queryKey: ["kb", null], queryFn: () => api.listKb({}) });
  const [form, setForm] = useState<{ entry?: KbEntry } | null>(null);
  const [kbQuery, setKbQuery] = useState("");
  // Project dropdown filter: "" = all entries (one flat list, each entry
  // shown once), "none" = entries with no project link, otherwise a
  // project id as a string - only that project's entries show.
  const [kbProjectFilter, setKbProjectFilter] = useState("");
  // A set of expanded entry ids: several entries can be open at once so
  // the Expand all / Collapse all buttons can act on the whole list.
  const [expanded, setExpanded] = useState<Set<number>>(
    () => new Set(focusId != null ? [focusId] : []),
  );
  const focusRef = useRef<HTMLLIElement | null>(null);

  useEffect(() => {
    if (focusId != null) {
      // Arriving from a project page: reset the dropdown so the focused
      // entry is guaranteed visible, then expand and scroll to it.
      setKbProjectFilter("");
      setExpanded(new Set([focusId]));
      focusRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    }
  }, [focusId, kb.data]);

  const toggleExpanded = (id: number) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const deleteKb = useMutation({
    mutationFn: (id: number) => api.deleteKb({ id }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["kb"] });
      void queryClient.invalidateQueries({ queryKey: ["project"] });
    },
  });

  const projectName = (id: number) => projects.find((p) => p.id === id)?.name ?? "Project";

  const visible = (kb.data?.entries ?? []).filter((entry) => {
    if (kbQuery.trim().length >= 2) {
      const q = kbQuery.trim().toLowerCase();
      return entry.title.toLowerCase().includes(q) || entry.body.toLowerCase().includes(q);
    }
    return true;
  });
  const searching = kbQuery.trim().length >= 2;

  // Flat list only - no grouping, so an entry linked to several projects
  // is never duplicated. The dropdown selection does the filtering.
  const filteredEntries = visible.filter((entry) => {
    if (kbProjectFilter === "none") return entry.projectIds.length === 0;
    if (kbProjectFilter !== "") return entry.projectIds.includes(Number(kbProjectFilter));
    return true;
  });
  const shownCount = filteredEntries.length;

  let focusAttached = false;
  const renderEntry = (entry: KbEntry) => {
    const isOpen = expanded.has(entry.id);
    const keyPoints = extractKeyPoints(entry.body);
    const hasDetail = stripKeyPointsSection(entry.body).trim().length > 0;
    const preview = keyPoints.length === 0 ? bodyPreview(entry.body) : "";
    const snippet =
      !isOpen && kbQuery.trim().length >= 2
        ? matchSnippet(entry.body, kbQuery)
        : null;
    const snippetIsNew =
      snippet != null &&
      !keyPoints.some((p) => p.toLowerCase().includes(kbQuery.trim().toLowerCase())) &&
      !entry.title.toLowerCase().includes(kbQuery.trim().toLowerCase());
    const attachFocus = entry.id === focusId && !focusAttached;
    if (attachFocus) focusAttached = true;
    return (
      <li
        key={entry.id}
        ref={attachFocus ? focusRef : undefined}
        className="overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]"
      >
        <button
          type="button"
          className="flex w-full items-center gap-3 border-b-2 border-[var(--text)] px-4 py-3 text-left"
          aria-expanded={isOpen}
          onClick={() => toggleExpanded(entry.id)}
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-[var(--accent)] text-[var(--accent-ink)]">
            <BookOpen size={18} aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1 font-display text-lg font-extrabold leading-snug tracking-tight text-[var(--text)]">
            <HighlightText text={entry.title} query={kbQuery} />
          </span>
          <span className="shrink-0 text-[var(--dim)]">{isOpen ? <ChevronDown size={18} aria-hidden="true" /> : <ChevronRight size={18} aria-hidden="true" />}</span>
        </button>
        <div className="p-4">
          <div>
            <KeyPointsPanel points={keyPoints} query={kbQuery} />
            {preview && (
              <p className="text-sm leading-relaxed text-[var(--dim)]">
                <CopyableText text={preview} query={kbQuery} />
              </p>
            )}
            {snippetIsNew && snippet && (
              <p className="mt-2 border-l-2 border-[var(--warning-solid)] pl-2.5 text-sm leading-relaxed text-[var(--dim)]">
                …<CopyableText text={snippet} query={kbQuery} />
              </p>
            )}
          </div>

          {entry.projectIds.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">
                Applies to
              </span>
              {entry.projectIds.map((pid) => (
                <button
                  key={pid}
                  type="button"
                  className={smallGhostBtn}
                  onClick={() => onOpenProject(pid)}
                >
                  {projectName(pid)}
                </button>
              ))}
            </div>
          )}

          {isOpen && (
            <div className="stage-body-in mt-3 border-t border-[var(--border)] pt-3">
              {hasDetail ? (
                <KbDetailBody entry={entry} />
              ) : entry.body ? (
                <p className="text-sm text-[var(--dim)]">
                  The key points above are the whole entry - no extra detail written.
                </p>
              ) : (
                <p className="text-sm text-[var(--dim)]">No notes written yet.</p>
              )}
              <div className="mt-3 flex gap-2 border-t border-[var(--border)] pt-3">
                <button
                  type="button"
                  className={smallGhostBtn}
                  onClick={() => setForm({ entry })}
                >
                  Edit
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
  };

  return (
    <div>
      <SectionTitle
        level={1}
        right={
          <button type="button" className={smallGhostBtn} onClick={() => setForm({})}>
            + Add knowledge
          </button>
        }
      >
        Knowledge base
      </SectionTitle>
      <div className="-mt-1 mb-4 flex items-start gap-4">
        <svg
          viewBox="0 0 1024 1024"
          aria-hidden="true"
          className="hidden h-16 w-16 shrink-0 text-[var(--text)] sm:block"
        >
          <rect
            x="110"
            y="110"
            width="804"
            height="804"
            rx="190"
            fill="currentColor"
            fillOpacity="0.05"
            stroke="currentColor"
            strokeOpacity="0.55"
            strokeWidth="11"
          />
          <g
            fill="none"
            stroke="currentColor"
            strokeWidth="34"
            strokeLinecap="round"
            strokeLinejoin="round"
            transform="translate(212 212) scale(25)"
          >
            <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
            <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
          </g>
        </svg>
        <p className="text-sm text-[var(--dim)]">
          Reusable know-how. Pick a project in the dropdown to see only that
          project&apos;s knowledge. Each entry opens as a set of cards:
          rule sections work as checklists (tick rules off while you review,
          copy a whole section from the icon in its header), folder
          structures open as a tappable tree, and spec sections sit in
          their own card. Tap a colour code to copy it - prices on the
          right of a row copy too.
        </p>
      </div>
      {kb.data && kb.data.entries.length > 0 && (
        <div className="mb-4 space-y-2">
          <select
            className={inputCls}
            aria-label="Show knowledge for project"
            value={kbProjectFilter}
            onChange={(e) => setKbProjectFilter(e.target.value)}
          >
            <option value="">All projects</option>
            {projects.map((p) => (
              <option key={p.id} value={String(p.id)}>
                {p.name}
              </option>
            ))}
            <option value="none">General - not linked to a project</option>
          </select>
          <search aria-label="Search knowledge base">
            <input className={inputCls} type="search" aria-label="Search knowledge base" placeholder="Search knowledge - title or body…" value={kbQuery} onChange={(e) => setKbQuery(e.target.value)} />
          </search>
          {filteredEntries.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <p className="min-w-0 flex-1 text-sm text-[var(--dim)]" role="status">
                {shownCount} {shownCount === 1 ? "entry" : "entries"} shown
                {kbProjectFilter === "" && searching
                  ? ` of ${kb.data.entries.length}`
                  : ""}
                . Tap an entry to collapse or expand it.
              </p>
              <button
                type="button"
                className={smallGhostBtn}
                onClick={() =>
                  setExpanded((prev) => {
                    const next = new Set(prev);
                    for (const e of filteredEntries) next.add(e.id);
                    return next;
                  })
                }
              >
                Expand all
              </button>
              <button
                type="button"
                className={smallGhostBtn}
                onClick={() => setExpanded(new Set())}
              >
                Collapse all
              </button>
            </div>
          )}
        </div>
      )}

      {kb.isPending && <p className="text-sm text-[var(--dim)]">Loading…</p>}
      {kb.error && (
        <p className="text-sm font-semibold text-[var(--text)]">Couldn&apos;t load the knowledge base.</p>
      )}
      {kb.data && kb.data.entries.length === 0 && (
        <p className="rounded-[var(--radius)] border border-dashed border-[var(--border)] p-4 text-sm text-[var(--dim)]">
          Nothing here yet. The first time a lesson comes up that you&apos;d reuse on another
          project - a buying rule, a technique, a mistake to avoid, file it here.
        </p>
      )}
      {kb.data && kb.data.entries.length > 0 && filteredEntries.length === 0 && (
        <p className="rounded-[var(--radius)] border border-dashed border-[var(--border)] p-4 text-sm text-[var(--dim)]" role="status">
          {kbProjectFilter !== ""
            ? "No knowledge entries for this selection yet. Entries get linked to a project when they are added or edited."
            : "No entries match - try a different search."}
        </p>
      )}
      <ul className="space-y-3">{filteredEntries.map(renderEntry)}</ul>

      {form && (
        <KbForm entry={form.entry} projects={projects} onClose={() => setForm(null)} />
      )}
    </div>
  );
}
