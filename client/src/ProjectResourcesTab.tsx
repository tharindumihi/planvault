import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, Link2 } from "lucide-react";
import { api, type ApiResponse } from "./api";
import { ConfirmDelete, FormError, SectionTitle, formatDateTimeLabel, ghostBtn, inputCls, labelCls, primaryBtn, safeExternalUrl, smallGhostBtn } from "./ui";

type Resource = ApiResponse<typeof api, "listProjectResources">["resources"][number];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ProjectResourcesTab({ projectId }: { projectId: number }) {
  const queryClient = useQueryClient();
  const fileInput = useRef<HTMLInputElement | null>(null);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [note, setNote] = useState("");
  const [fileNote, setFileNote] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<"newest" | "oldest" | "name" | "type">("newest");
  const [preview, setPreview] = useState<Resource | null>(null);
  const previewDialog = useRef<HTMLDialogElement | null>(null);
  const resources = useQuery({
    queryKey: ["projectResources", projectId],
    queryFn: () => api.listProjectResources({ projectId }),
  });
  useEffect(() => {
    const dialog = previewDialog.current;
    if (!dialog) return;
    if (preview && !dialog.open) dialog.showModal();
    else if (!preview && dialog.open) dialog.close();
  }, [preview]);
  const sortedResources = (resources.data?.resources ?? []).toSorted((a, b) => {
    if (sortBy === "newest") return b.addedAt.localeCompare(a.addedAt) || b.id - a.id;
    if (sortBy === "oldest") return a.addedAt.localeCompare(b.addedAt) || a.id - b.id;
    if (sortBy === "type") return a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name);
    return a.name.localeCompare(b.name);
  });
  const images = sortedResources.filter((resource) => resource.kind === "file" && resource.mimeType.startsWith("image/"));
  const videos = sortedResources.filter((resource) => resource.kind === "file" && resource.mimeType.startsWith("video/"));
  const webLinks = sortedResources.filter((resource) => resource.kind === "web");
  const files = sortedResources.filter((resource) => resource.kind === "file" && !resource.mimeType.startsWith("image/") && !resource.mimeType.startsWith("video/"));
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ["projectResources", projectId] });

  const addLink = useMutation({
    mutationFn: () => api.createWebResource({ projectId, name: name.trim(), url: url.trim(), note: note.trim() }),
    onSuccess: () => { refresh(); setName(""); setUrl(""); setNote(""); setFormError(null); },
    onError: (error) => setFormError(error instanceof Error ? error.message : "Could not add the link."),
  });
  const upload = useMutation({
    mutationFn: async (file: File) => {
      if (file.size > 100 * 1024 * 1024) throw new Error("Files must be 100 MB or smaller.");
      const body = new FormData();
      body.set("projectId", String(projectId));
      body.set("note", fileNote.trim());
      body.set("file", file);
      const response = await fetch("/attachments/upload", { method: "POST", body });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Upload failed.");
    },
    onSuccess: () => { refresh(); setFileNote(""); if (fileInput.current) fileInput.current.value = ""; setFormError(null); },
    onError: (error) => setFormError(error instanceof Error ? error.message : "Upload failed."),
  });
  const remove = useMutation({
    mutationFn: async (resource: Resource) => {
      const response = resource.kind === "file"
        ? await fetch(`/attachments/${resource.id}/delete`, { method: "POST" })
        : await api.deleteProjectResource({ id: resource.id }).then(() => null);
      if (response && !response.ok) {
        const result = await response.json() as { error?: string };
        throw new Error(result.error ?? "Could not remove this resource.");
      }
    },
    onSuccess: (_data, resource) => {
      refresh();
      if (preview?.id === resource.id) setPreview(null);
    },
    onError: (error) => setFormError(error instanceof Error ? error.message : "Could not remove this resource."),
  });

  const submitLink = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    addLink.mutate();
  };

  return (
    <section aria-label="Attachments and resources">
      <SectionTitle level={2}>Attachments and resources</SectionTitle>
      <p className="mb-4 max-w-[75ch] text-sm text-[var(--dim)]">
        Attach local copies of files, or save a web link. Removing a file deletes only PlanVault’s managed copy.
      </p>

      <div className="mb-6 grid gap-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 lg:grid-cols-2">
        <div>
          <h3 className="font-display text-sm font-bold text-[var(--text)]">Attach a file</h3>
          <p className="mt-1 text-xs text-[var(--dim)]">Up to 100 MB. PlanVault stores its own copy beside the database.</p>
          <label htmlFor={`resource-file-${projectId}`} className={`${ghostBtn} mt-3 cursor-pointer`}>
            {upload.isPending ? "Attaching…" : "Choose file"}
          </label>
          <input
            ref={fileInput}
            id={`resource-file-${projectId}`}
            className="sr-only"
            type="file"
            disabled={upload.isPending}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              if (file) upload.mutate(file);
            }}
          />
          <label className={`${labelCls} mt-3`} htmlFor={`resource-file-note-${projectId}`}>File note (optional)</label>
          <input id={`resource-file-note-${projectId}`} className={inputCls} maxLength={1000} value={fileNote} onChange={(event) => setFileNote(event.target.value)} />
        </div>
        <form className="grid gap-2" onSubmit={submitLink}>
          <h3 className="font-display text-sm font-bold text-[var(--text)]">Add a web resource</h3>
          <label className={labelCls} htmlFor={`resource-name-${projectId}`}>Title</label>
          <input id={`resource-name-${projectId}`} className={inputCls} required maxLength={255} value={name} onChange={(event) => setName(event.target.value)} />
          <label className={labelCls} htmlFor={`resource-url-${projectId}`}>Web address</label>
          <input id={`resource-url-${projectId}`} className={inputCls} required type="url" inputMode="url" maxLength={2000} placeholder="https://example.com" value={url} onChange={(event) => setUrl(event.target.value)} />
          <label className={labelCls} htmlFor={`resource-note-${projectId}`}>Note (optional)</label>
          <input id={`resource-note-${projectId}`} className={inputCls} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} />
          <button type="submit" className={`${primaryBtn} mt-1 justify-self-start`} disabled={addLink.isPending}>Save link</button>
        </form>
        <div className="lg:col-span-2">
          <FormError message={formError} />
          {upload.isPending && <p role="status" className="text-sm text-[var(--dim)]">Copying the file into PlanVault…</p>}
        </div>
      </div>

      {resources.isPending ? <p className="text-sm text-[var(--dim)]">Loading resources…</p> : null}
      {resources.isError ? <p role="alert" className="text-sm text-[var(--danger)]">Could not load this project’s resources.</p> : null}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-display text-sm font-bold text-[var(--text)]">Project resources <span className="font-normal text-[var(--dim)]">({sortedResources.length})</span></h3>
        <label className="flex items-center gap-2 text-sm text-[var(--dim)]">
          <span>Sort by</span>
          <select className={`${inputCls} w-auto`} value={sortBy} onChange={(event) => setSortBy(event.target.value as typeof sortBy)}>
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="name">Name A–Z</option>
            <option value="type">Resource type</option>
          </select>
        </label>
      </div>
      {sortedResources.length === 0 && !resources.isPending && (
        <p className="rounded-[var(--radius)] border border-dashed border-[var(--border)] p-4 text-sm text-[var(--dim)]">No attachments or links yet.</p>
      )}
      {images.length > 0 && (
        <section aria-labelledby={`resource-images-${projectId}`} className="mb-7">
          <h3 id={`resource-images-${projectId}`} className="mb-3 font-display text-base font-bold text-[var(--text)]">Images <span className="text-sm font-normal text-[var(--dim)]">({images.length})</span></h3>
          <ul className="grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-8">
            {images.map((resource) => (
              <li key={resource.id}>
                <article className="min-w-0 overflow-hidden rounded-md border border-[var(--border)] bg-[var(--surface)]">
                  <button type="button" className="block aspect-square w-full overflow-hidden bg-[var(--surface-alt)]" aria-label={`View image: ${resource.name}`} onClick={() => setPreview(resource)}>
                    <img src={`/attachments/${resource.id}/content`} alt="" width={800} height={800} loading="lazy" decoding="async" className="block h-full w-full object-cover transition-transform duration-200 hover:scale-[1.03]" />
                  </button>
                  <h4 className="truncate px-2 py-1.5 text-xs font-medium text-[var(--text)]" title={resource.name}>{resource.name}</h4>
                </article>
              </li>
            ))}
          </ul>
        </section>
      )}

      {videos.length > 0 && (
        <section aria-labelledby={`resource-videos-${projectId}`} className="mb-7">
          <h3 id={`resource-videos-${projectId}`} className="mb-3 font-display text-base font-bold text-[var(--text)]">Videos <span className="text-sm font-normal text-[var(--dim)]">({videos.length})</span></h3>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {videos.map((resource) => (
              <li key={resource.id}>
                <article className="overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]">
                  <video className="block aspect-video w-full bg-black object-contain" controls preload="metadata" width={800} height={450} aria-label={resource.name}>
                    <source src={`/attachments/${resource.id}/content`} type={resource.mimeType} />
                    Your browser does not support this video.
                  </video>
                  <div className="p-3">
                    <h4 className="break-words font-semibold text-[var(--text)]">{resource.name}</h4>
                    <p className="mt-1 text-xs text-[var(--dim)]">{formatBytes(resource.size)} · {formatDateTimeLabel(resource.addedAt)}</p>
                    {resource.note && <p className="mt-2 text-sm text-[var(--dim)]">{resource.note}</p>}
                    <footer className="mt-3 border-t border-[var(--border)] pt-3">
                      <a className={smallGhostBtn} href={`/attachments/${resource.id}/content`}>Download video</a>
                      <ConfirmDelete label="Remove video" pending={remove.isPending} onConfirm={() => remove.mutate(resource)} />
                    </footer>
                  </div>
                </article>
              </li>
            ))}
          </ul>
        </section>
      )}

      {files.length > 0 && (
        <section aria-labelledby={`resource-files-${projectId}`} className="mb-7">
          <h3 id={`resource-files-${projectId}`} className="mb-3 font-display text-base font-bold text-[var(--text)]">Files and documents <span className="text-sm font-normal text-[var(--dim)]">({files.length})</span></h3>
          <ul className="space-y-2">
            {files.map((resource) => (
              <li key={resource.id}>
                <article className="flex min-w-0 flex-wrap items-center gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3">
                  <FileText size={24} aria-hidden="true" className="shrink-0 text-[var(--dim)]" />
                  <div className="min-w-0 flex-1">
                    <h4 className="break-words font-semibold text-[var(--text)]">{resource.name}</h4>
                    <p className="mt-1 text-xs text-[var(--dim)]">{formatBytes(resource.size)} · {resource.mimeType} · {formatDateTimeLabel(resource.addedAt)}</p>
                    {resource.note && <p className="mt-1 text-sm text-[var(--dim)]">{resource.note}</p>}
                  </div>
                  <footer className="flex flex-wrap items-center gap-2">
                    <a className={smallGhostBtn} href={`/attachments/${resource.id}/content`}>Open or download</a>
                    <ConfirmDelete label="Remove file" pending={remove.isPending} onConfirm={() => remove.mutate(resource)} />
                  </footer>
                </article>
              </li>
            ))}
          </ul>
        </section>
      )}

      {webLinks.length > 0 && (
        <section aria-labelledby={`resource-links-${projectId}`} className="mb-7">
          <h3 id={`resource-links-${projectId}`} className="mb-3 font-display text-base font-bold text-[var(--text)]">Web links <span className="text-sm font-normal text-[var(--dim)]">({webLinks.length})</span></h3>
          <ul className="space-y-2">
            {webLinks.map((resource) => {
              const safeUrl = safeExternalUrl(resource.url);
              return (
                <li key={resource.id}>
                  <article className="flex min-w-0 flex-wrap items-center gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3">
                    <Link2 size={24} aria-hidden="true" className="shrink-0 text-[var(--dim)]" />
                    <div className="min-w-0 flex-1">
                      <h4 className="break-words font-semibold text-[var(--text)]">{resource.name}</h4>
                      {safeUrl && <p className="mt-1 break-all text-xs text-[var(--dim)]">{safeUrl}</p>}
                      {resource.note && <p className="mt-1 text-sm text-[var(--dim)]">{resource.note}</p>}
                      <p className="mt-1 text-xs text-[var(--dim)]">Added {formatDateTimeLabel(resource.addedAt)}</p>
                    </div>
                    <footer className="flex flex-wrap items-center gap-2">
                      {safeUrl && <a className={smallGhostBtn} href={safeUrl} target="_blank" rel="noopener noreferrer">Open link</a>}
                      <ConfirmDelete label="Remove link" pending={remove.isPending} onConfirm={() => remove.mutate(resource)} />
                    </footer>
                  </article>
                </li>
              );
            })}
          </ul>
        </section>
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
            <ConfirmDelete label="Remove image" pending={remove.isPending} onConfirm={() => remove.mutate(preview)} />
            <form method="dialog"><button type="submit" className={smallGhostBtn}>Close preview</button></form>
          </footer>
        </figure>}
      </dialog>
    </section>
  );
}
