import { useEffect, useRef, useState, type ReactNode } from "react";
import { Table } from "@heroui/react";
import { Ban, Check, ChevronDown, Copy, File, Flame, Folder, Lightbulb, ListChecks, ShieldCheck, Star, X } from "lucide-react";

export function money(n: number | null | undefined): string {
  if (n == null) return "no price set";
  return `$${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

/** Allow only http/https external links so javascript: or data: URIs never become clickable hrefs. */
export function safeExternalUrl(url: string | null | undefined): string | null {
  const trimmed = (url ?? "").trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:"
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
}

export const inputCls =
  "w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base text-[var(--text)] placeholder:text-[var(--dim)]";
export const labelCls =
  "block text-xs font-semibold uppercase tracking-wide text-[var(--dim)] mb-1";
export const primaryBtn =
  "inline-flex items-center justify-center gap-1.5 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--accent-ink)] disabled:opacity-50";
export const ghostBtn =
  "inline-flex items-center justify-center gap-1.5 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-medium text-[var(--text)] disabled:opacity-50";
export const smallGhostBtn =
  "inline-flex items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-medium text-[var(--text)] disabled:opacity-50 min-h-11";
export const dangerBtn =
  "inline-flex items-center justify-center rounded-md border border-[var(--danger-border)] bg-[var(--danger-bg)] px-2.5 py-1 text-xs font-semibold text-[var(--danger)] min-h-11";

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mt-10 mb-4 flex flex-wrap items-end justify-between gap-3 border-b-2 border-[var(--text)] pb-2">
      <h2 className="font-display text-xl font-extrabold tracking-tight text-[var(--text)]">
        {children}
      </h2>
      {right}
    </div>
  );
}

/** Two-tap delete: first tap arms, second tap within 3s confirms. */
export function ConfirmDelete({
  label,
  confirmLabel = "Tap again to delete",
  onConfirm,
  pending,
}: {
  label: string;
  confirmLabel?: string;
  onConfirm: () => void;
  pending?: boolean;
}) {
  const [armed, setArmed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  return (
    <button
      type="button"
      className={dangerBtn}
      disabled={pending}
      onClick={() => {
        if (armed) {
          setArmed(false);
          onConfirm();
        } else {
          setArmed(true);
          timer.current = setTimeout(() => setArmed(false), 3000);
        }
      }}
    >
      {armed ? confirmLabel : label}
    </button>
  );
}

/**
 * Compact two-tap delete for row-level icon buttons (e.g. a checklist
 * item's ×): the first tap arms the button - it turns into a labelled
 * "Tap again to delete" danger button - and only a second tap within
 * 3s actually deletes, so a stray tap next to a checkbox can't remove
 * a row.
 */
export function ConfirmDeleteIcon({
  label,
  onConfirm,
  pending,
}: {
  label: string;
  onConfirm: () => void;
  pending?: boolean;
}) {
  const [armed, setArmed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  return (
    <button
      type="button"
      className={armed ? dangerBtn : smallGhostBtn}
      aria-label={armed ? `Tap again to confirm: ${label}` : label}
      disabled={pending}
      onClick={() => {
        if (armed) {
          setArmed(false);
          onConfirm();
        } else {
          setArmed(true);
          timer.current = setTimeout(() => setArmed(false), 3000);
        }
      }}
    >
      {armed ? (
        "Tap again to delete"
      ) : (
        <X size={14} aria-hidden="true" />
      )}
    </button>
  );
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Bottom sheet used for add/edit forms. Behaves like a modal dialog:
 * focus moves into the sheet on open and is trapped inside it, Escape
 * closes it, and focus returns to the control that opened it on close.
 */
export function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const focusables = () =>
      Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.offsetParent !== null,
      );
    // Land on the first field, not the backdrop or the Close button.
    const firstField = panel.querySelector<HTMLElement>(
      "input:not([disabled]), select:not([disabled]), textarea:not([disabled])",
    );
    (firstField ?? focusables()[0] ?? panel).focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const items = focusables();
      if (items.length === 0) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      previouslyFocused?.focus?.();
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <button
        type="button"
        aria-label="Close form"
        className="absolute inset-0 bg-black/45"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className="relative max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-[var(--bg)] p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-xl sm:rounded-2xl"
      >
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-display text-lg font-bold tracking-tight text-[var(--text)]">
            {title}
          </h3>
          <button type="button" className={smallGhostBtn} onClick={onClose}>
            Close
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="mt-2 text-sm font-semibold text-[var(--danger)]">
      {message}
    </p>
  );
}

export function ProgressBar({ percent, label }: { percent: number; label?: string }) {
  const pct = Math.max(0, Math.min(100, percent));
  return (
    <div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-alt)]" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={label ?? "Progress"}>
        <div className="h-full rounded-full bg-[var(--text)] transition-all" style={{ width: `${pct}%` }} />
      </div>
      {label && <p className="mt-1 text-xs text-[var(--dim)]">{label} · {pct}%</p>}
    </div>
  );
}

export function PriorityBadge({ priority }: { priority: string }) {
  // Same colour language as the priority pill on the project cards:
  // quiet greys for low / medium, a strong filled pill for high, and
  // the red solid for critical.
  const map: Record<string, { text: string; cls: string }> = {
    low: { text: "Low priority", cls: "bg-[var(--surface-alt)] text-[var(--dim)] border-[var(--border)]" },
    medium: { text: "Medium", cls: "bg-[var(--surface-alt)] text-[var(--text)] border-[var(--border)]" },
    high: { text: "High priority", cls: "bg-[var(--text)] text-[var(--bg)] border-[var(--text)]" },
    critical: { text: "Critical", cls: "bg-[var(--danger-solid)] text-[var(--danger-solid-ink)] border-[var(--danger-solid)]" },
  };
  const s = map[priority] ?? map.medium!;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-bold ${s.cls}`}>
      {priority === "critical" && <Flame size={12} strokeWidth={2.5} aria-hidden="true" />}
      {s.text}
    </span>
  );
}

/* ---- Complexity / difficulty level colours -------------------------------
   The assessment levels (a project's Complexity and Difficulty values)
   are coloured by level on the user's exact palette: Low and Low-medium
   read blue #006fee, Medium stays neutral zinc (no colour), Medium-high
   and High read orange #ff9f43, Very high and Extremely high read red
   #ee5253, and any other wording stays neutral. Green #10ac84 is never
   used here - it is reserved for genuine progress only. The badge
   classes reuse the theme's semantic tokens, whose text shades and
   tints are derived from those exact hexes so the badges stay readable
   in both colour schemes; the card shades are the bright variants that
   read on the always-dark project cards. MVP time is not a severity and
   never goes through this system - it always stays neutral. */

/* The Complexity / Difficulty scale, lowest first. One shared list so
   every dropdown that offers these values (the project form, the
   Manage table) always agrees. */
export const LEVEL_OPTIONS = [
  "Low",
  "Low-medium",
  "Medium",
  "Medium-high",
  "High",
  "Very high",
  "Extremely high",
];

export type LevelTone = "low" | "neutral" | "high" | "top";

export function levelTone(value: string): LevelTone {
  const v = value.trim().toLowerCase().replace(/[\s_]+/g, "-");
  if (v === "low" || v === "low-medium") return "low";
  if (v === "medium-high" || v === "high") return "high";
  if (v === "very-high" || v === "extremely-high") return "top";
  return "neutral";
}

const LEVEL_BADGE_CLS: Record<LevelTone, string> = {
  low: "bg-[var(--buy-bg)] text-[var(--buy)] border-[var(--buy-border)]",
  neutral: "bg-[var(--surface)] text-[var(--dim)] border-[var(--border)]",
  high: "bg-[var(--warning-bg)] text-[var(--warning)] border-[var(--warning-border)]",
  top: "bg-[var(--danger-bg)] text-[var(--danger)] border-[var(--danger-border)]",
};

export function LevelBadge({ value }: { value: string }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-bold ${LEVEL_BADGE_CLS[levelTone(value)]}`}
    >
      {value}
    </span>
  );
}

/** Text colour for a level value on the always-dark project cards;
 *  undefined keeps the card's normal muted colour (Medium / unknown). */
export function levelCardColor(value: string): string | undefined {
  const tone = levelTone(value);
  if (tone === "low") return "#5ea9ff";
  if (tone === "high") return "#ffb35c";
  if (tone === "top") return "#ff8589";
  return undefined;
}

export type BucketKey = "buy_now" | "buy_later" | "dont_buy_yet";

/**
 * The three equipment buckets are colour-coded - blue Buy now, orange
 * Buy later, red Don't buy yet - and still differ in format too, so
 * they never rely on colour alone: Buy now = solid filled badge, Buy
 * later = tinted outline badge, Don't buy yet = tinted badge on a
 * dashed panel with a ban icon. Buy now is blue on purpose: green read
 * as a project health / running status next to the label. Green stays
 * reserved for done / current / saved. Panel headers sit on the
 * bucket's soft tint; the HeroUI tables inside stay neutral.
 */
export const BUCKET_META: Record<
  BucketKey,
  { label: string; hint: string; badgeCls: string; panelCls: string; headCls: string; accentCls: string }
> = {
  buy_now: {
    label: "Buy now",
    hint: "Needed for this stage",
    badgeCls: "bg-[var(--buy-solid)] text-[var(--buy-solid-ink)] border-[var(--buy-solid)]",
    panelCls: "border-[var(--buy-border)]",
    headCls: "bg-[var(--buy-bg)] text-[var(--buy)]",
    accentCls: "accent-[var(--buy-solid)]",
  },
  buy_later: {
    label: "Buy later",
    hint: "Only once this stage works",
    badgeCls: "bg-[var(--warning-bg)] text-[var(--warning)] border-[var(--warning-border)]",
    panelCls: "border-[var(--warning-border)]",
    headCls: "bg-[var(--warning-bg)] text-[var(--warning)]",
    accentCls: "accent-[var(--warning-solid)]",
  },
  dont_buy_yet: {
    label: "Don't buy yet",
    hint: "Hold off - don't spend on these yet",
    badgeCls: "bg-[var(--danger-bg)] text-[var(--danger)] border-[var(--danger-border)]",
    panelCls: "border-dashed border-[var(--danger-border)]",
    headCls: "bg-[var(--danger-bg)] text-[var(--danger)]",
    accentCls: "accent-[var(--danger-solid)]",
  },
};

export function BucketBadge({ bucket }: { bucket: string }) {
  const m = BUCKET_META[bucket as BucketKey] ?? BUCKET_META.buy_later;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-extrabold uppercase tracking-wide ${m.badgeCls}`}
    >
      {bucket === "dont_buy_yet" && <Ban size={12} strokeWidth={2.5} aria-hidden="true" />}
      {m.label}
    </span>
  );
}

/* ---- HeroUI Table helpers -------------------------------------------------
   Tables in this app are HeroUI <Table> components (see @heroui/react),
   skinned to the app's neutral tokens in theme.css. These helpers provide
   the sortable-column behaviour the HeroUI table docs describe: a sort
   descriptor per table, and header labels rendered with HeroUI's own
   Table.SortableColumnHeader. */

export type TableSort = {
  column: string;
  direction: "ascending" | "descending";
};

export function applySort<T>(
  rows: readonly T[],
  sort: TableSort | null,
  value: (row: T, column: string) => string | number | null,
): T[] {
  if (!sort) return [...rows];
  const dir = sort.direction === "descending" ? -1 : 1;
  return [...rows].sort((a, b) => {
    const va = value(a, sort.column);
    const vb = value(b, sort.column);
    if (va == null && vb == null) return 0;
    if (va == null) return 1;
    if (vb == null) return -1;
    const cmp =
      typeof va === "number" && typeof vb === "number"
        ? va - vb
        : String(va).localeCompare(String(vb));
    return cmp * dir;
  });
}

/** Column header label rendered with HeroUI's Table.SortableColumnHeader,
    exactly as the table docs prescribe: forward the column render prop's
    sortDirection and HeroUI renders its ascending/descending indicator. */
export function SortHeaderLabel({
  children,
  sortDirection,
  align = "left",
}: {
  children: ReactNode;
  sortDirection?: "ascending" | "descending";
  align?: "left" | "right";
}) {
  return (
    <Table.SortableColumnHeader
      sortDirection={sortDirection}
      className={`flex items-center gap-1.5 ${align === "right" ? "justify-end" : ""}`}
    >
      {children}
    </Table.SortableColumnHeader>
  );
}

export function formatDateLabel(v: string): string {
  if (!v) return "";
  const d = new Date(`${v}T00:00:00`);
  if (Number.isNaN(d.getTime())) return v;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/** An ISO timestamp rendered as date + time in the viewer's own timezone,
    e.g. "29 Nov 2026, 12:26 pm" - used for the last-extracted stamp. */
export function formatDateTimeLabel(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

/** An ISO timestamp converted to the "YYYY-MM-DDTHH:mm" value a
    datetime-local input expects, in the viewer's local timezone. */
export function toDateTimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function isOverdue(v: string): boolean {
  if (!v) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const d = new Date(`${v}T00:00:00`);
  return !Number.isNaN(d.getTime()) && d < today;
}

type TextBlock =
  | { kind: "heading"; text: string }
  | { kind: "para"; text: string }
  | { kind: "bullets"; items: string[] }
  | { kind: "rows"; rows: { left: string; right: string }[] };

/**
 * Light structure convention for the free-text fields (stage guidance,
 * knowledge bodies): an ALL-CAPS line is a sub-heading, "Name - value"
 * lines become aligned rows (prices right-aligned, other values as chips),
 * "• " lines become bullets, and a one-line "Name $X; Name $Y" list
 * becomes price rows. Anything else stays a normal paragraph, so existing
 * plain text renders unchanged.
 */
function parseStructured(text: string): TextBlock[] {
  const blocks: TextBlock[] = [];
  const pushPara = (line: string) => {
    const last = blocks[blocks.length - 1];
    if (last?.kind === "para") last.text += ` ${line}`;
    else blocks.push({ kind: "para", text: line });
  };
  const pushBullet = (item: string) => {
    const last = blocks[blocks.length - 1];
    if (last?.kind === "bullets") last.items.push(item);
    else blocks.push({ kind: "bullets", items: [item] });
  };
  const pushRow = (left: string, right: string) => {
    const last = blocks[blocks.length - 1];
    if (last?.kind === "rows") last.rows.push({ left, right });
    else blocks.push({ kind: "rows", rows: [{ left, right }] });
  };
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    if ((line.match(/\$\s*[\d,]/g) ?? []).length >= 2 && line.includes(";")) {
      const segments = line.split(";").map((s) => s.trim()).filter(Boolean);
      const parsed = segments.map((seg) => {
        const m = seg.match(
          /^(.{1,60}?)\s*[\u2014\u2013-]?\s*(\$\s*[\d,][\d,]*(?:\s*[\u2013-]\s*[\d,]+)?\+?)$/,
        );
        return m?.[1] && m?.[2] ? { left: m[1].trim(), right: m[2].trim() } : null;
      });
      if (parsed.length > 0 && parsed.every((p) => p !== null)) {
        for (const p of parsed) {
          if (p) pushRow(p.left, p.right);
        }
        continue;
      }
    }
    const dash = line.match(/^(.+?)(?:\s+-\s+|\s+\u2014\s+|\s+\u2013\s+)(.+)$/);
    if (
      dash?.[1] &&
      dash?.[2] &&
      dash[1].trim().length <= 80 &&
      dash[2].trim().length <= 40 &&
      !dash[2].trim().endsWith(".")
    ) {
      pushRow(dash[1].trim(), dash[2].trim());
      continue;
    }
    if (
      line.length <= 70 &&
      /[A-Z]/.test(line) &&
      !/[a-z]/.test(line.replace(/\$/g, "")) &&
      !/[.!?]$/.test(line)
    ) {
      blocks.push({ kind: "heading", text: line });
      continue;
    }
    if (/^[•\-–]\s+/.test(line)) {
      pushBullet(line.replace(/^[•\-–]\s+/, ""));
      continue;
    }
    pushPara(line);
  }
  return blocks;
}

export function StructuredText({
  text,
  fullWidth = false,
  copyable = false,
}: {
  text: string;
  fullWidth?: boolean;
  /** Knowledge-base bodies pass this: the value side of each name - value
   *  row copies on tap, and hex codes in prose become copy tokens. Stage
   *  guidance leaves it off - values there are read, not lifted out. */
  copyable?: boolean;
}) {
  const blocks = parseStructured(text);
  return (
    // Prose measure: long guidance text stays within ~75 characters per
    // line even on a full-width desktop layout, unless the caller asks
    // for full width (knowledge-base bodies do).
    <div className={fullWidth ? undefined : "max-w-[75ch]"}>
      {blocks.map((b, i) => {
        if (b.kind === "heading") {
          return (
            <p
              key={i}
              className="mt-3 text-xs font-bold uppercase tracking-wide text-[var(--text)] first:mt-0"
            >
              {b.text}
            </p>
          );
        }
        if (b.kind === "rows") {
          return (
            <div
              key={i}
              className="mt-1.5 divide-y divide-[var(--border)] overflow-hidden rounded-md border border-[var(--border)] bg-[var(--surface)]"
            >
              {b.rows.map((r, j) => (
                <div
                  key={j}
                  className="grid grid-cols-[minmax(0,9rem)_1fr] items-baseline gap-x-3 px-3 py-1.5 sm:grid-cols-[minmax(0,14rem)_1fr] sm:gap-x-4"
                >
                  <span className="text-sm font-medium text-[var(--text)]">{r.left}</span>
                  {r.right.startsWith("$") ? (
                    copyable ? (
                      <span>
                        <CopyableValue
                          bare
                          value={r.right}
                          className="tnum text-sm font-bold text-[var(--text)]"
                        />
                      </span>
                    ) : (
                      <span className="tnum text-sm font-bold text-[var(--text)]">
                        {r.right}
                      </span>
                    )
                  ) : copyable ? (
                    <span>
                      <span className="inline-block rounded-full bg-[var(--surface-alt)] px-2 py-0.5 text-xs font-semibold text-[var(--dim)]">
                        <CopyableText text={r.right} />
                      </span>
                    </span>
                  ) : (
                    <span>
                      <span className="inline-block rounded-full bg-[var(--surface-alt)] px-2 py-0.5 text-xs font-semibold text-[var(--dim)]">
                        {r.right}
                      </span>
                    </span>
                  )}
                </div>
              ))}
            </div>
          );
        }
        if (b.kind === "bullets") {
          return (
            <ul key={i} className="mt-1 space-y-1">
              {b.items.map((item, j) => (
                <li key={j} className="flex gap-2 text-sm text-[var(--text)]">
                  <span aria-hidden="true" className="font-bold text-[var(--dim)]">
                    •
                  </span>
                  <span>{copyable ? <CopyableText text={item} /> : item}</span>
                </li>
              ))}
            </ul>
          );
        }
        return (
          <p key={i} className="text-sm leading-relaxed text-[var(--text)]">
            {copyable ? <CopyableText text={b.text} /> : b.text}
          </p>
        );
      })}
    </div>
  );
}

/** Same heading test parseStructured uses: a short ALL-CAPS line. */
function isSectionHeading(line: string): boolean {
  return (
    line.length <= 70 &&
    /[A-Z]/.test(line) &&
    !/[a-z]/.test(line.replace(/\$/g, "")) &&
    !/[.!?]$/.test(line)
  );
}

const isBulletLine = (line: string) => /^[•\-–]\s+/.test(line);
const bulletText = (line: string) => line.replace(/^[•\-–]\s+/, "");

/**
 * The takeaways of a knowledge entry, pulled from its body so they can be
 * shown highlighted on the collapsed card - no need to open the entry to
 * get the point. Convention: the bullets under a "KEY POINTS" heading.
 * Fallback for entries written without one: the first run of bullets in
 * the body. Returns [] when the body has no bullets at all.
 */
export function extractKeyPoints(body: string): string[] {
  const lines = body.split("\n").map((l) => l.trim());
  const collect = (from: number, cap: number): string[] => {
    const out: string[] = [];
    for (let i = from; i < lines.length; i++) {
      const line = lines[i] ?? "";
      if (!line) continue;
      if (isBulletLine(line)) {
        out.push(bulletText(line));
        if (out.length >= cap) break;
        continue;
      }
      break;
    }
    return out;
  };
  const kpIdx = lines.findIndex(
    (l) => isSectionHeading(l) && /^KEY POINTS?$/.test(l),
  );
  if (kpIdx >= 0) {
    const pts = collect(kpIdx + 1, 6);
    if (pts.length > 0) return pts;
  }
  const firstBullet = lines.findIndex(isBulletLine);
  if (firstBullet >= 0) return collect(firstBullet, 4);
  return [];
}

/** Body with the KEY POINTS section removed - the expanded view shows the
 *  points in their highlight panel, so the detail below shouldn't repeat them. */
export function stripKeyPointsSection(body: string): string {
  const lines = body.split("\n");
  const idx = lines.findIndex((l) => {
    const t = l.trim();
    return isSectionHeading(t) && /^KEY POINTS?$/.test(t);
  });
  if (idx < 0) return body;
  let i = idx + 1;
  for (; i < lines.length; i++) {
    const t = (lines[i] ?? "").trim();
    if (!t || isBulletLine(t)) continue;
    break;
  }
  return [...lines.slice(0, idx), ...lines.slice(i)].join("\n").trim();
}

/** Wraps occurrences of the search query in a <mark> so matches jump out. */
export function HighlightText({ text, query }: { text: string; query?: string }) {
  const q = (query ?? "").trim();
  if (q.length < 2) return <>{text}</>;
  const lower = text.toLowerCase();
  const needle = q.toLowerCase();
  const parts: ReactNode[] = [];
  let pos = 0;
  let k = 0;
  for (;;) {
    const hit = lower.indexOf(needle, pos);
    if (hit < 0) break;
    if (hit > pos) parts.push(text.slice(pos, hit));
    parts.push(
      <mark
        key={k++}
        className="rounded-sm bg-[var(--warning-border)] px-0.5 text-inherit"
      >
        {text.slice(hit, hit + needle.length)}
      </mark>,
    );
    pos = hit + needle.length;
  }
  if (pos < text.length) parts.push(text.slice(pos));
  return <>{parts}</>;
}

/* ---- Click-to-copy values -------------------------------------------------
   Knowledge entries store values the user needs back out - above all hex
   colour codes like #00FFD1 from a palette. Those values render as plain
   text tokens, NOT buttons: tapping the token itself copies it, and a
   small check flashes in place as the only confirmation. Deliberately
   narrow: only hex codes are picked out of running prose, plus the value
   side of StructuredText's name - value rows (already separated there). */

const HEX_TOKEN = /^#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})$/;

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

export function CopyableValue({
  value,
  className = "",
  bare = false,
}: {
  value: string;
  className?: string;
  /** Bare: the value already sits in its own chip / column, so no dotted
   *  underline hint is drawn - it still copies on tap. */
  bare?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const isHex = HEX_TOKEN.test(value);
  return (
    <button
      type="button"
      className={`hq-inline inline-flex cursor-pointer items-center gap-1 text-left align-baseline ${
        bare
          ? ""
          : "underline decoration-[var(--dim)] decoration-dotted underline-offset-4 hover:decoration-[var(--text)]"
      } ${className}`}
      aria-label={`Copy ${value}`}
      title={`Tap to copy ${value}`}
      onClick={async () => {
        if (await copyTextToClipboard(value)) {
          setCopied(true);
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => setCopied(false), 1200);
        }
      }}
    >
      {isHex && (
        <span
          aria-hidden="true"
          className="inline-block h-3 w-3 shrink-0 rounded-sm border border-[var(--border)]"
          style={{ backgroundColor: value }}
        />
      )}
      <span>{value}</span>
      {copied && (
        <Check
          size={12}
          strokeWidth={3}
          className="shrink-0 text-[var(--success)]"
          aria-hidden="true"
        />
      )}
      {copied && <span className="sr-only">Copied</span>}
    </button>
  );
}

/** Text with hex colour codes picked out as click-to-copy tokens; the rest
 *  renders through HighlightText so search highlighting still works. */
export function CopyableText({ text, query }: { text: string; query?: string }) {
  const re = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})\b/g;
  const parts: ReactNode[] = [];
  let last = 0;
  let k = 0;
  for (const m of text.matchAll(re)) {
    const idx = m.index ?? 0;
    if (idx > last) {
      parts.push(<HighlightText key={k++} text={text.slice(last, idx)} query={query} />);
    }
    parts.push(<CopyableValue key={k++} value={m[0]} />);
    last = idx + m[0].length;
  }
  if (parts.length === 0) return <HighlightText text={text} query={query} />;
  if (last < text.length) {
    parts.push(<HighlightText key={k++} text={text.slice(last)} query={query} />);
  }
  return <>{parts}</>;
}

/**
 * Takeaway list for a knowledge entry: no background colour anywhere -
 * the highlight is carried by font colour instead: the "Key points"
 * label and the star bullets are green (the progress green, #10ac84
 * family). The lead phrase of each point (the part before a hyphen) is
 * bolded so the eye lands on the rule first, detail second.
 */
export function KeyPointsPanel({
  points,
  query,
}: {
  points: string[];
  query?: string;
}) {
  if (points.length === 0) return null;
  return (
    <div>
      <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[var(--success)]">
        <Lightbulb size={14} aria-hidden="true" />
        Key points
      </p>
      <ul className="mt-2 space-y-1.5">
        {points.map((p, i) => {
          const dash = p.match(/^(.{1,60}?)(?:\s+-\s+|\s+\u2014\s+)(.+)$/);
          return (
            <li
              key={i}
              className="flex gap-2 text-sm leading-snug text-[var(--text)]"
            >
              <Star
                size={13}
                className="mt-1 shrink-0 text-[var(--success-solid)]"
                fill="currentColor"
                aria-hidden="true"
              />
              <span>
                {dash?.[1] && dash?.[2] ? (
                  <>
                    <strong className="font-bold">
                      <CopyableText text={dash[1]} query={query} />
                    </strong>
                    {" - "}
                    <CopyableText text={dash[2]} query={query} />
                  </>
                ) : (
                  <CopyableText text={p} query={query} />
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/* ---- Rule checklists ------------------------------------------------------
   Knowledge sections whose nature is rules, checks or warnings (DESIGN
   RULES, DATABASE RULES, BEFORE YOU PAY, VERIFY IT YOURSELF, WATCH OUT,
   AVOID ON THE A1...) render as an always-dark checklist panel instead
   of a plain bullet list, matching the dark project cards: a header
   with a shield icon, the section name in teal, a "n /m Checked" pill
   and a small icon-only copy-all button (deliberately no labelled
   copy-for-a-file button); rows divided by hairlines, each with a
   round checkbox, a coloured category badge (CORE teal, PACING purple,
   AVOID red, CONTRAST amber, TOOLS green; section tags like DATA /
   TEST / CHECK stay neutral slate) and the full rule text always
   visible - bold lead, muted detail after it. Contrast rules also get tiny
   Aa example pills - red on dark marked wrong, black on white marked
   right - so the rule is visible, not just described. Checked state is
   a working aid while reviewing, kept in a module map so it survives
   collapsing and re-expanding the entry during the session. Spec,
   mapping and price sections are NOT rules: they keep the row layout
   StructuredText already gives them. */

/** Heading test for splitting a knowledge body into sections: the
 *  strict ALL-CAPS test, or a line that opens with a long uppercase run
 *  (catches headings with a lowercase note in brackets, e.g. "VISUAL
 *  LANGUAGE BIBLE (fix before mass production)"). */
function isKbHeading(line: string): boolean {
  if (isSectionHeading(line)) return true;
  if (line.length > 70 || /[.!?]$/.test(line)) return false;
  return /^[A-Z][A-Z0-9 &/(),-]{7,}/.test(line);
}

export function splitKbSections(
  text: string,
): { heading: string | null; body: string }[] {
  const sections: { heading: string | null; lines: string[] }[] = [
    { heading: null, lines: [] },
  ];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line && isKbHeading(line)) {
      sections.push({ heading: line, lines: [] });
    } else {
      sections[sections.length - 1]!.lines.push(raw);
    }
  }
  return sections
    .filter((s) => s.heading !== null || s.lines.some((l) => l.trim()))
    .map((s) => ({ heading: s.heading, body: s.lines.join("\n").trim() }));
}

/** Whether a section heading names a rules / checklist section, and the
 *  badge its rows carry by default. Returns null for sections that are
 *  specs, mappings or prices - those keep the plain structured layout. */
export function kbSectionCategory(heading: string): string | null {
  const h = heading.toUpperCase();
  if (h.includes("DESIGN RULES")) return "CORE";
  if (h.includes("DATABASE RULES")) return "DATA";
  if (h.includes("DEPLOYMENT RULES")) return "DEPLOY";
  if (h.includes("AGENT TEAM RULES")) return "TEAM";
  if (h.includes("BEFORE YOU PAY")) return "CHECK";
  if (h.includes("VERIFY IT YOURSELF")) return "TEST";
  if (h.includes("ASK EVERY SUPPLIER")) return "ASK";
  if (h.includes("TEST BEFORE YOU COMMIT")) return "TEST";
  if (h.includes("WATCH OUT")) return "AVOID";
  if (h.includes("VISUAL LANGUAGE BIBLE")) return "STYLE";
  if (h.includes("FOUNDATION BEFORE CODE")) return "RULE";
  if (h.includes("NEVER BREAK")) return "CORE";
  if (h.includes("AVOID ON THE")) return "AVOID";
  if (h.includes("RULES")) return "RULE";
  if (h.includes("CHECKLIST")) return "CHECK";
  if (h.includes("MILESTONE")) return "CHECK";
  return null;
}

const RULE_BADGE_STYLES: Record<string, { bg: string; color: string }> = {
  CORE: { bg: "#0b3b36", color: "#2fd6c0" },
  ASSET: { bg: "#3b2764", color: "#d0bfff" },
  QUALITY: { bg: "#713f12", color: "#fde68a" },
  GOVERNANCE: { bg: "#0c3a54", color: "#7dd3fc" },
  STORAGE: { bg: "#0c4a30", color: "#3ed598" },
  TOOLS: { bg: "#134e4a", color: "#5eead4" },
  PACING: { bg: "#3d2a6e", color: "#c9b8ff" },
  AVOID: { bg: "#e5484d", color: "#ffffff" },
  CONTRAST: { bg: "#7c4a03", color: "#ffd479" },
};
const RULE_BADGE_NEUTRAL = { bg: "#262b33", color: "#c9ccd4" };

/** Badge for one rule: meaning first (contrast, a don't, licences,
 *  asset handling, quality checks, storage, pacing, tools), otherwise
 *  the section's own tag. The asset / quality / governance / storage
 *  tags follow the reference dashboard's rule taxonomy. */
function categorizeRule(text: string, sectionCategory: string): string {
  const t = text.toLowerCase();
  if (/\bcontrast\b/.test(t) || /(red|dark green|yellow)[^.;]{0,50}(text|background)/.test(t)) {
    return "CONTRAST";
  }
  if (sectionCategory === "AVOID") return "AVOID";
  if (/licen[cs]e|dependencies|dependency|record of/.test(t)) return "GOVERNANCE";
  if (/metadata|regenerat|reus|outfit|independent of|approved (model|animation|character)/.test(t)) {
    return "ASSET";
  }
  if (/validat|inspect|looked at|preview|low-resolution|low resolution|frame rate|dimensions|playback/.test(t)) {
    return "QUALITY";
  }
  if (/\blocally\b|under the project|director(y|ies)|folder/.test(t)) return "STORAGE";
  if (/\bhook\b|\bminutes?\b|sweet spot|one topic/.test(t)) return "PACING";
  if (/\btools?\b|capcut|canva|manim|blender/.test(t)) return "TOOLS";
  // A prohibition with no stronger topic of its own: inside a CORE
  // rules card (the screenshot's design-rules card badges "Never
  // overwrite the approved master character" as CORE) it keeps the
  // section's badge; anywhere else a bare don't is an AVOID.
  if (/^(do not|don't|never|avoid)\b/.test(t)) {
    return sectionCategory === "CORE" ? "CORE" : "AVOID";
  }
  return sectionCategory;
}

/** Bold lead / muted detail split, giving every rule the reference
 *  card's two text weights: the rule itself in bold, its explanation in
 *  regular weight after it. Rules written as two sentences ("Never
 *  overwrite the approved master character. Keep master.blend
 *  read-only once locked.") split at the first sentence end - the lead
 *  keeps its full stop and the detail follows after a plain space.
 *  Otherwise the part before the first " - ", "; " or ": " is the
 *  takeaway, rejoined with " - " (the hyphen separator). */
function splitRuleLead(text: string): { lead: string; detail: string; joiner: string } {
  const sentence = text.match(/^(.{10,100}?\.)\s+(\S.*)$/);
  if (sentence && sentence[1] && sentence[2]) {
    return { lead: sentence[1].trim(), detail: sentence[2].trim(), joiner: " " };
  }
  for (const sep of [" - ", "; ", ": "]) {
    const idx = text.indexOf(sep);
    if (idx > 0 && idx <= 70) {
      const lead = text.slice(0, idx).trim();
      const detail = text.slice(idx + sep.length).trim();
      if (lead && detail) return { lead, detail, joiner: " - " };
    }
  }
  return { lead: text, detail: "", joiner: "" };
}

/** The contrast rule made visible: red Aa on dark is wrong, black Aa on
 *  white is right. Decorative - the rule text itself says the same. */
function ContrastPills() {
  return (
    <>
      <span className="mt-2 flex flex-wrap items-center gap-2" aria-hidden="true">
        <span className="inline-flex items-center gap-1.5 rounded-md bg-[#26262b] px-2 py-1">
          <span className="text-sm font-bold" style={{ color: "#e5484d" }}>
            Aa
          </span>
          <X size={13} strokeWidth={3} style={{ color: "#e5484d" }} />
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-md bg-white px-2 py-1">
          <span className="text-sm font-bold text-black">Aa</span>
          <Check size={13} strokeWidth={3} style={{ color: "#0b6e54" }} />
        </span>
      </span>
      <span className="sr-only">
        Example: red text on a dark background is hard to read; black text on
        white is clear.
      </span>
    </>
  );
}

const ruleCheckStore = new Map<string, Set<number>>();

export function RulesChecklist({
  storageKey,
  title,
  rules,
  defaultCategory,
  appliesTo,
}: {
  storageKey: string;
  title: string;
  rules: string[];
  defaultCategory: string;
  /** Footer context line, e.g. the entry or project this checklist
   *  belongs to ("CLAUDE.md & all 12 stages" in the reference). */
  appliesTo?: string;
}) {
  const [checked, setChecked] = useState<ReadonlySet<number>>(
    () => new Set(ruleCheckStore.get(storageKey) ?? []),
  );
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const toggle = (i: number) => {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      ruleCheckStore.set(storageKey, next);
      return next;
    });
  };

  const toggleAll = () => {
    const allChecked = rules.length > 0 && checked.size >= rules.length;
    const next = allChecked ? new Set<number>() : new Set(rules.map((_, i) => i));
    ruleCheckStore.set(storageKey, next);
    setChecked(next);
  };

  const copyAll = async () => {
    const text = `${title}\n${rules.map((r) => `- ${r}`).join("\n")}`;
    if (await copyTextToClipboard(text)) {
      setCopied(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1200);
    }
  };

  return (
    <section
      aria-label={title}
      className="overflow-hidden rounded-[var(--radius)] border border-[var(--card-border)] bg-[var(--card-bg)] text-[var(--card-text)]"
    >
      <div className="flex items-center gap-2.5 px-4 py-3">
        <ShieldCheck
          size={18}
          className="shrink-0 text-[var(--teal-solid)]"
          aria-hidden="true"
        />
        <h4 className="min-w-0 flex-1 font-display text-sm font-extrabold uppercase tracking-widest text-[var(--teal-solid)]">
          {title}
        </h4>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--card-panel)] px-2.5 py-1 text-xs font-semibold text-[var(--card-soft)]">
          {checked.size > 0 && (
            <Check
              size={12}
              strokeWidth={3}
              className="text-[var(--success-solid)]"
              aria-hidden="true"
            />
          )}
          {checked.size} /{rules.length} Checked
        </span>
        <button
          type="button"
          className="hq-compact inline-flex shrink-0 items-center justify-center rounded-md border border-[var(--card-border)] p-2 text-[var(--card-soft)]"
          aria-label={`Copy all rules under ${title}`}
          title="Copy all rules"
          onClick={copyAll}
        >
          {copied ? (
            <Check size={16} className="text-[var(--success-solid)]" aria-hidden="true" />
          ) : (
            <Copy size={16} aria-hidden="true" />
          )}
        </button>
        {copied && <span className="sr-only">Rules copied</span>}
      </div>
      <ul className="divide-y divide-[var(--card-border)] border-t border-[var(--card-border)]">
        {rules.map((rule, i) => {
          const cat = categorizeRule(rule, defaultCategory);
          const badge = RULE_BADGE_STYLES[cat] ?? RULE_BADGE_NEUTRAL;
          const { lead, detail, joiner } = splitRuleLead(rule);
          const isChecked = checked.has(i);
          return (
            <li key={i} className="flex items-start gap-3 px-4 py-3">
              <button
                type="button"
                aria-pressed={isChecked}
                aria-label={`${isChecked ? "Uncheck" : "Check"} rule: ${lead}`}
                onClick={() => toggle(i)}
                className="hq-inline mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2"
                style={{
                  borderColor: isChecked ? "var(--success-solid)" : "#4a5058",
                  backgroundColor: isChecked ? "var(--success-solid)" : "transparent",
                }}
              >
                {isChecked && (
                  <Check
                    size={14}
                    strokeWidth={3.5}
                    style={{ color: "var(--success-solid-ink)" }}
                    aria-hidden="true"
                  />
                )}
              </button>
              <div className={`min-w-0 flex-1 ${isChecked ? "opacity-50" : ""}`}>
                <p className="text-sm leading-relaxed">
                  <span
                    className="mr-2 inline-block rounded px-1.5 py-0.5 align-middle text-[10px] font-extrabold uppercase tracking-wider"
                    style={{ backgroundColor: badge.bg, color: badge.color }}
                  >
                    {cat}
                  </span>
                  <strong
                    className={`font-bold text-[var(--card-text)] ${isChecked ? "line-through" : ""}`}
                  >
                    <CopyableText text={lead} />
                  </strong>
                  {detail && (
                    <span className="font-normal text-[var(--card-soft)]">
                      {joiner}
                      {detail}
                    </span>
                  )}
                </p>
                {cat === "CONTRAST" && <ContrastPills />}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--card-border)] px-4 py-2.5">
        <span className="flex min-w-0 items-center gap-2 text-xs text-[var(--card-dim)]">
          <span className="shrink-0 font-semibold uppercase tracking-wider">Applies to</span>
          <span className="inline-flex min-w-0 items-center gap-1.5 rounded-md border border-[var(--card-border)] bg-[var(--card-panel)] px-2 py-1 font-medium text-[var(--card-text)]">
            <ListChecks size={13} className="shrink-0 text-[var(--success-solid)]" aria-hidden="true" />
            <span className="truncate">{appliesTo ?? title}</span>
          </span>
        </span>
        <button
          type="button"
          className="hq-compact shrink-0 px-1 text-xs font-semibold text-[var(--teal-solid)]"
          onClick={toggleAll}
        >
          Toggle all
        </button>
      </div>
    </section>
  );
}

/* ---- Pipeline stage grids -------------------------------------------------
   A knowledge section written as a gated stage list - an optional
   "Milestone ..." line, then one "N. Name - Outcome" line per stage,
   with stages in the first milestone carrying a trailing "(M1)" -
   renders as the pipeline panel instead of a plain card: an
   always-dark panel with the milestone as a gold pill in its header
   and the stages as a grid of tappable cards (three to a row on wide
   screens, stacking on phones), each with a checkbox, the bold
   "N. Name", a gold M1 badge where the stage belongs to the first
   milestone, and the outcome line in muted text under the name.
   Ticking a card strikes the name through. Like the rule checklists,
   the ticks are a working aid while the page is open only - kept in a
   module map so they survive collapsing the entry, never saved. Gold
   is the only accent (milestone pill, M1 badges); green appears only
   on a checked box and its card border. Detection is strict: every
   line must parse and the stages must be numbered 1..N in order, so
   prose sections are never forced into the shape. */

export type PipelineStage = {
  n: number;
  name: string;
  outcome: string;
  milestone: boolean;
};

const PIPELINE_STAGE_LINE = /^(\d{1,2})\.\s+(.+?)\s+-\s+(.+?)\s*(\(M1\))?$/;

export function parsePipelineStages(
  body: string,
): { milestone: string | null; stages: PipelineStage[] } | null {
  const lines = body
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 6) return null;
  let milestone: string | null = null;
  const stages: PipelineStage[] = [];
  for (const line of lines) {
    if (milestone === null && stages.length === 0 && /^Milestone\b/i.test(line)) {
      milestone = line;
      continue;
    }
    const m = line.match(PIPELINE_STAGE_LINE);
    if (!m) return null;
    stages.push({
      n: Number(m[1]),
      name: (m[2] ?? "").trim(),
      outcome: (m[3] ?? "").trim(),
      milestone: m[4] != null,
    });
  }
  if (stages.length < 6) return null;
  if (!stages.every((s, i) => s.n === i + 1)) return null;
  return { milestone, stages };
}

const pipelineCheckStore = new Map<string, Set<number>>();

export function PipelineGrid({
  storageKey,
  title,
  milestone,
  stages,
  itemNoun = "stage",
}: {
  storageKey: string;
  title: string;
  milestone: string | null;
  stages: PipelineStage[];
  /** Word used in each card's accessible label: "stage" for a gated
   *  pipeline, "concept" when the same grid renders a concept list
   *  (KB 19's exploration machines). Display text is unchanged. */
  itemNoun?: string;
}) {
  const [checked, setChecked] = useState<ReadonlySet<number>>(
    () => new Set(pipelineCheckStore.get(storageKey) ?? []),
  );

  const toggle = (n: number) => {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(n)) next.delete(n);
      else next.add(n);
      pipelineCheckStore.set(storageKey, next);
      return next;
    });
  };

  return (
    <section
      aria-label={title}
      className="overflow-hidden rounded-[14px] border border-[var(--card-border)] bg-[var(--card-bg)] text-[var(--card-text)]"
    >
      <div className="flex flex-col items-start gap-2 px-5 py-4 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
        <h4 className="min-w-0 flex-1 font-display text-base font-extrabold uppercase tracking-wider text-[var(--card-text)]">
          {title}
        </h4>
        {milestone && (
          <span
            className="shrink-0 rounded-full px-3 py-1 text-xs font-bold"
            style={{
              border: "1px solid var(--gold-solid)",
              color: "var(--gold-solid)",
              backgroundColor: "rgba(217, 164, 65, 0.12)",
            }}
          >
            {milestone}
          </span>
        )}
      </div>
      <div className="grid grid-cols-1 gap-3 px-4 pb-4 sm:grid-cols-2 lg:grid-cols-3">
        {stages.map((s) => {
          const isChecked = checked.has(s.n);
          return (
            <button
              key={s.n}
              type="button"
              aria-pressed={isChecked}
              aria-label={`${isChecked ? "Uncheck" : "Check off"} ${itemNoun} ${s.n}: ${s.name}`}
              onClick={() => toggle(s.n)}
              className="flex items-start gap-3 rounded-[10px] border p-4 text-left"
              style={{
                borderColor: isChecked
                  ? "var(--success-solid)"
                  : "var(--card-border)",
                backgroundColor: "#0f1114",
              }}
            >
              <span
                aria-hidden="true"
                className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2"
                style={{
                  borderColor: isChecked ? "var(--success-solid)" : "#4a5058",
                  backgroundColor: isChecked
                    ? "var(--success-solid)"
                    : "transparent",
                }}
              >
                {isChecked && (
                  <Check
                    size={14}
                    strokeWidth={3.5}
                    style={{ color: "var(--success-solid-ink)" }}
                  />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span
                  className={`block text-sm font-bold leading-snug ${
                    isChecked
                      ? "text-[var(--card-dim)] line-through"
                      : "text-[var(--card-text)]"
                  }`}
                >
                  {s.n}. {s.name}
                </span>
                <span className="mt-0.5 block text-sm leading-snug text-[var(--card-dim)]">
                  {s.outcome}
                </span>
              </span>
              {s.milestone && (
                <span
                  className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-extrabold tracking-wide"
                  style={{
                    border: "1px solid var(--gold-solid)",
                    color: "var(--gold-solid)",
                    backgroundColor: "rgba(217, 164, 65, 0.12)",
                  }}
                >
                  M1
                </span>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}

/* ---- Directory trees ------------------------------------------------------
   Knowledge sections that describe a folder structure (the studio repo
   layout, a master character's folder, a skills tree) render as the
   reference dashboard's interactive explorer instead of plain text: a
   mono tree on an always-dark panel, one tappable row per folder or
   file, and an info box under it showing the selected node's full path
   and what the stored text says about it. Detection is conservative:
   a section only becomes a tree when most of its lines plainly are
   tree lines (box-drawing glyphs, or names ending in "/"), so prose
   sections are never forced into the shape. */

export type TreeLine = {
  name: string;
  depth: number;
  isFolder: boolean;
  note: string;
  path: string;
};

function isTreeShapedLine(line: string): boolean {
  const t = line.trim();
  if (!t) return false;
  if (/[├└]/.test(t)) return true;
  const bare = t
    .replace(/^[│\s]+/, "")
    .replace(/^[•\-–]\s+/, "")
    .split(/\s+-\s+/)[0]!
    .trim();
  return /\/$/.test(bare) || /^[\w.()-]+\/[\w./()-]*$/.test(bare);
}

export function looksLikeTree(text: string): boolean {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  if (lines.length < 3) return false;
  const shaped = lines.filter(isTreeShapedLine).length;
  return shaped >= 3 && shaped / lines.length >= 0.5;
}

export function parseTreeLines(text: string): TreeLine[] {
  const out: TreeLine[] = [];
  const stack: string[] = [];
  for (const raw of text.split("\n")) {
    if (!raw.trim()) continue;
    // Depth: one level per 4 columns of indent, counting the box-drawing
    // guides as columns too; a line carrying a branch glyph sits one
    // level below its parent line.
    const glyphAt = raw.search(/[├└]/);
    const lead = raw.match(/^[\s│]*/)?.[0] ?? "";
    let depth = Math.floor(lead.length / 4);
    if (glyphAt >= 0) depth = Math.max(depth, Math.floor(glyphAt / 4));
    let rest = raw
      .replace(/^[\s│├└─]+/, "")
      .replace(/^[•\-–]\s+/, "")
      .trim();
    if (!rest) continue;
    // A trailing " - note" or ": note" on the line is the node's own
    // description, shown in the info box when the node is selected.
    let note = "";
    const sep = rest.match(/^(.+?)(?:\s+-\s+|:\s+)(.+)$/);
    if (sep?.[1] && sep[2] && !/^https?:\/\//.test(sep[1])) {
      rest = sep[1].trim();
      note = sep[2].trim();
    }
    const isFolder = rest.endsWith("/") || !rest.slice(1).includes(".");
    const name = rest.replace(/\/$/, "");
    stack.length = depth;
    stack[depth] = name;
    const path = stack.filter(Boolean).join("/");
    out.push({ name: rest, depth, isFolder, note, path });
  }
  return out;
}

export function DirectoryTree({
  title,
  text,
}: {
  title: string;
  text: string;
}) {
  const nodes = parseTreeLines(text);
  const [selected, setSelected] = useState(0);
  const node = nodes[Math.min(selected, Math.max(0, nodes.length - 1))];
  if (!node) return null;
  const rootName = nodes[0]?.name ?? "";
  return (
    <section
      aria-label={title}
      className="overflow-hidden rounded-[var(--radius)] border border-[var(--card-border)] bg-[var(--card-bg)] text-[var(--card-text)]"
    >
      <div className="flex items-center gap-2.5 px-4 py-3">
        <Folder size={17} className="shrink-0 text-[#c9b8ff]" aria-hidden="true" />
        <h4 className="min-w-0 flex-1 font-display text-sm font-extrabold uppercase tracking-widest text-[var(--card-soft)]">
          {title}
        </h4>
        <span className="shrink-0 rounded-full bg-[var(--card-panel)] px-2.5 py-1 font-mono text-xs text-[var(--card-soft)]">
          {nodes.length} nodes
        </span>
      </div>
      <div className="border-t border-[var(--card-border)] px-2 py-2">
        <ul className="max-h-[330px] overflow-y-auto">
          {nodes.map((n, i) => (
            <li key={i}>
              <button
                type="button"
                aria-pressed={i === selected}
                aria-label={`Inspect ${n.path}`}
                className={`hq-inline flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left font-mono text-xs ${
                  i === selected
                    ? "bg-[var(--card-panel)] text-[var(--card-text)]"
                    : "text-[var(--card-soft)] hover:bg-[var(--card-panel)]"
                }`}
                style={{ paddingLeft: `${0.5 + n.depth * 1.25}rem` }}
                onClick={() => setSelected(i)}
              >
                {n.isFolder ? (
                  <Folder size={13} className="shrink-0 text-[#c9b8ff]" aria-hidden="true" />
                ) : (
                  <File size={13} className="shrink-0 text-[var(--teal-solid)]" aria-hidden="true" />
                )}
                <span className={n.isFolder ? "font-semibold" : ""}>{n.name}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="border-t border-[var(--card-border)] px-4 py-3">
        <div className="rounded-md border border-[var(--card-border)] bg-[var(--card-panel)] px-3 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="break-all font-mono text-xs font-semibold text-[#c9b8ff]">
              {node.path}
            </span>
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--card-dim)]">
              {node.depth === 0
                ? "Root"
                : node.isFolder
                  ? `Folder in ${rootName}`
                  : `File in ${rootName}`}
            </span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-[var(--card-soft)]">
            {node.note ||
              (node.isFolder
                ? "A folder in this structure. Tap another row to inspect it."
                : "A file in this structure. Tap another row to inspect it.")}
          </p>
        </div>
      </div>
    </section>
  );
}

/* ---- Development Stage and Operational Status ------------------------------
   Every project carries two values, each with its own exact colour as
   picked by the user: the Development Stage (stored in the project's
   `status` field) says how far the project has developed, and the
   Operational Status says whether it is live right now. The hex is the
   badge border and the tint source everywhere; the text shade keeps
   the label readable - the exact hex on the always-dark project cards,
   a contrast-checked shade on the page (light and dark) stamps. */

export const DEV_STAGE_META: Record<string, { label: string; hex: string; text: string }> = {
  idea: { label: "Idea", hex: "#0abde3", text: "var(--stage-idea-text)" },
  research: { label: "Research", hex: "#9b59b6", text: "var(--stage-research-text)" },
  planning: { label: "Planning", hex: "#f39c12", text: "var(--stage-planning-text)" },
  building: { label: "Building", hex: "#0984e3", text: "var(--stage-building-text)" },
  prototype: { label: "Prototype", hex: "#e84393", text: "var(--stage-prototype-text)" },
  operational: { label: "Operational", hex: "#27ae60", text: "var(--stage-operational-text)" },
  expansion: { label: "Expansion", hex: "#e67e22", text: "var(--stage-expansion-text)" },
};

export const OP_STATUS_META: Record<string, { label: string; hex: string; text: string }> = {
  active: { label: "Active", hex: "#27ae60", text: "var(--op-active-text)" },
  on_hold: { label: "On Hold", hex: "#f39c12", text: "var(--op-on-hold-text)" },
  dormant: { label: "Dormant", hex: "#8395a7", text: "var(--op-dormant-text)" },
  rejected: { label: "Rejected", hex: "#d63031", text: "var(--op-rejected-text)" },
  archived: { label: "Archived", hex: "#636e72", text: "var(--op-archived-text)" },
};

export function devStageLabel(status: string): string {
  return DEV_STAGE_META[status]?.label ?? "Idea";
}

export function opStatusLabel(status: string): string {
  return OP_STATUS_META[status]?.label ?? "Active";
}

/** A project counts as closed when its Operational Status is Archived
 *  or Rejected - the replacement for the old done / archived status
 *  checks behind the overdue and attention lists. */
export function isClosedProject(p: { operationalStatus: string }): boolean {
  return p.operationalStatus === "archived" || p.operationalStatus === "rejected";
}

/** Quick-change dropdown behind a header stamp, used when the caller
 *  passes onChange: the stamp itself becomes the button - same border,
 *  tint and coloured value text as the read-only stamp, plus a small
 *  chevron so it reads as tappable - and the menu lists every value in
 *  its own colour. Picking a value calls onChange straight away; the
 *  caller saves immediately, so there is no save button or form. The
 *  menu closes on an outside tap or Escape. */
function StampDropdown({
  meta,
  fallbackKey,
  value,
  label,
  rotated,
  disabled,
  onChange,
}: {
  meta: Record<string, { label: string; hex: string; text: string }>;
  fallbackKey: string;
  value: string;
  label: string;
  rotated?: boolean;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const s = meta[value] ?? meta[fallbackKey]!;

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open ]);

  return (
    <span ref={wrapRef} className="relative inline-block">
      <button
        type="button"
        className={`hq-inline inline-flex items-center gap-1 rounded border-2 px-1.5 py-0.5 font-display text-xs font-extrabold tracking-widest disabled:opacity-50 ${rotated ? "rotate-[-2deg]" : ""}`}
        style={{ color: s.text, borderColor: s.hex, backgroundColor: `${s.hex}1f` }}
        aria-label={`${label}: ${s.label}. Change ${label}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
      >
        {s.label.toUpperCase()}
        <ChevronDown size={12} aria-hidden="true" className="shrink-0" />
      </button>
      {open && (
        <span
          role="listbox"
          aria-label={label}
          className="absolute left-0 top-full z-30 mt-1.5 block min-w-full overflow-hidden rounded-md border border-[var(--border)] bg-[var(--surface)] py-1 shadow-lg"
        >
          {Object.entries(meta).map(([v, m]) => (
            <button
              key={v}
              type="button"
              role="option"
              aria-selected={v === value}
              className="hq-inline flex w-full items-center justify-between gap-4 px-3 py-1.5 text-left font-display text-xs font-extrabold tracking-widest hover:bg-[var(--surface-alt)]"
              style={{ color: m.text }}
              onClick={() => {
                setOpen(false);
                if (v !== value) onChange(v);
              }}
            >
              {m.label.toUpperCase()}
              {v === value && <Check size={12} aria-hidden="true" className="shrink-0" />}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}

export function StatusStamp({
  status,
  onChange,
  disabled,
}: {
  status: string;
  onChange?: (value: string) => void;
  disabled?: boolean;
}) {
  // The Development Stage stamp on the project page header, in the
  // stage's own colour - the same colour as the value on the project
  // cards, so the page header reads the same as the card that led to
  // it. Border and tint use the exact hex; the text shade is its
  // contrast-checked variant for the page background. With onChange
  // the stamp is a quick-change dropdown (see StampDropdown); without
  // it, it stays the plain read-only stamp.
  const s = DEV_STAGE_META[status] ?? DEV_STAGE_META.idea!;
  if (onChange) {
    return (
      <StampDropdown
        meta={DEV_STAGE_META}
        fallbackKey="idea"
        value={status}
        label="Development Stage"
        rotated
        disabled={disabled}
        onChange={onChange}
      />
    );
  }
  return (
    <span
      className="inline-block rotate-[-2deg] rounded border-2 px-1.5 py-0.5 font-display text-xs font-extrabold tracking-widest"
      style={{ color: s.text, borderColor: s.hex, backgroundColor: `${s.hex}1f` }}
    >
      {s.label.toUpperCase()}
    </span>
  );
}

export function OpStatusStamp({
  status,
  onChange,
  disabled,
}: {
  status: string;
  onChange?: (value: string) => void;
  disabled?: boolean;
}) {
  // The Operational Status stamp, sitting right next to the
  // Development Stage stamp in the project page header, in its own
  // colour and kept upright so the pair reads as two different values.
  // With onChange it is the same quick-change dropdown as the
  // Development Stage stamp.
  const s = OP_STATUS_META[status] ?? OP_STATUS_META.active!;
  if (onChange) {
    return (
      <StampDropdown
        meta={OP_STATUS_META}
        fallbackKey="active"
        value={status}
        label="Operational Status"
        disabled={disabled}
        onChange={onChange}
      />
    );
  }
  return (
    <span
      className="inline-block rounded border-2 px-1.5 py-0.5 font-display text-xs font-extrabold tracking-widest"
      style={{ color: s.text, borderColor: s.hex, backgroundColor: `${s.hex}1f` }}
    >
      {s.label.toUpperCase()}
    </span>
  );
}
