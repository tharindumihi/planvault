import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, FileWarning, Link2 } from "lucide-react";
import { api, type ApiResponse } from "./api";
import { ConfirmDelete, FormError, Sheet, formatDateTimeLabel, ghostBtn, inputCls, labelCls, primaryBtn, safeExternalUrl, smallGhostBtn } from "./ui";

type Resource = ApiResponse<typeof api, "listProjectResources">["resources"][number];
type StageLite = { id: number; title: string };
type Filter = "all" | "images" | "videos" | "files" | "links";
type SortBy = "newest" | "oldest" | "name";
type StageFilter = "all" | "none" | number;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function categoryOf(resource: Resource): Exclude<Filter, "all"> {
  if (resource.kind === "web") return "links";
  if (resource.mimeType.startsWith("image/")) return "images";
  if (resource.mimeType.startsWith("video/")) return "videos";
  return "files";
}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toUpperCase() : "FILE";
}

function domainOf(url: string | null): string {
  if (!url) return "";
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "images", label: "Images" },
  { key: "videos", label: "Videos" },
  { key: "files", label: "Files" },
  { key: "links", label: "Links" },
];

/** Optional stage multi-pick for the add sheets: which stages use this
 *  resource. Renders nothing for a project with no stages. */
function StagePicker({ stages, selected, onChange }: {
  stages: StageLite[];
  selected: number[];
  onChange: (ids: number[]) => void;
}) {
  if (stages.length === 0) return null;
  const toggle = (id: number) =>
    onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  return (
    <fieldset className="grid gap-1">
      <legend className={labelCls}>Used in a stage (optional)</legend>
      <div className="grid max-h-36 gap-0.5 overflow-auto">
        {stages.map((stage, index) => (
          <label key={stage.id} className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-sm text-[var(--text)] hover:bg-[var(--surface-alt)]">
            <input type="checkbox" checked={selected.includes(stage.id)} onChange={() => toggle(stage.id)} />
            <span className="min-w-0 truncate">Stage {index + 1} - {stage.title}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function ProjectResourcesTab({ projectId }: { projectId: number }) {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<Filter>("all");
  const [stageFilter, setStageFilter] = useState<StageFilter>("all");
  const [sortBy, setSortBy] = useState<SortBy>("newest");
  const [sheet, setSheet] = useState<"file" | "link" | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [path, setPath] = useState("");
  const [fileName, setFileName] = useState("");
  const [fileNote, setFileNote] = useState("");
  const [fileStages, setFileStages] = useState<number[]>([]);
  const [linkName, setLinkName] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [linkNote, setLinkNote] = useState("");
  const [linkStages, setLinkStages] = useState<number[]>([]);
  const [preview, setPreview] = useState<Resource | null>(null);
  const previewDialog = useRef<HTMLDialogElement | null>(null);

  const resources = useQuery({
    queryKey: ["projectResources", projectId],
    queryFn: () => api.listProjectResources({ projectId }),
  });
  // Shared cache entry with the project page: the stage list drives the
  // stage badges, the stage filter and the sheets' stage picker.
  const project = useQuery({
    queryKey: ["project", projectId],
    queryFn: () => api.getProject({ id: projectId }),
  });
  const stages: StageLite[] = project.data?.stages ?? [];
  const stageNumber = (stageId: number) => stages.findIndex((s) => s.id === stageId) + 1;

  const all = resources.data?.resources ?? [];
  const counts: Record<Filter, number> = {
    all: all.length,
    images: all.filter((r) => categoryOf(r) === "images").length,
    videos: all.filter((r) => categoryOf(r) === "videos").length,
    files: all.filter((r) => categoryOf(r) === "files").length,
    links: all.filter((r) => categoryOf(r) === "links").length,
  };
  const totalSize = all.filter((r) => r.kind === "file").reduce((sum, r) => sum + r.size, 0);
  const visible = all
    .filter((r) => filter === "all" || categoryOf(r) === filter)
    .filter((r) => stageFilter === "all" ? true : stageFilter === "none" ? r.stageIds.length === 0 : r.stageIds.includes(stageFilter))
    .toSorted((a, b) => {
      if (sortBy === "newest") return b.addedAt.localeCompare(a.addedAt) || b.id - a.id;
      if (sortBy === "oldest") return a.addedAt.localeCompare(b.addedAt) || a.id - b.id;
      return a.name.localeCompare(b.name);
    });

  useEffect(() => {
    const dialog = previewDialog.current;
    if (!dialog) return;
    if (preview && !dialog.open) dialog.showModal();
    else if (!preview && dialog.open) dialog.close();
  }, [preview]);

  const refresh = () => void queryClient.invalidateQueries({ queryKey: ["projectResources", projectId] });
  const onError = (error: unknown) => setFormError(error instanceof Error ? error.message : "Something went wrong.");

  const addFile = useMutation({
    mutationFn: () => api.createFileReference({
      projectId,
      path: path.trim(),
      name: fileName.trim() || undefined,
      note: fileNote.trim(),
      stageIds: fileStages,
    }),
    onSuccess: () => { refresh(); setSheet(null); setPath(""); setFileName(""); setFileNote(""); setFileStages([]); setFormError(null); },
    onError,
  });
  const addLink = useMutation({
    mutationFn: () => api.createWebResource({ projectId, name: linkName.trim(), url: linkUrl.trim(), note: linkNote.trim(), stageIds: linkStages }),
    onSuccess: () => { refresh(); setSheet(null); setLinkName(""); setLinkUrl(""); setLinkNote(""); setLinkStages([]); setFormError(null); },
    onError,
  });
  const remove = useMutation({
    mutationFn: (resource: Resource) => api.deleteProjectResource({ id: resource.id }),
    onSuccess: (_data, resource) => {
      refresh();
      if (preview?.id === resource.id) setPreview(null);
    },
    onError,
  });

  const submitFile = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); setFormError(null); addFile.mutate(); };
  const submitLink = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); setFormError(null); addLink.mutate(); };
  const openSheet = (which: "file" | "link") => { setFormError(null); setSheet(which); };

  return (
    <section aria-label="Project resources">
      {/* Compact header: one slim row, buttons in the Add project style.
          The old SectionTitle block (big margins, thick rule) is what
          the buttons overlapped and what made the tab feel huge. */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
        <h2 className="text-base font-bold text-[var(--text)]">
          Resources{all.length > 0 ? <span className="font-medium text-[var(--dim)]"> ({all.length})</span> : null}
        </h2>
        <div className="flex shrink-0 gap-2">
          <button type="button" className={ghostBtn} onClick={() => openSheet("file")}>+ Add file</button>
          <button type="button" className={ghostBtn} onClick={() => openSheet("link")}>+ Add link</button>
        </div>
      </div>
      <p className="mt-2 text-xs text-[var(--dim)]">
        Files are references to their place on this PC - only the path is stored, files are never copied.
        {totalSize > 0 ? ` ${formatBytes(totalSize)} of files referenced.` : ""}
      </p>

      {resources.isPending ? <p className="mt-3 text-sm text-[var(--dim)]">Loading resources...</p> : null}
      {resources.isError ? <p role="alert" className="mt-3 text-sm text-[var(--danger)]">Could not load this project's resources.</p> : null}

      {!resources.isPending && all.length === 0 && (
        <p className="mt-3 rounded-[var(--radius)] border border-dashed border-[var(--border)] p-3 text-sm text-[var(--dim)]">
          No resources yet. Add a file by its path on this PC, or save a web link.
        </p>
      )}

      {all.length > 0 && (
        <>
          <div className="mt-3 mb-3 flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter resources">
              {FILTERS.map(({ key, label }) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={filter === key}
                  onClick={() => setFilter(key)}
                  className={filter === key
                    ? "rounded-full border border-transparent bg-[var(--accent)] px-2.5 py-0.5 text-xs font-semibold text-[var(--accent-ink)]"
                    : "rounded-full border border-[var(--border)] px-2.5 py-0.5 text-xs text-[var(--dim)] hover:text-[var(--text)]"}
                >
                  {label} <span className="opacity-70">({counts[key]})</span>
                </button>
              ))}
            </div>
            <span className="ms-auto flex flex-wrap items-center gap-2">
              {stages.length > 0 && (
                <label className="flex items-center gap-1.5 text-xs text-[var(--dim)]">
                  <span>Stage</span>
                  <select
                    className={`${inputCls} w-auto px-2 py-1 text-xs`}
                    value={String(stageFilter)}
                    onChange={(event) => {
                      const value = event.target.value;
                      setStageFilter(value === "all" || value === "none" ? value : Number(value));
                    }}
                  >
                    <option value="all">All stages</option>
                    <option value="none">No stage</option>
                    {stages.map((stage, index) => (
                      <option key={stage.id} value={stage.id}>Stage {index + 1} - {stage.title}</option>
                    ))}
                  </select>
                </label>
              )}
              <label className="flex items-center gap-1.5 text-xs text-[var(--dim)]">
                <span>Sort</span>
                <select className={`${inputCls} w-auto px-2 py-1 text-xs`} value={sortBy} onChange={(event) => setSortBy(event.target.value as SortBy)}>
                  <option value="newest">Newest first</option>
                  <option value="oldest">Oldest first</option>
                  <option value="name">Name A-Z</option>
                </select>
              </label>
            </span>
          </div>

          {visible.length === 0 ? (
            <p className="text-sm text-[var(--dim)]">Nothing in this view.</p>
          ) : (
            <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
              {visible.map((resource) => (
                <ResourceCard
                  key={resource.id}
                  resource={resource}
                  stageNumber={stageNumber}
                  onStageBadge={(stageId) => setStageFilter(stageId)}
                  onPreview={() => setPreview(resource)}
                  onRemove={() => remove.mutate(resource)}
                  removing={remove.isPending}
                />
              ))}
            </ul>
          )}
        </>
      )}

      {sheet === "file" && (
        <Sheet title="Add a file reference" onClose={() => setSheet(null)}>
          <form className="grid gap-2" onSubmit={submitFile}>
            <p className="text-sm text-[var(--dim)]">
              Paste the full path to a file on this PC. PlanVault stores only the path - the file stays where it is.
              If you later move or rename it, the reference will show as not found until you add it again.
            </p>
            <label className={labelCls} htmlFor="resource-path">File path</label>
            <input id="resource-path" className={inputCls} required maxLength={2000} placeholder="C:\Users\you\Documents\quote.pdf" value={path} onChange={(event) => setPath(event.target.value)} />
            <label className={labelCls} htmlFor="resource-file-name">Display name (optional)</label>
            <input id="resource-file-name" className={inputCls} maxLength={255} placeholder="Defaults to the file name" value={fileName} onChange={(event) => setFileName(event.target.value)} />
            <label className={labelCls} htmlFor="resource-file-note">Note (optional)</label>
            <input id="resource-file-note" className={inputCls} maxLength={1000} value={fileNote} onChange={(event) => setFileNote(event.target.value)} />
            <StagePicker stages={stages} selected={fileStages} onChange={setFileStages} />
            <FormError message={formError} />
            <div className="mt-1 flex gap-2">
              <button type="submit" className={primaryBtn} disabled={addFile.isPending}>{addFile.isPending ? "Adding..." : "Add reference"}</button>
              <button type="button" className={ghostBtn} onClick={() => setSheet(null)}>Cancel</button>
            </div>
          </form>
        </Sheet>
      )}

      {sheet === "link" && (
        <Sheet title="Add a web link" onClose={() => setSheet(null)}>
          <form className="grid gap-2" onSubmit={submitLink}>
            <label className={labelCls} htmlFor="resource-link-name">Title</label>
            <input id="resource-link-name" className={inputCls} required maxLength={255} value={linkName} onChange={(event) => setLinkName(event.target.value)} />
            <label className={labelCls} htmlFor="resource-link-url">Web address</label>
            <input id="resource-link-url" className={inputCls} required type="url" inputMode="url" maxLength={2000} placeholder="https://example.com" value={linkUrl} onChange={(event) => setLinkUrl(event.target.value)} />
            <label className={labelCls} htmlFor="resource-link-note">Note (optional)</label>
            <input id="resource-link-note" className={inputCls} maxLength={1000} value={linkNote} onChange={(event) => setLinkNote(event.target.value)} />
            <StagePicker stages={stages} selected={linkStages} onChange={setLinkStages} />
            <FormError message={formError} />
            <div className="mt-1 flex gap-2">
              <button type="submit" className={primaryBtn} disabled={addLink.isPending}>{addLink.isPending ? "Saving..." : "Save link"}</button>
              <button type="button" className={ghostBtn} onClick={() => setSheet(null)}>Cancel</button>
            </div>
          </form>
        </Sheet>
      )}

      <dialog ref={previewDialog} onClose={() => setPreview(null)} aria-labelledby="resource-image-title" className="m-auto max-h-[90dvh] max-w-[min(94vw,72rem)] rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-[var(--text)] shadow-2xl backdrop:bg-black/75">
        {preview && <figure>
          <div className="mb-2 flex items-start justify-between gap-3">
            <h2 id="resource-image-title" className="text-sm font-semibold">{preview.name}</h2>
            <form method="dialog"><button type="submit" className={smallGhostBtn} aria-label="Close image preview">Close</button></form>
          </div>
          <img src={`/attachments/${preview.id}/content`} alt={preview.name} width={1600} height={1200} decoding="async" className="block max-h-[78dvh] max-w-full object-contain" />
          {preview.note && <figcaption className="mt-2 text-sm text-[var(--dim)]">{preview.note}</figcaption>}
          <footer className="mt-3 flex flex-wrap justify-between gap-2 border-t border-[var(--border)] pt-3">
            <ConfirmDelete label="Remove" confirmLabel="Tap again to remove" pending={remove.isPending} onConfirm={() => remove.mutate(preview)} />
            <form method="dialog"><button type="submit" className={smallGhostBtn}>Close preview</button></form>
          </footer>
        </figure>}
      </dialog>
    </section>
  );
}

function ResourceCard({ resource, stageNumber, onStageBadge, onPreview, onRemove, removing }: {
  resource: Resource;
  stageNumber: (stageId: number) => number;
  onStageBadge: (stageId: number) => void;
  onPreview: () => void;
  onRemove: () => void;
  removing?: boolean;
}) {
  const category = categoryOf(resource);
  const safeUrl = resource.kind === "web" ? safeExternalUrl(resource.url) : null;
  const contentUrl = `/attachments/${resource.id}/content`;

  return (
    <li>
      <article className="flex h-full min-w-0 flex-col overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]">
        {category === "images" && resource.available && (
          <button type="button" className="block aspect-[16/9] w-full overflow-hidden bg-[var(--surface-alt)]" aria-label={`View image: ${resource.name}`} onClick={onPreview}>
            <img src={contentUrl} alt="" width={800} height={450} loading="lazy" decoding="async" className="block h-full w-full object-cover transition-transform duration-200 hover:scale-[1.03]" />
          </button>
        )}
        {category === "videos" && resource.available && (
          <video className="block aspect-video w-full bg-black object-contain" controls preload="metadata" width={800} height={450} aria-label={resource.name}>
            <source src={contentUrl} type={resource.mimeType} />
            Your browser does not support this video.
          </video>
        )}
        {resource.kind === "file" && !resource.available && (
          <div className="flex aspect-[16/9] w-full flex-col items-center justify-center gap-1.5 bg-[var(--surface-alt)] p-3 text-center">
            <FileWarning size={22} aria-hidden="true" className="text-[var(--danger)]" />
            <p className="text-xs font-semibold text-[var(--text)]">File not found</p>
            <p className="max-w-full break-all text-[11px] text-[var(--dim)]">{resource.localPath ?? "Its saved location is empty."}</p>
          </div>
        )}
        {category === "files" && resource.available && (
          <div className="flex aspect-[16/9] w-full flex-col items-center justify-center gap-1.5 bg-[var(--surface-alt)] p-3">
            <FileText size={24} aria-hidden="true" className="text-[var(--dim)]" />
            <span className="rounded border border-[var(--border)] px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-[var(--dim)]">{extensionOf(resource.name)}</span>
          </div>
        )}
        {category === "links" && (
          <div className="flex aspect-[16/9] w-full flex-col items-center justify-center gap-1.5 bg-[var(--surface-alt)] p-3">
            <Link2 size={24} aria-hidden="true" className="text-[var(--dim)]" />
            <span className="max-w-full truncate text-[11px] text-[var(--dim)]">{domainOf(resource.url)}</span>
          </div>
        )}

        <div className="flex flex-1 flex-col p-2.5">
          <h4 className="break-words text-[13px] font-semibold leading-snug text-[var(--text)]">{resource.name}</h4>
          <p className="mt-0.5 text-[11px] text-[var(--dim)]">
            {resource.kind === "web"
              ? `Web link · Added ${formatDateTimeLabel(resource.addedAt)}`
              : `${formatBytes(resource.size)} · ${formatDateTimeLabel(resource.addedAt)}`}
          </p>
          {resource.kind === "file" && resource.available && resource.localPath && (
            <p className="mt-0.5 break-all text-[11px] text-[var(--dim)]">{resource.localPath}</p>
          )}
          {resource.kind === "web" && safeUrl && (
            <p className="mt-0.5 break-all text-[11px] text-[var(--dim)]">{safeUrl}</p>
          )}
          {resource.note && <p className="mt-1.5 text-xs text-[var(--dim)]">{resource.note}</p>}
          {resource.stageIds.length > 0 && (
            <p className="mt-1.5 flex flex-wrap gap-1">
              {resource.stageIds.map((stageId) => (
                <button
                  key={stageId}
                  type="button"
                  onClick={() => onStageBadge(stageId)}
                  className="rounded-full border border-[var(--border)] px-1.5 py-px text-[10px] font-medium text-[var(--dim)] hover:text-[var(--text)]"
                  aria-label={`Show only Stage ${stageNumber(stageId)} resources`}
                >
                  Stage {stageNumber(stageId)}
                </button>
              ))}
            </p>
          )}
          <footer className="mt-auto flex flex-wrap items-center gap-1.5 pt-2">
            {category === "images" && resource.available && (
              <button type="button" className={smallGhostBtn} onClick={onPreview}>View</button>
            )}
            {resource.kind === "file" && resource.available && category !== "images" && (
              <a className={smallGhostBtn} href={contentUrl}>Open</a>
            )}
            {resource.kind === "web" && safeUrl && (
              <a className={smallGhostBtn} href={safeUrl} target="_blank" rel="noopener noreferrer">Open link</a>
            )}
            <span className="ms-auto">
              <ConfirmDelete label="Remove" confirmLabel="Tap again to remove" pending={removing} onConfirm={onRemove} />
            </span>
          </footer>
        </div>
      </article>
    </li>
  );
}
