import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, ChevronRight, Copy, Upload } from "lucide-react";
import { SpaceActionError } from "@hatch/space-sdk/client";
import { api, type ApiRequest } from "./api";
import { EXAMPLE_IMPORT_JSON, IMPORT_PROMPT } from "./import-format";
import {
  FormError,
  SectionTitle,
  copyTextToClipboard,
  ghostBtn,
  inputCls,
  labelCls,
  smallGhostBtn,
} from "./ui";

type ImportArgs = ApiRequest<typeof api, "importProject">;

type FieldIssue = { path: string; message: string };

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : "Something went wrong. Try again.";
}

/** Per-field validation issues from the server's 422 response, if any. */
function fieldIssues(e: unknown): FieldIssue[] {
  if (!(e instanceof SpaceActionError)) return [];
  const out: FieldIssue[] = [];
  for (const raw of e.issues) {
    if (raw == null || typeof raw !== "object") continue;
    const issue = raw as { path?: unknown; message?: unknown };
    if (typeof issue.message !== "string") continue;
    const path = Array.isArray(issue.path)
      ? issue.path.map((p) => String(p)).join(".")
      : "";
    out.push({ path, message: issue.message });
  }
  return out;
}

/** Parse pasted text as import JSON. Tolerates a markdown code fence
 *  around the JSON, which AI chats often add despite instructions. */
function parseImportText(text: string): ImportArgs {
  let t = text.trim();
  if (t.startsWith("```")) {
    t = t.replace(/^```[a-zA-Z]*\s*\n?/, "").replace(/\n?```\s*$/, "");
  }
  return JSON.parse(t) as ImportArgs;
}

const codeBlockCls =
  "max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-alt)] p-3 font-mono text-xs leading-relaxed text-[var(--text)]";
const importActionBtn =
  `${ghostBtn} border-[var(--teal-solid)] font-semibold text-[var(--teal)]`;

/**
 * Door 1: the structured intake page. The user plans a project in any AI
 * chat, pastes IMPORT_PROMPT there, and pastes the JSON answer here (or
 * loads a .json file); the existing `importProject` action files it as a
 * complete project in one call.
 */
export function ImportView({
  onOpenProject,
}: {
  onOpenProject: (id: number) => void;
}) {
  const queryClient = useQueryClient();
  const [text, setText] = useState("");
  const [parseError, setParseError] = useState<string | null>(null);
  const [imported, setImported] = useState<{ id: number; name: string } | null>(
    null,
  );
  const [promptCopied, setPromptCopied] = useState(false);
  const [exampleOpen, setExampleOpen] = useState(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const mutation = useMutation({
    mutationFn: (args: ImportArgs) => api.importProject(args),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["overview"] });
      void queryClient.invalidateQueries({ queryKey: ["project"] });
      void queryClient.invalidateQueries({ queryKey: ["search"] });
    },
  });

  const copyPrompt = async () => {
    if (await copyTextToClipboard(IMPORT_PROMPT)) {
      setPromptCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setPromptCopied(false), 1500);
    }
  };

  const loadFile = async (file: File | undefined) => {
    if (!file) return;
    setParseError(null);
    setImported(null);
    mutation.reset();
    try {
      setText(await file.text());
    } catch {
      setParseError("Could not read that file. Try pasting the JSON instead.");
    }
  };

  const runImport = () => {
    setParseError(null);
    setImported(null);
    mutation.reset();
    let args: ImportArgs;
    try {
      args = parseImportText(text);
    } catch {
      setParseError(
        "That is not valid JSON. Paste only the JSON object your AI chat produced - no explanation text around it.",
      );
      return;
    }
    if (args == null || typeof args !== "object" || Array.isArray(args)) {
      setParseError(
        "The import must be a single JSON object describing one project.",
      );
      return;
    }
    const name =
      typeof (args as { name?: unknown }).name === "string"
        ? ((args as { name: string }).name as string)
        : "";
    mutation.mutate(args, {
      onSuccess: (res) => setImported({ id: res.id, name }),
    });
  };

  const issues = mutation.isError ? fieldIssues(mutation.error) : [];

  return (
    <section>
      <SectionTitle level={1}>Import a project</SectionTitle>
      <p className="max-w-2xl text-sm leading-relaxed text-[var(--dim)]">
        Plan a project in any AI chat (ChatGPT, Claude, or another), then file
        it here as a complete project - stages, checklists, equipment,
        decisions and all - in one paste. Three steps: copy the prompt into
        your chat, paste the JSON it answers with below, and press Import.
      </p>

      <h2 id="import-prompt-title" className="mt-8 mb-2 font-display text-base font-bold tracking-tight text-[var(--text)]">
        Step 1 - Copy this prompt into your AI chat
      </h2>
      <p className="mb-2 max-w-2xl text-sm text-[var(--dim)]">
        Paste it at the end of the conversation where you planned the project.
        The AI will answer with a single JSON object in the PlanVault import
        format. The full format is documented in docs/IMPORT.md in the
        repository.
      </p>
      <div className="max-w-3xl">
        <pre
          role="region"
          aria-labelledby="import-prompt-title"
          tabIndex={0}
          className={codeBlockCls}
        >
          <code>{IMPORT_PROMPT}</code>
        </pre>
        <div className="mt-2 flex items-center gap-2">
          <button type="button" className={importActionBtn} onClick={copyPrompt}>
            {promptCopied ? (
              <Check size={16} aria-hidden="true" />
            ) : (
              <Copy size={16} aria-hidden="true" />
            )}
            {promptCopied ? "Copied" : "Copy prompt"}
          </button>
          {promptCopied && <span className="sr-only">Prompt copied</span>}
        </div>
      </div>

      <h2 id="import-example-title" className="mt-10 mb-2 font-display text-base font-bold tracking-tight text-[var(--text)]">
        Step 2 - Paste the JSON and import
      </h2>
      <div className="max-w-3xl">
        <label className={labelCls} htmlFor="import-json">
          Project JSON
        </label>
        <textarea
          id="import-json"
          className={`${inputCls} min-h-56 font-mono text-sm`}
          placeholder='{"name": "My project", "stages": [...]}'
          value={text}
          onChange={(e) => setText(e.target.value)}
          spellCheck={false}
        />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={importActionBtn}
            disabled={mutation.isPending || text.trim().length === 0}
            onClick={runImport}
          >
            {mutation.isPending ? "Importing..." : "Import project"}
          </button>
          <button
            type="button"
            className={ghostBtn}
            onClick={() => fileRef.current?.click()}
          >
            <Upload size={16} aria-hidden="true" />
            Load a .json file
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            aria-label="Load a .json file"
            onChange={(e) => {
              void loadFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            className={ghostBtn}
            disabled={text.length === 0}
            onClick={() => {
              setText("");
              setParseError(null);
              setImported(null);
              mutation.reset();
            }}
          >
            Clear
          </button>
        </div>

        <FormError message={parseError} />

        {mutation.isError &&
          (issues.length > 0 ? (
            <div
              role="alert"
              className="mt-3 rounded-[var(--radius)] border border-[var(--danger-border)] bg-[var(--danger-bg)] p-3"
            >
              <p className="text-sm font-semibold text-[var(--danger)]">
                The server could not accept this import. Fix these fields and
                try again:
              </p>
              <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-sm text-[var(--danger)]">
                {issues.map((issue, i) => (
                  <li key={i}>
                    {issue.path ? (
                      <>
                        <span className="font-mono font-semibold">
                          {issue.path}
                        </span>
                        {": "}
                      </>
                    ) : null}
                    {issue.message}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <FormError message={errMsg(mutation.error)} />
          ))}

        {imported && (
          <div className="mt-3 rounded-[var(--radius)] border border-[var(--success-border)] bg-[var(--success-bg)] p-3">
            <p className="flex items-center gap-1.5 text-sm font-semibold text-[var(--success)]">
              <Check size={16} aria-hidden="true" />
              Imported{imported.name ? `: ${imported.name}` : ""}. The project
              is now on your Projects page.
            </p>
            <button
              type="button"
              className={`${smallGhostBtn} mt-2`}
              onClick={() => onOpenProject(imported.id)}
            >
              Open the project
            </button>
          </div>
        )}
      </div>

      <h2 className="mt-10 mb-2 font-display text-base font-bold tracking-tight text-[var(--text)]">
        Example
      </h2>
      <div className="max-w-3xl">
        <button
          type="button"
          className={ghostBtn}
          aria-expanded={exampleOpen}
          onClick={() => setExampleOpen((v) => !v)}
        >
          {exampleOpen ? (
            <ChevronDown size={16} aria-hidden="true" />
          ) : (
            <ChevronRight size={16} aria-hidden="true" />
          )}
          {exampleOpen ? "Hide" : "Show"} a complete example import
        </button>
        {exampleOpen && (
          <div className="mt-2">
            <pre
              role="region"
              aria-labelledby="import-example-title"
              tabIndex={0}
              className={codeBlockCls}
            >
              <code>{EXAMPLE_IMPORT_JSON}</code>
            </pre>
            <button
              type="button"
              className={`${smallGhostBtn} mt-2`}
              onClick={() => {
                setText(EXAMPLE_IMPORT_JSON);
                setParseError(null);
                setImported(null);
                mutation.reset();
              }}
            >
              Load this example into the box above
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
