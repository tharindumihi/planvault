import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUp, FileText, FileWarning, Folder, Link2 } from "lucide-react";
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

/** A file path field with a Browse button: an in-app folder browser
 *  driven by the local server, because a browser file picker can never
 *  reveal a file's real path. Folders navigate, a file click fills the
 *  field. Typing or pasting a path still works exactly as before. */
export function FilePathInput({ id, value, onChange }: {
  id: string;
  value: string;
  onChange: (path: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [folder, setFolder] = useState<string | undefined>(undefined);
  const listing = useQuery({
    queryKey: ["browseLocal", folder ?? ""],
    queryFn: () => api.browseLocalFiles({ path: folder }),
    enabled: open,
  });
  const data = listing.data;
  const joinPath = (name: string) => {
    if (!data) return name;
    const sep = data.path.includes("\\") ? "\\" : "/";
    return data.path.endsWith(sep) ? data.path + name : data.path + sep + name;
  };
  return (
    <div>
      <div className="flex gap-2">
        <input id={id} className={`${inputCls} min-w-0 flex-1`} required maxLength={2000} placeholder="C:\\Users\\you\\Documents\\quote.pdf" value={value} onChange={(event) => onChange(event.target.value)} />
        <button type="button" className={ghostBtn} aria-expanded={open} onClick={() => setOpen((v) => !v)}>Browse</button>
      </div>
      {open && (
        <div className="mt-2 overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]">
          <div className="flex items-center gap-2 border-b border-[var(--border)] px-2 py-1.5">
            <p className="min-w-0 flex-1 break-all text-xs font-medium text-[var(--text)]">{data?.path ?? "Loading..."}</p>
            <button type="button" className={smallGhostBtn} disabled={!data?.parent} onClick={() => data?.parent && setFolder(data.parent)}>
              <ArrowUp size={13} aria-hidden="true" /> Up
            </button>
          </div>
          {data && data.roots.length > 1 && (
            <div className="flex flex-wrap gap-1 border-b border-[var(--border)] px-2 py-1.5">
              {data.roots.map((root) => (
                <button key={root} type="button" onClick={() => setFolder(root)} className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[11px] font-medium text-[var(--dim)] hover:text-[var(--text)]">
                  {root}
                </button>
              ))}
            </div>
          )}
          {listing.isPending && <p className="px-2 py-2 text-xs text-[var(--dim)]">Loading folder...</p>}
          {listing.isError && <p role="alert" className="px-2 py-2 text-xs text-[var(--danger)]">{listing.error instanceof Error ? listing.error.message : "Could not read that folder."}</p>}
          {data && (
            <ul className="max-h-52 overflow-auto py-1">
              {data.entries.map((entry) => (
                <li key={entry.name}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 px-2 py-1.5 text-left text-sm text-[var(--text)] hover:bg-[var(--surface-alt)]"
                    onClick={() => {
                      const full = joinPath(entry.name);
                      if (entry.kind === "dir") setFolder(full);
                      else { onChange(full); setOpen(false); }
                    }}
                  >
                    {entry.kind === "dir"
                      ? <Folder size={15} aria-hidden="true" className="shrink-0 text-[var(--dim)]" />
                      : <FileText size={15} aria-hidden="true" className="shrink-0 text-[var(--dim)]" />}
                    <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                    {entry.kind === "file" && <span className="shrink-0 text-[11px] text-[var(--dim)]">{formatBytes(entry.size)}</span>}
                  </button>
                </li>
              ))}
              {data.entries.length === 0 && <li className="px-2 py-2 text-xs text-[var(--dim)]">This folder is empty.</li>}
            </ul>
          )}
          {data?.truncated && <p className="border-t border-[var(--border)] px-2 py-1.5 text-[11px] text-[var(--dim)]">Showing the first 500 entries.</p>}
        </div>
      )}
    </div>
  );
}

/** The internal preview window for one resource: images and videos
 *  show in full inside the app, documents get their details with an
 *  Open button, a missing file explains itself, and a web link offers
 *  its address. Used by the Resources tab, the stage strips and the
 *  Overview panel, so a resource opens the same way everywhere. */
export function ResourcePreviewDialog({ resource, onClose, onRemove, removing }: {
  resource: Resource | null;
  onClose: () => void;
  onRemove?: () => void;
  removing?: boolean;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (resource && !dialog.open) dialog.showModal();
    else if (!resource && dialog.open) dialog.close();
  }, [resource]);
  if (!resource) return null;
  const category = categoryOf(resource);
  const safeUrl = resource.kind === "web" ? safeExternalUrl(resource.url) : null;
  const contentUrl = `/attachments/${resource.id}/content`;
  return (
    <dialog ref={dialogRef} onClose={onClose} aria-labelledby="resource-preview-title" className="m-auto max-h-[90dvh] max-w-[min(94vw,72rem)] rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-[var(--text)] shadow-2xl backdrop:bg-black/75">
      <figure>
        <div className="mb-2 flex items-start justify-between gap-3">
          <h2 id="resource-preview-title" className="min-w-0 break-words text-sm font-semibold">{resource.name}</h2>
          <form method="dialog"><button type="submit" className={smallGhostBtn} aria-label="Close preview">Close</button></form>
        </div>
        {category === "images" && resource.available && (
          <img src={contentUrl} alt={resource.name} width={1600} height={1200} decoding="async" className="block max-h-[74dvh] max-w-full bg-[#0c0c0e] object-contain" />
        )}
        {category === "videos" && resource.available && (
          <video className="block max-h-[74dvh] max-w-full bg-black object-contain" controls preload="metadata" width={1280} height={720} aria-label={resource.name}>
            <source src={contentUrl} type={resource.mimeType} />
            Your browser does not support this video.
          </video>
        )}
        {resource.kind === "file" && !resource.available && (
          <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
            <FileWarning size={30} aria-hidden="true" className="text-[var(--danger)]" />
            <p className="text-sm font-semibold">File not found</p>
            <p className="max-w-full break-all text-xs text-[var(--dim)]">{resource.localPath ?? "Its saved location is empty."}</p>
            <p className="text-xs text-[var(--dim)]">The file was moved, renamed or deleted. The reference still points at the path above.</p>
          </div>
        )}
        {category === "files" && resource.available && (
          <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
            <FileText size={36} aria-hidden="true" className="text-[var(--dim)]" />
            <span className="rounded border border-[var(--border)] px-1.5 py-0.5 text-[11px] font-bold tracking-wide text-[var(--dim)]">{extensionOf(resource.name)}</span>
            <p className="max-w-full break-all text-xs text-[var(--dim)]">{resource.localPath}</p>
          </div>
        )}
        {category === "links" && (
          <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
            <Link2 size={36} aria-hidden="true" className="text-[var(--dim)]" />
            <p className="max-w-full break-all text-sm text-[var(--dim)]">{safeUrl}</p>
          </div>
        )}
        <figcaption className="mt-2 text-xs text-[var(--dim)]">
          {resource.kind === "web"
            ? `Web link · Added ${formatDateTimeLabel(resource.addedAt)}`
            : `${formatBytes(resource.size)} · Added ${formatDateTimeLabel(resource.addedAt)}`}
          {resource.note ? ` · ${resource.note}` : ""}
        </figcaption>
        <footer className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
          {onRemove
            ? <ConfirmDelete label="Remove" confirmLabel="Tap again to remove" pending={removing} onConfirm={onRemove} />
            : <span />}
          <span className="flex gap-2">
            {resource.kind === "file" && resource.available && category !== "images" && category !== "videos" && (
              <a className={smallGhostBtn} href={contentUrl} target="_blank" rel="noopener noreferrer">Open file</a>
            )}
            {resource.kind === "web" && safeUrl && (
              <a className={smallGhostBtn} href={safeUrl} target="_blank" rel="noopener noreferrer">Open link</a>
            )}
            <form method="dialog"><button type="submit" className={smallGhostBtn}>Close preview</button></form>
          </span>
        </footer>
      </figure>
    </dialog>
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
            <FilePathInput id="resource-path" value={path} onChange={setPath} />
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

      <ResourcePreviewDialog
        resource={preview}
        onClose={() => setPreview(null)}
        onRemove={() => { if (preview) remove.mutate(preview); }}
        removing={remove.isPending}
      />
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
          <button type="button" className="block aspect-[16/9] w-full overflow-hidden bg-[#0c0c0e]" aria-label={`View image: ${resource.name}`} onClick={onPreview}>
            <img src={contentUrl} alt="" width={800} height={450} loading="lazy" decoding="async" className="block h-full w-full object-contain" />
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
