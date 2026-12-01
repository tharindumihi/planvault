import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, FileWarning, Link2 } from "lucide-react";
import { api, type ApiResponse } from "./api";
import { ConfirmDelete, FormError, SectionTitle, Sheet, formatDateTimeLabel, ghostBtn, inputCls, labelCls, primaryBtn, safeExternalUrl, smallGhostBtn } from "./ui";

type Resource = ApiResponse<typeof api, "listProjectResources">["resources"][number];
type Filter = "all" | "images" | "videos" | "files" | "links";
type SortBy = "newest" | "oldest" | "name";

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

export function ProjectResourcesTab({ projectId }: { projectId: number }) {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<Filter>("all");
  const [sortBy, setSortBy] = useState<SortBy>("newest");
  const [sheet, setSheet] = useState<"file" | "link" | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [path, setPath] = useState("");
  const [fileName, setFileName] = useState("");
  const [fileNote, setFileNote] = useState("");
  const [linkName, setLinkName] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [linkNote, setLinkNote] = useState("");
  const [preview, setPreview] = useState<Resource | null>(null);
  const previewDialog = useRef<HTMLDialogElement | null>(null);

  const resources = useQuery({
    queryKey: ["projectResources", projectId],
    queryFn: () => api.listProjectResources({ projectId }),
  });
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
    }),
    onSuccess: () => { refresh(); setSheet(null); setPath(""); setFileName(""); setFileNote(""); setFormError(null); },
    onError,
  });
  const addLink = useMutation({
    mutationFn: () => api.createWebResource({ projectId, name: linkName.trim(), url: linkUrl.trim(), note: linkNote.trim() }),
    onSuccess: () => { refresh(); setSheet(null); setLinkName(""); setLinkUrl(""); setLinkNote(""); setFormError(null); },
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
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <SectionTitle level={2}>Resources</SectionTitle>
          <p className="max-w-[75ch] text-sm text-[var(--dim)]">
            Files are references to their place on this PC - PlanVault stores only the path and never copies, moves or deletes your files.
            {all.length > 0 && <>{" "}{all.length} saved{totalSize > 0 ? `, ${formatBytes(totalSize)} of files` : ""}.</>}
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <button type="button" className={ghostBtn} onClick={() => openSheet("file")}>Add file</button>
          <button type="button" className={primaryBtn} onClick={() => openSheet("link")}>Add link</button>
        </div>
      </div>

      {resources.isPending ? <p className="mt-4 text-sm text-[var(--dim)]">Loading resources...</p> : null}
      {resources.isError ? <p role="alert" className="mt-4 text-sm text-[var(--danger)]">Could not load this project's resources.</p> : null}

      {!resources.isPending && all.length === 0 && (
        <p className="mt-4 rounded-[var(--radius)] border border-dashed border-[var(--border)] p-4 text-sm text-[var(--dim)]">
          No resources yet. Add a file by its path on this PC, or save a web link.
        </p>
      )}

      {all.length > 0 && (
        <>
          <div className="mt-5 mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter resources">
              {FILTERS.map(({ key, label }) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={filter === key}
                  onClick={() => setFilter(key)}
                  className={filter === key
                    ? "rounded-full border border-transparent bg-[var(--accent)] px-3 py-1 text-sm font-semibold text-[var(--accent-ink)]"
                    : "rounded-full border border-[var(--border)] px-3 py-1 text-sm text-[var(--dim)] hover:text-[var(--text)]"}
                >
                  {label} <span className="opacity-70">({counts[key]})</span>
                </button>
              ))}
            </div>
            <label className="flex items-center gap-2 text-sm text-[var(--dim)]">
              <span>Sort</span>
              <select className={`${inputCls} w-auto`} value={sortBy} onChange={(event) => setSortBy(event.target.value as SortBy)}>
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
                <option value="name">Name A-Z</option>
              </select>
            </label>
          </div>

          {visible.length === 0 ? (
            <p className="text-sm text-[var(--dim)]">Nothing in this view.</p>
          ) : (
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {visible.map((resource) => (
                <ResourceCard key={resource.id} resource={resource} onPreview={() => setPreview(resource)} onRemove={() => remove.mutate(resource)} removing={remove.isPending} />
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

function ResourceCard({ resource, onPreview, onRemove, removing }: {
  resource: Resource;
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
          <button type="button" className="block aspect-[4/3] w-full overflow-hidden bg-[var(--surface-alt)]" aria-label={`View image: ${resource.name}`} onClick={onPreview}>
            <img src={contentUrl} alt="" width={800} height={600} loading="lazy" decoding="async" className="block h-full w-full object-cover transition-transform duration-200 hover:scale-[1.03]" />
          </button>
        )}
        {category === "videos" && resource.available && (
          <video className="block aspect-video w-full bg-black object-contain" controls preload="metadata" width={800} height={450} aria-label={resource.name}>
            <source src={contentUrl} type={resource.mimeType} />
            Your browser does not support this video.
          </video>
        )}
        {resource.kind === "file" && !resource.available && (
          <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-2 bg-[var(--surface-alt)] p-4 text-center">
            <FileWarning size={30} aria-hidden="true" className="text-[var(--danger)]" />
            <p className="text-sm font-semibold text-[var(--text)]">File not found</p>
            <p className="max-w-full break-all text-xs text-[var(--dim)]">{resource.localPath ?? "Its saved location is empty."}</p>
          </div>
        )}
        {category === "files" && resource.available && (
          <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-2 bg-[var(--surface-alt)] p-4">
            <FileText size={34} aria-hidden="true" className="text-[var(--dim)]" />
            <span className="rounded border border-[var(--border)] px-1.5 py-0.5 text-[11px] font-bold tracking-wide text-[var(--dim)]">{extensionOf(resource.name)}</span>
          </div>
        )}
        {category === "links" && (
          <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-2 bg-[var(--surface-alt)] p-4">
            <Link2 size={34} aria-hidden="true" className="text-[var(--dim)]" />
            <span className="max-w-full truncate text-xs text-[var(--dim)]">{domainOf(resource.url)}</span>
          </div>
        )}

        <div className="flex flex-1 flex-col p-3">
          <h4 className="break-words font-semibold text-[var(--text)]">{resource.name}</h4>
          <p className="mt-1 text-xs text-[var(--dim)]">
            {resource.kind === "web"
              ? `Web link · Added ${formatDateTimeLabel(resource.addedAt)}`
              : `${formatBytes(resource.size)} · ${formatDateTimeLabel(resource.addedAt)}`}
          </p>
          {resource.kind === "file" && resource.available && resource.localPath && (
            <p className="mt-1 break-all text-[11px] text-[var(--dim)]">{resource.localPath}</p>
          )}
          {resource.kind === "web" && safeUrl && (
            <p className="mt-1 break-all text-xs text-[var(--dim)]">{safeUrl}</p>
          )}
          {resource.note && <p className="mt-2 text-sm text-[var(--dim)]">{resource.note}</p>}
          <footer className="mt-auto flex flex-wrap items-center gap-2 pt-3">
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
