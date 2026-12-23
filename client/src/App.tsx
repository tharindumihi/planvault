import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Table } from "@heroui/react";
import { ArrowRight, BookOpen, ChevronDown, ChevronRight, ExternalLink, Flame, Import, LayoutGrid, ListChecks, Moon, Pause, Pin, Plus, Search, Settings, ShoppingCart, Sun, Table2, TriangleAlert, Users } from "lucide-react";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import { ImportView } from "./ImportView";
import { SettingsView } from "./SettingsView";
import { KbView } from "./KbView";
import { ManageView } from "./ManageView";
import { ProjectDetail } from "./ProjectDetail";
import { readRoute, writeRoute, type RouteState, type Section } from "./navigation";
import { ProjectForm } from "./forms";
import { APP_VERSION } from "./version";
import { DEV_STAGE_META, OP_STATUS_META, ProgressBar, SectionTitle, SortHeaderLabel, applySort, formatDateLabel, formatDateTimeLabel, ghostBtn, inputCls, isClosedProject, isOverdue, levelCardColor, money, opStatusLabel, primaryBtn, safeExternalUrl, setCurrencySymbol, smallGhostBtn, type TableSort } from "./ui";

const FIELDS = actionFields<typeof Actions>();

type Tab = Section;

// Sort tiebreak for the project list: furthest-developed first.
const STATUS_ORDER: Record<string, number> = {
  operational: 0,
  expansion: 1,
  prototype: 2,
  building: 3,
  planning: 4,
  research: 5,
  idea: 6,
};

export function App() {
  const queryClient = useQueryClient();
  const [route, setRoute] = useState<RouteState>(() => readRoute());
  const { section: tab, projectId, detailTab } = route;
  const navigate = (next: RouteState, mode: "push" | "replace" = "push") => {
    writeRoute(next, mode);
    setRoute(next);
  };
  useEffect(() => {
    const onPopState = () => setRoute(readRoute());
    window.addEventListener("popstate", onPopState);
    const current = readRoute();
    writeRoute(current, "replace");
    return () => window.removeEventListener("popstate", onPopState);
  }, []);
  const [kbFocus, setKbFocus] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  // Pinned projects: a favourites shelf kept on this device (no server
  // state in Phase 1 of the redesign). Ids only; names and colours
  // resolve from the overview data.
  const [pinnedIds, setPinnedIds] = useState<number[]>(() => {
    try {
      const raw = window.localStorage.getItem("planvault-pinned");
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(parsed) ? parsed.filter((v): v is number => typeof v === "number") : [];
    } catch {
      return [];
    }
  });
  const togglePin = (id: number) => {
    setPinnedIds((prev) => {
      const next = prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id];
      try {
        window.localStorage.setItem("planvault-pinned", JSON.stringify(next));
      } catch {
        // The in-memory shelf still applies when storage is unavailable.
      }
      return next;
    });
  };
  // Ctrl+K / Cmd+K focuses the global search from anywhere.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
  const [categoryFilter, setCategoryFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [opStatusFilter, setOpStatusFilter] = useState("");
  const [sortBy, setSortBy] = useState<"priority" | "progress" | "deadline" | "name" | "updated" | "extracted">("priority");
  const [viewMode, setViewMode] = useState<"compact" | "list" | "board">("compact");
  const [projectForm, setProjectForm] = useState(false);
  const [buySort, setBuySort] = useState<TableSort | null>(null);
  // Buy list view state: a project dropdown filter ("" = all projects),
  // a free-text search over the items, and per-project expand/collapse
  // overrides (no entry = expanded, so the list opens fully grouped).
  const [buyProjectFilter, setBuyProjectFilter] = useState("");
  const [buyQuery, setBuyQuery] = useState("");
  const [buyOpen, setBuyOpen] = useState<Record<number, boolean>>({});
  // Colour scheme: an explicit choice by the user (the header switch,
  // persisted on this device) wins; until they make one, the OS
  // prefers-color-scheme decides. The pre-paint script in index.html
  // has already applied any stored choice to <html data-theme>, so
  // the first paint is in the right scheme; this state mirrors it.
  const [themeChoice, setThemeChoice] = useState<"light" | "dark" | null>(() => {
    try {
      const v = window.localStorage.getItem("planvault-theme");
      return v === "light" || v === "dark" ? v : null;
    } catch {
      return null;
    }
  });
  const [osDark, setOsDark] = useState<boolean>(
    () => window.matchMedia("(prefers-color-scheme: dark)").matches,
  );
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (e: MediaQueryListEvent) => setOsDark(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  const dark = themeChoice ? themeChoice === "dark" : osDark;
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    const colorScheme = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
    if (colorScheme) colorScheme.content = themeChoice ?? "light dark";
  }, [dark, themeChoice]);
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== "planvault-theme") return;
      setThemeChoice(event.newValue === "light" || event.newValue === "dark" ? event.newValue : null);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
  const toggleTheme = () => {
    const next = dark ? "light" : "dark";
    const followsSystem = (next === "dark") === osDark;
    setThemeChoice(followsSystem ? null : next);
    try {
      if (followsSystem) window.localStorage.removeItem("planvault-theme");
      else window.localStorage.setItem("planvault-theme", next);
    } catch {
      // The in-memory choice still applies when storage is unavailable.
    }
  };

  const overview = useQuery({
    queryKey: ["overview"],
    queryFn: () => api.getOverview({}),
  });

  // Global settings: the display currency drives the shared money()
  // formatter on every screen. The tick re-renders the tree when the
  // setting lands, and again when it changes on the Settings page.
  const settings = useQuery({
    queryKey: ["settings"],
    queryFn: () => api.getSettings({}),
  });
  const [, setSettingsTick] = useState(0);
  // The stored default view is applied once per distinct value: the
  // home toggle stays a session switch, so a settings refetch with the
  // same default never overrides a view the user picked by hand.
  const appliedDefaultView = useRef<string | null>(null);
  useEffect(() => {
    const match = settings.data?.currencies.find(
      (c) => c.code === settings.data?.currency,
    );
    if (match) {
      setCurrencySymbol(match.symbol);
      setSettingsTick((t) => t + 1);
    }
    const dv = settings.data?.defaultView;
    if (
      dv &&
      dv !== appliedDefaultView.current &&
      (dv === "compact" || dv === "list" || dv === "board")
    ) {
      appliedDefaultView.current = dv;
      setViewMode(dv);
    }
  }, [settings.data]);

  const searching = query.trim().length >= 2;
  const search = useQuery({
    queryKey: ["search", query.trim()],
    queryFn: () => api.search({ query: query.trim() }),
    enabled: searching,
  });

  const markBought = useMutation({
    mutationFn: (equipmentId: number) =>
      api.updateEquipment({ id: equipmentId, bought: true }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["overview"] });
      void queryClient.invalidateQueries({ queryKey: ["project"] });
    },
  });

  const openProject = (id: number) => {
    setQuery("");
    navigate({ section: "projects", projectId: id, detailTab: "overview" });
  };
  const openKb = (id: number) => {
    setQuery("");
    setKbFocus(id);
    navigate({ section: "kb", projectId: null, detailTab: "overview" });
  };

  const PRIORITY_ORDER: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };
  const projects = (overview.data?.projects ?? []).toSorted((a, b) => {
    if (sortBy === "priority") return (PRIORITY_ORDER[a.priority] ?? 2) - (PRIORITY_ORDER[b.priority] ?? 2) || (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9);
    if (sortBy === "progress") return b.progressPercent - a.progressPercent;
    if (sortBy === "updated") return b.updatedAt.localeCompare(a.updatedAt);
    if (sortBy === "extracted") return (b.lastExtractedAt ?? "").localeCompare(a.lastExtractedAt ?? "");
    if (sortBy === "name") return a.name.localeCompare(b.name);
    if (sortBy === "deadline") return (a.targetDate || "9999") .localeCompare(b.targetDate || "9999");
    return a.id - b.id;
  });
  const categories = overview.data?.categories ?? [];
  const displayedProjects = projects.filter((p) => {
    if (categoryFilter && p.category !== categoryFilter) return false;
    if (statusFilter && p.status !== statusFilter) return false;
    if (opStatusFilter && p.operationalStatus !== opStatusFilter) return false;
    return true;
  });
  const projectOptions = (overview.data?.projects ?? []).map((p) => ({
    id: p.id,
    name: p.name,
  }));
  const blockedCount = projects.filter(
    (p) => p.blockedBy && !isClosedProject(p),
  ).length;
  const overdueCount = projects.filter(
    (p) => p.targetDate && isOverdue(p.targetDate) && !isClosedProject(p),
  ).length;
  const dueSoonCount = projects.filter((p) => {
    if (!p.targetDate || isClosedProject(p)) return false;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const due = new Date(`${p.targetDate}T00:00:00`);
    if (Number.isNaN(due.getTime())) return false;
    const days = Math.round((due.getTime() - today.getTime()) / 86400000);
    return days >= 0 && days <= 30;
  }).length;
  const stagesDoneTotal = projects.reduce((sum, p) => sum + p.stagesDone, 0);
  const stageTotal = projects.reduce((sum, p) => sum + p.stageCount, 0);

  const sectionLabel: Record<Tab, string> = {
    projects: "Projects",
    actions: "Actions",
    buy: "Buy list",
    kb: "Knowledge",
    manage: "Manage",
    import: "Import",
    settings: "Settings",
  };
  const buyItemCount = projects.reduce((sum, p) => sum + p.buyNowCount, 0);
  const pinnedProjects = pinnedIds
    .map((id) => projects.find((p) => p.id === id))
    .filter((p): p is ProjectSummary => p != null);
  const goSection = (t: Tab) => {
    setQuery("");
    navigate({ section: t, projectId: null, detailTab: "overview" });
  };
  const navItems: { tab: Tab; label: string; icon: typeof LayoutGrid; count?: number }[] = [
    { tab: "projects", label: "Projects", icon: LayoutGrid, count: projects.length },
    { tab: "actions", label: "Actions", icon: ListChecks, count: blockedCount + overdueCount },
    { tab: "buy", label: "Buy list", icon: ShoppingCart, count: buyItemCount },
    { tab: "kb", label: "Knowledge", icon: BookOpen, count: overview.data?.kbCount },
    { tab: "manage", label: "Manage", icon: Table2 },
    { tab: "import", label: "Import", icon: Import },
    { tab: "settings", label: "Settings", icon: Settings },
  ];
  const openProjectName =
    projectId !== null ? projectOptions.find((p) => p.id === projectId)?.name : undefined;

  // Mobile section pills (the sidebar carries navigation on desktop).
  const tabBtn = (t: Tab, label: string) => (
    <button
      key={t}
      type="button"
      aria-pressed={tab === t && projectId === null}
      className={`hq-compact basis-[calc(25%-0.25rem)] grow rounded-full px-2 py-1 font-display text-[13px] font-bold tracking-tight sm:basis-auto sm:px-3 ${
        tab === t && projectId === null
          ? "bg-[var(--text)] text-[var(--bg)]"
          : "text-[var(--dim)]"
      }`}
      onClick={() => goSection(t)}
    >
      {label}
    </button>
  );

  return (
    <div className="min-h-screen bg-[var(--bg)] lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <a
        href="#main-content"
        className="sr-only fixed left-3 top-3 z-50 rounded-md bg-[var(--surface)] px-3 py-2 font-semibold text-[var(--text)] shadow focus:not-sr-only"
      >
        Skip to content
      </a>

      {/* Sidebar (desktop): identity, sections with counts, pinned
          projects, and the footer facts. On narrow screens the pill
          bar under the top bar carries navigation instead. */}
      <aside className="sticky top-0 hidden h-screen flex-col overflow-y-auto border-r border-[var(--border)] bg-[var(--sidebar-bg)] px-4 pb-5 pt-[max(1.25rem,env(safe-area-inset-top))] lg:flex">
        <button
          type="button"
          className="flex items-center gap-2.5 px-1 text-left"
          onClick={() => goSection("projects")}
          aria-label="PlanVault home"
        >
          <img src="/favicon.svg" alt="" width={30} height={30} className="h-[30px] w-[30px] shrink-0 rounded-lg" />
          <span className="font-display text-lg font-extrabold tracking-tight text-[var(--text)]">
            PlanVault
          </span>
          <span className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[11px] font-semibold text-[var(--dim)]">
            v{APP_VERSION}
          </span>
        </button>

        <p className="mb-1.5 mt-7 px-2 text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--dim)]">
          Workspace
        </p>
        <nav aria-label="Sections" className="space-y-0.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.tab;
            return (
              <button
                key={item.tab}
                type="button"
                aria-current={active ? "page" : undefined}
                className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm transition-colors ${
                  active
                    ? "bg-[var(--buy-bg)] font-bold text-[var(--buy)]"
                    : "font-medium text-[var(--dim)] hover:bg-[var(--surface-alt)] hover:text-[var(--text)]"
                }`}
                onClick={() => goSection(item.tab)}
              >
                <Icon size={17} aria-hidden="true" className="shrink-0" />
                <span className="min-w-0 flex-1 truncate text-left">{item.label}</span>
                {item.count != null && item.count > 0 && (
                  <span className={`tnum shrink-0 text-xs ${active ? "text-[var(--buy)]" : "text-[var(--dim)]"}`}>
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <p className="mb-1.5 mt-7 px-2 text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--dim)]">
          Pinned
        </p>
        {pinnedProjects.length === 0 ? (
          <p className="px-2 text-xs leading-relaxed text-[var(--dim)]">
            Pin a project from its card and it stays here, one click away.
          </p>
        ) : (
          <div className="space-y-0.5">
            {pinnedProjects.map((p) => (
              <button
                key={p.id}
                type="button"
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-sm font-medium text-[var(--dim)] transition-colors hover:bg-[var(--surface-alt)] hover:text-[var(--text)]"
                onClick={() => openProject(p.id)}
              >
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: (DEV_STAGE_META[p.status] ?? DEV_STAGE_META.idea!).hex }}
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1 truncate text-left">{p.name}</span>
                <span className="tnum shrink-0 text-xs">{p.progressPercent}%</span>
              </button>
            ))}
          </div>
        )}

        <div className="mt-auto pt-8">
          <button
            type="button"
            aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
            className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm font-medium text-[var(--dim)] transition-colors hover:bg-[var(--surface-alt)] hover:text-[var(--text)]"
            onClick={toggleTheme}
          >
            {dark ? <Sun size={17} aria-hidden="true" /> : <Moon size={17} aria-hidden="true" />}
            {dark ? "Light mode" : "Dark mode"}
          </button>
          <nav aria-label="Project links" className="mt-3 flex flex-wrap gap-x-3 gap-y-1 px-2.5 text-xs text-[var(--dim)]">
            <a className="underline-offset-2 hover:text-[var(--text)] hover:underline" href="https://github.com/tharindumihi/planvault" target="_blank" rel="noreferrer">
              GitHub
            </a>
            <a className="underline-offset-2 hover:text-[var(--text)] hover:underline" href="https://github.com/tharindumihi/planvault/blob/main/docs/IMPORT.md" target="_blank" rel="noreferrer">
              Import guide
            </a>
            <a className="underline-offset-2 hover:text-[var(--text)] hover:underline" href="https://github.com/tharindumihi/planvault/blob/main/docs/MCP.md" target="_blank" rel="noreferrer">
              MCP guide
            </a>
          </nav>
          <p className="mt-2 px-2.5 text-xs text-[var(--dim)]">Data stays on this device</p>
        </div>
      </aside>

      <div className="min-w-0">
        {/* Top bar: breadcrumb, global search, Add project. Sticky, so
            search and the primary action stay reachable while scrolling. */}
        <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-[color-mix(in_srgb,var(--bg)_88%,transparent)] backdrop-blur">
          <div className="mx-auto flex w-full max-w-[1440px] items-center gap-3 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-6 lg:px-10">
            <span className="flex shrink-0 items-center gap-2 lg:hidden">
              <img src="/favicon.svg" alt="" width={26} height={26} className="h-[26px] w-[26px] rounded-md" />
              <span className="hidden font-display text-base font-extrabold tracking-tight text-[var(--text)] sm:inline">
                PlanVault
              </span>
            </span>
            <nav aria-label="Breadcrumb" className="hidden min-w-0 shrink items-center gap-1.5 text-sm lg:flex">
              <span className="font-medium text-[var(--dim)]">PlanVault</span>
              <ChevronRight size={14} aria-hidden="true" className="shrink-0 text-[var(--dim)]" />
              <button
                type="button"
                className="shrink-0 font-semibold text-[var(--text)] hover:underline"
                onClick={() => goSection(tab)}
              >
                {sectionLabel[tab]}
              </button>
              {openProjectName && (
                <>
                  <ChevronRight size={14} aria-hidden="true" className="shrink-0 text-[var(--dim)]" />
                  <span className="min-w-0 truncate font-semibold text-[var(--text)]">{openProjectName}</span>
                </>
              )}
            </nav>
            <search aria-label="Search projects" className="relative mx-auto w-full min-w-0 max-w-xl flex-1">
              <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--dim)]" />
              <input
                ref={searchInputRef}
                className="w-full rounded-full border border-[var(--border)] bg-[var(--surface)] py-2 pl-10 pr-14 text-sm text-[var(--text)] shadow-sm outline-none transition placeholder:text-[var(--dim)] focus:border-[var(--buy-solid)] focus:ring-2 focus:ring-[var(--buy-bg)]"
                type="search"
                {...FIELDS.search.query}
                aria-label="Search projects, stages, equipment and knowledge"
                placeholder="Search everything - a project, a stage, a piece of gear…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded-md border border-[var(--border)] bg-[var(--surface-alt)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--dim)] sm:block">
                Ctrl K
              </kbd>
            </search>
            <button
              type="button"
              aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
              title={dark ? "Switch to light mode" : "Switch to dark mode"}
              className="flex shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] p-2 text-[var(--dim)] lg:hidden"
              onClick={toggleTheme}
            >
              {dark ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
            </button>
            <button
              type="button"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--buy-solid)] px-3.5 py-2 text-sm font-bold text-white shadow-sm transition hover:brightness-110 sm:px-4"
              onClick={() => setProjectForm(true)}
            >
              <Plus size={16} strokeWidth={2.5} aria-hidden="true" />
              <span className="hidden sm:inline">Add project</span>
            </button>
          </div>
          {/* Mobile section pills */}
          <nav aria-label="Sections" className="px-4 pb-2.5 sm:px-6 lg:hidden">
            <div className="flex flex-wrap gap-1 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-0.5 sm:flex-nowrap sm:rounded-full">
              {tabBtn("projects", "Projects")}
              {tabBtn("actions", "Actions")}
              {tabBtn("buy", "Buy list")}
              {tabBtn("kb", "Knowledge")}
              {tabBtn("manage", "Manage")}
              {tabBtn("import", "Import")}
              {tabBtn("settings", "Settings")}
            </div>
          </nav>
        </header>

        <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-[1440px] overflow-x-clip px-4 pb-12 pt-4 sm:px-6 lg:px-10 lg:pt-6">
        {projectId !== null ? (
          <ProjectDetail
            projectId={projectId}
            detailTab={detailTab}
            onDetailTabChange={(next) => navigate({ ...route, detailTab: next })}
            onBack={() => navigate({ section: "projects", projectId: null, detailTab: "overview" })}
            onOpenKb={openKb}
            projects={projectOptions}
          />
        ) : searching ? (
          <SearchResults
            query={query.trim()}
            loading={search.isPending}
            data={search.data}
            onOpenProject={openProject}
            onOpenKb={openKb}
          />
        ) : tab === "kb" ? (
          <KbView projects={projectOptions} focusId={kbFocus} onOpenProject={openProject} />
        ) : tab === "actions" ? (
          <section>
            <SectionTitle level={1}>Next actions - all projects</SectionTitle>
            {overview.isPending && <p className="text-sm text-[var(--dim)]">Loading…</p>}
            {overview.data && (() => {
              const actionable = projects.filter((p) => !isClosedProject(p));
              const blocked = actionable.filter((p) => p.blockedBy);
              const overdue = actionable.filter((p) => p.targetDate && isOverdue(p.targetDate));
              const withNext = actionable.filter((p) => p.nextAction);
              const withoutNext = actionable.filter((p) => !p.nextAction);
              const row = "block w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-left";
              return (
                <div className="space-y-5">
                  <p className="max-w-[75ch] text-sm text-[var(--dim)]">
                    One list to follow along: what each project needs next, what&apos;s blocked,
                    and what&apos;s past its target date. Tap a row to open the project.
                  </p>
                  <div
                    role="group"
                    aria-label="Priority color guide"
                    className="flex flex-wrap items-center gap-2"
                  >
                    <span className="mr-1 text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">
                      Priority colors
                    </span>
                    <ActionPriorityBadge priority="high" />
                    <ActionPriorityBadge priority="medium" />
                    <ActionPriorityBadge priority="low" />
                  </div>
                  {blocked.length > 0 && (
                    <div>
                      <h2 className="mb-2 flex items-center gap-1.5 font-display text-sm font-bold uppercase tracking-wide text-[var(--text)]">
                        <Pause size={14} strokeWidth={2.5} aria-hidden="true" /> Blocked / waiting on · {blocked.length}
                      </h2>
                      <div className="space-y-2">
                        {blocked.map((p) => (
                          <button key={p.id} type="button" className={row} onClick={() => openProject(p.id)}>
                            <span className="font-semibold text-[var(--text)]">{p.name}</span>
                            <span className="block text-sm text-[var(--text)]">Waiting on: {p.blockedBy}</span>
                            {p.nextAction && <span className="block text-xs text-[var(--dim)]">Next: {p.nextAction}</span>}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {overdue.length > 0 && (
                    <div>
                      <h2 className="mb-2 flex items-center gap-1.5 font-display text-sm font-bold uppercase tracking-wide text-[var(--text)]">
                        <TriangleAlert size={14} strokeWidth={2.5} aria-hidden="true" /> Past target date · {overdue.length}
                      </h2>
                      <div className="space-y-2">
                        {overdue.map((p) => (
                          <button key={p.id} type="button" className={row} onClick={() => openProject(p.id)}>
                            <span className="font-semibold text-[var(--text)]">{p.name}</span>
                            <span className="block text-sm font-semibold text-[var(--text)]">Target was {formatDateLabel(p.targetDate)}</span>
                            {p.nextAction && <span className="block text-xs text-[var(--dim)]">Next: {p.nextAction}</span>}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  <div>
                    <h2 className="mb-2 font-display text-sm font-bold uppercase tracking-wide text-[var(--dim)]">
                      Next actions · {withNext.length}
                    </h2>
                    {withNext.length === 0 ? (
                      <p className="rounded-[var(--radius)] border border-dashed border-[var(--border)] p-4 text-sm text-[var(--dim)]">
                        No next actions set yet. Open a project and set its one next step - it
                        will show up here.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {withNext.map((p) => (
                          <button key={p.id} type="button" className={row} onClick={() => openProject(p.id)}>
                            <span className="flex items-start justify-between gap-2">
                              <span className="font-semibold text-[var(--text)]">{p.name}</span>
                              <ActionPriorityBadge priority={p.priority} />
                            </span>
                            <span className="mt-0.5 block text-sm font-medium text-[var(--text)]">{p.nextAction}</span>
                            <span className="mt-0.5 block text-xs text-[var(--dim)]">
                              {p.currentStageTitle ? `Stage ${p.currentStageNumber} · ${p.currentStageTitle} · ` : ""}{p.progressPercent}% done
                              {p.blockedBy ? " · blocked" : ""}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  {withoutNext.length > 0 && (
                    <div>
                      <h2 className="mb-2 font-display text-sm font-bold uppercase tracking-wide text-[var(--dim)]">
                        No next action set · {withoutNext.length}
                      </h2>
                      <div className="space-y-2">
                        {withoutNext.map((p) => (
                          <button key={p.id} type="button" className={row} onClick={() => openProject(p.id)}>
                            <span className="font-semibold text-[var(--text)]">{p.name}</span>
                            <span className="block text-xs text-[var(--dim)]">Open it and set the one next step.</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}
          </section>
        ) : tab === "buy" ? (
          <section>
            <SectionTitle level={1}>Buy now - by project</SectionTitle>
            {overview.isPending && <p className="text-sm text-[var(--dim)]">Loading…</p>}
            {overview.data && (overview.data.totalBuyNowSpent > 0 || overview.data.totalBuyNowRemaining > 0) && (
              <div className="mb-4">
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3">
                    <p className="tnum font-display text-lg font-extrabold text-[var(--text)]">{money(overview.data.totalBuyNowSpent)}</p>
                    <p className="text-xs font-medium text-[var(--dim)]">Already spent on Buy Now gear</p>
                  </div>
                  <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3">
                    <p className="tnum font-display text-lg font-extrabold text-[var(--text)]">{money(overview.data.totalBuyNowRemaining)}</p>
                    <p className="text-xs font-medium text-[var(--dim)]">Still to spend</p>
                  </div>
                  <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3">
                    <p className="tnum font-display text-lg font-extrabold text-[var(--text)]">{money(overview.data.totalBudget)}</p>
                    <p className="text-xs font-medium text-[var(--dim)]">Total budget, all projects</p>
                  </div>
                  <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3">
                    <p className="tnum font-display text-lg font-extrabold text-[var(--success)]">{money(overview.data.totalSpent)}</p>
                    <p className="text-xs font-medium text-[var(--dim)]">Total spent so far, all buckets</p>
                  </div>
                </div>
                <div className="mt-2">
                  <ProgressBar
                    percent={Math.round((overview.data.totalBuyNowSpent / Math.max(1, overview.data.totalBuyNowSpent + overview.data.totalBuyNowRemaining)) * 100)}
                    label="Buy Now list bought"
                  />
                </div>
              </div>
            )}
            {overview.data && overview.data.combinedBuyNow.length === 0 && (
              <p className="rounded-[var(--radius)] border border-dashed border-[var(--border)] p-4 text-sm text-[var(--dim)]">
                Nothing waiting to be bought. When a project stage has gear in its
                &ldquo;Buy now&rdquo; bucket, it lands here - one shopping list for
                everything.
              </p>
            )}
            {overview.data && overview.data.combinedBuyNow.length > 0 && (() => {
              const data = overview.data;
              if (!data) return null;
              const allItems = data.combinedBuyNow;
              const q = buyQuery.trim().toLowerCase();
              const itemMatches = (item: (typeof allItems)[number]) =>
                q.length === 0 ||
                [item.name, item.note, item.supplier, item.stageTitle, item.projectName]
                  .join(" ")
                  .toLowerCase()
                  .includes(q);
              // One expandable group per project, in the projects' own
              // order, each carrying its own items and subtotal.
              const groups = data.projects
                .map((p) => ({
                  project: p,
                  items: allItems.filter((i) => i.projectId === p.id),
                }))
                .filter((g) => g.items.length > 0);
              const visibleGroups = groups
                .filter(
                  (g) => buyProjectFilter === "" || g.project.id === Number(buyProjectFilter),
                )
                .map((g) => ({ ...g, items: g.items.filter(itemMatches) }))
                .filter((g) => g.items.length > 0);
              const visibleCount = visibleGroups.reduce((a, g) => a + g.items.length, 0);
              const visibleTotal = visibleGroups.reduce(
                (a, g) => a + g.items.reduce((x, i) => x + (i.cost ?? 0) * i.quantity, 0),
                0,
              );
              const filtering = q.length > 0 || buyProjectFilter !== "";
              return (
                <>
                  <div className="mb-3 grid gap-2 sm:grid-cols-[1fr_240px]">
                    <search aria-label="Search the buy list" className="min-w-0">
                      <input
                        className={inputCls}
                        type="search"
                        aria-label="Search the buy list"
                        placeholder="Search items - a name, supplier or stage…"
                        value={buyQuery}
                        onChange={(e) => setBuyQuery(e.target.value)}
                      />
                    </search>
                    <span>
                      <label className="sr-only" htmlFor="buy-project-filter">
                        Show the buy list for one project
                      </label>
                      <select
                        id="buy-project-filter"
                        className={inputCls}
                        value={buyProjectFilter}
                        onChange={(e) => setBuyProjectFilter(e.target.value)}
                      >
                        <option value="">All projects</option>
                        {groups.map((g) => (
                          <option key={g.project.id} value={g.project.id}>
                            {g.project.name} ({g.items.length} item{g.items.length === 1 ? "" : "s"})
                          </option>
                        ))}
                      </select>
                    </span>
                  </div>
                  <div className="mb-3 flex flex-wrap items-center gap-2">
                    <p className="min-w-0 flex-1 text-sm text-[var(--dim)]">
                      {filtering ? (
                        <>
                          Showing{" "}
                          <span className="tnum font-bold text-[var(--text)]">{visibleCount}</span>{" "}
                          of {allItems.length} items ·{" "}
                          <span className="tnum font-bold text-[var(--text)]">{money(visibleTotal)}</span>{" "}
                          still to spend
                        </>
                      ) : (
                        <>
                          Total still to spend:{" "}
                          <span className="tnum font-bold text-[var(--text)]">
                            {money(data.totalBuyNowRemaining)}
                          </span>{" "}
                          across {allItems.length} item{allItems.length === 1 ? "" : "s"},
                          grouped by project. Tap a project to collapse or expand its list.
                        </>
                      )}
                    </p>
                    {groups.length > 1 && buyProjectFilter === "" && q.length === 0 && (
                      <>
                        <button
                          type="button"
                          className={smallGhostBtn}
                          onClick={() => setBuyOpen({})}
                        >
                          Expand all
                        </button>
                        <button
                          type="button"
                          className={smallGhostBtn}
                          onClick={() =>
                            setBuyOpen(Object.fromEntries(groups.map((g) => [g.project.id, false])))
                          }
                        >
                          Collapse all
                        </button>
                      </>
                    )}
                  </div>
                  {visibleGroups.length === 0 ? (
                    <p className="rounded-[var(--radius)] border border-dashed border-[var(--border)] p-4 text-sm text-[var(--dim)]">
                      No items match. Clear the search or choose &ldquo;All projects&rdquo; to
                      see the whole list.
                    </p>
                  ) : (
                    <div className="space-y-4">
                      {visibleGroups.map((g) => {
                        // While searching, matching groups stay open so
                        // the hits are visible; otherwise the saved
                        // expand/collapse choice (default: open) rules.
                        const open = q.length > 0 ? true : (buyOpen[g.project.id] ?? true);
                        const groupTotal = g.items.reduce(
                          (a, i) => a + (i.cost ?? 0) * i.quantity,
                          0,
                        );
                        return (
                          <div
                            key={g.project.id}
                            className="overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]"
                          >
                            <div className="flex items-center gap-1 bg-[var(--surface-alt)] pr-2">
                              <button
                                type="button"
                                aria-expanded={open}
                                aria-label={`${open ? "Collapse" : "Expand"} the buy list for ${g.project.name}`}
                                className="flex min-w-0 flex-1 items-center gap-2 px-3 py-2.5 text-left"
                                onClick={() => {
                                  if (q.length === 0) {
                                    setBuyOpen((prev) => ({ ...prev, [g.project.id]: !open }));
                                  }
                                }}
                              >
                                {open ? (
                                  <ChevronDown size={18} aria-hidden="true" className="shrink-0 text-[var(--dim)]" />
                                ) : (
                                  <ChevronRight size={18} aria-hidden="true" className="shrink-0 text-[var(--dim)]" />
                                )}
                                <span className="min-w-0">
                                  <span className="block truncate font-display text-base font-bold tracking-tight text-[var(--text)]">
                                    {g.project.name}
                                  </span>
                                  <span className="tnum block text-xs text-[var(--dim)]">
                                    {g.items.length} item{g.items.length === 1 ? "" : "s"} ·{" "}
                                    {money(groupTotal)} still to spend
                                  </span>
                                </span>
                              </button>
                              <button
                                type="button"
                                className={smallGhostBtn}
                                onClick={() => openProject(g.project.id)}
                              >
                                Open project
                              </button>
                            </div>
                            {open && (
                              <Table className="hq-table">
                                <Table.ScrollContainer>
                                  <Table.Content
                                    aria-label={`Buy now items for ${g.project.name}`}
                                    sortDescriptor={buySort ?? undefined}
                                    onSortChange={(d) =>
                                      setBuySort({ column: String(d.column), direction: d.direction })
                                    }
                                  >
                                    <Table.Header>
                                      <Table.Column id="bought" className="w-12">
                                        <span className="sr-only">Bought</span>
                                      </Table.Column>
                                      <Table.Column id="item" isRowHeader allowsSorting>
                                        {({ sortDirection }) => (
                                          <SortHeaderLabel sortDirection={sortDirection}>Item</SortHeaderLabel>
                                        )}
                                      </Table.Column>
                                      <Table.Column id="price" allowsSorting className="w-24 text-right">
                                        {({ sortDirection }) => (
                                          <SortHeaderLabel sortDirection={sortDirection} align="right">
                                            Price
                                          </SortHeaderLabel>
                                        )}
                                      </Table.Column>
                                    </Table.Header>
                                    <Table.Body>
                                      {applySort(g.items, buySort, (item, column) =>
                                        column === "price"
                                          ? item.cost != null
                                            ? item.cost * item.quantity
                                            : null
                                          : item.name.toLowerCase(),
                                      ).map((item) => (
                                        <Table.Row key={item.equipmentId} id={item.equipmentId}>
                                          <Table.Cell>
                                            <label className="flex min-h-11 min-w-11 cursor-pointer items-center">
                                              <input
                                                type="checkbox"
                                                aria-label={`Mark ${item.name} as bought`}
                                                className="h-6 w-6 accent-[var(--buy-solid)]"
                                                checked={false}
                                                onChange={() => markBought.mutate(item.equipmentId)}
                                              />
                                            </label>
                                          </Table.Cell>
                                          <Table.Cell>
                                            <span className="font-medium break-words text-[var(--text)]">
                                              {item.name}{item.quantity > 1 ? ` × ${item.quantity}` : ""}
                                            </span>
                                            {item.note && (
                                              <span className="block text-xs break-words text-[var(--dim)]">{item.note}</span>
                                            )}
                                            {(item.supplier || item.link) && (() => {
                                              const safeUrl = safeExternalUrl(item.link);
                                              return (
                                                <span className="flex flex-wrap items-center gap-x-2 text-xs text-[var(--dim)]">
                                                  {item.supplier && <span>{item.supplier}</span>}
                                                  {safeUrl && (
                                                    <a href={safeUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold whitespace-nowrap text-[var(--text)] underline underline-offset-2">
                                                      View product <ExternalLink size={12} aria-hidden="true" />
                                                    </a>
                                                  )}
                                                </span>
                                              );
                                            })()}
                                            <button
                                              type="button"
                                              className="mt-0.5 block text-xs font-semibold text-[var(--text)] underline underline-offset-2"
                                              onClick={() => openProject(item.projectId)}
                                            >
                                              Stage: {item.stageTitle}
                                            </button>
                                          </Table.Cell>
                                          <Table.Cell className="text-right">
                                            <span className="tnum font-medium whitespace-nowrap text-[var(--text)]">
                                              {money(item.cost != null ? item.cost * item.quantity : null)}
                                            </span>
                                          </Table.Cell>
                                        </Table.Row>
                                      ))}
                                    </Table.Body>
                                  </Table.Content>
                                </Table.ScrollContainer>
                                <Table.Footer>
                                  <span className="text-xs">
                                    Tick an item once you&apos;ve bought it - it leaves this list and shows
                                    as bought on its project. Tap Item or Price to sort.
                                  </span>
                                </Table.Footer>
                              </Table>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              );
            })()}
            {overview.data && (overview.data.combinedBuyLater.length > 0 || overview.data.combinedDontBuyYet.length > 0) && (
              <div className="mt-8 space-y-6">
                {(
                  [
                    { key: "later", title: "Buy later", items: overview.data.combinedBuyLater, total: overview.data.totalBuyLaterRemaining, hint: "Wanted, but not yet - it waits for its stage or a better moment." },
                    { key: "dont", title: "Don't buy yet", items: overview.data.combinedDontBuyYet, total: overview.data.totalDontBuyYetRemaining, hint: "Parked on purpose - buying it now would be a mistake." },
                  ] as const
                ).map((bucket) =>
                  bucket.items.length === 0 ? null : (
                    <div key={bucket.key}>
                      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                        <h2 className="font-display text-base font-bold tracking-tight text-[var(--text)]">
                          {bucket.title} · <span className="tnum">{money(bucket.total)}</span>
                        </h2>
                        <p className="text-xs text-[var(--dim)]">{bucket.hint}</p>
                      </div>
                      <div className="divide-y divide-[var(--border)] overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]">
                        {bucket.items.map((item) => (
                          <div key={item.equipmentId} className="flex items-baseline gap-3 px-3 py-2.5">
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-medium break-words text-[var(--text)]">
                                {item.name}{item.quantity > 1 ? ` × ${item.quantity}` : ""}
                              </p>
                              <button
                                type="button"
                                className="text-xs font-semibold text-[var(--dim)] underline underline-offset-2"
                                onClick={() => openProject(item.projectId)}
                              >
                                {item.projectName} - {item.stageTitle}
                              </button>
                              {item.note && <p className="text-xs break-words text-[var(--dim)]">{item.note}</p>}
                            </div>
                            <span className="tnum text-sm font-medium whitespace-nowrap text-[var(--text)]">
                              {money(item.cost != null ? item.cost * item.quantity : null)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ),
                )}
              </div>
            )}
          </section>
        ) : tab === "manage" ? (
          <ManageView
            projects={overview.data?.projects ?? []}
            loading={overview.isPending}
            onOpenProject={openProject}
          />
        ) : tab === "import" ? (
          <ImportView onOpenProject={openProject} />
        ) : tab === "settings" ? (
          <SettingsView />
        ) : (
          <section>
            {/* Hero panel: title, view toggle, and the filter row -
                the reference dashboard's header, in PlanVault terms. */}
            <div className="relative overflow-hidden rounded-[24px] border border-[var(--hero-border)] bg-[var(--hero-bg)] px-5 py-5 sm:px-7 sm:py-6">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  backgroundImage:
                    "radial-gradient(color-mix(in srgb, var(--buy-solid) 13%, transparent) 1px, transparent 1.4px)",
                  backgroundSize: "18px 18px",
                }}
              />
              <div className="relative">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h1 className="flex flex-wrap items-center gap-2.5 font-display text-[28px] font-extrabold leading-tight tracking-tight text-[var(--text)]">
                      Your projects
                      {overview.data && (
                        <span className="rounded-full border border-[var(--buy-border)] bg-[var(--surface)] px-2.5 py-0.5 text-xs font-bold text-[var(--buy)]">
                          {overview.data.activeCount} active
                        </span>
                      )}
                    </h1>
                    <p className="mt-1 text-sm text-[var(--dim)]">
                      Stages, gear, decisions and knowledge - every project in one place.
                    </p>
                  </div>
                  <span className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 py-1.5 text-[13px] font-semibold text-[var(--text)] transition hover:bg-[var(--surface-alt)]"
                      onClick={() => goSection("import")}
                    >
                      <Import size={14} aria-hidden="true" /> Import
                    </button>
                    <span
                      className="flex gap-0.5 rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5"
                      role="group"
                      aria-label="Project view"
                    >
                      {(["compact", "list", "board"] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          aria-pressed={viewMode === m}
                          className={`hq-compact rounded-full px-3 py-1 text-[13px] font-semibold whitespace-nowrap ${viewMode === m ? "bg-[var(--buy-bg)] text-[var(--buy)]" : "text-[var(--dim)] hover:text-[var(--text)]"}`}
                          onClick={() => setViewMode(m)}
                        >
                          {m === "compact" ? "Compact" : m === "list" ? "List" : "Board"}
                        </button>
                      ))}
                    </span>
                  </span>
                </div>
                {overview.data && projects.length > 0 && (
                  <div className="mt-5 flex flex-wrap items-center gap-2">
                    <span className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by operational status">
                      {(
                        [
                          ["", "All"],
                          ["active", "Active"],
                          ["on_hold", "On Hold"],
                          ["dormant", "Dormant"],
                          ["rejected", "Rejected"],
                          ["archived", "Archived"],
                        ] as const
                      ).map(([value, label]) => {
                        const count =
                          value === ""
                            ? projects.length
                            : projects.filter((p) => p.operationalStatus === value).length;
                        const selected = opStatusFilter === value;
                        return (
                          <button
                            key={value || "all"}
                            type="button"
                            aria-pressed={selected}
                            className={`hq-compact rounded-full border px-3 py-1 text-[13px] font-semibold transition ${
                              selected
                                ? "border-[var(--buy-border)] bg-[var(--buy-bg)] text-[var(--buy)]"
                                : "border-[var(--border)] bg-[var(--surface)] text-[var(--dim)] hover:text-[var(--text)]"
                            }`}
                            onClick={() => setOpStatusFilter(value)}
                          >
                            {label} <span className="tnum font-bold">{count}</span>
                          </button>
                        );
                      })}
                    </span>
                    <span className="ml-auto flex flex-wrap items-center gap-2">
                      <label className="sr-only" htmlFor="status-filter">Filter projects by development stage</label>
                      <select
                        id="status-filter"
                        className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-[13px] font-medium text-[var(--text)]"
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value)}
                      >
                        <option value="">All stages</option>
                        <option value="idea">Idea</option>
                        <option value="research">Research</option>
                        <option value="planning">Planning</option>
                        <option value="building">Building</option>
                        <option value="prototype">Prototype</option>
                        <option value="operational">Operational</option>
                        <option value="expansion">Expansion</option>
                      </select>
                      <label className="sr-only" htmlFor="category-filter">Filter projects by category</label>
                      <select
                        id="category-filter"
                        className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-[13px] font-medium text-[var(--text)]"
                        value={categoryFilter}
                        onChange={(e) => setCategoryFilter(e.target.value)}
                      >
                        <option value="">All categories</option>
                        {categories.map((c) => (<option key={c} value={c}>{c}</option>))}
                      </select>
                      <label className="sr-only" htmlFor="sort-by">Sort projects</label>
                      <select
                        id="sort-by"
                        className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-[13px] font-medium text-[var(--text)]"
                        value={sortBy}
                        onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                      >
                        <option value="priority">Sort: Priority</option>
                        <option value="progress">Sort: Progress</option>
                        <option value="deadline">Sort: Deadline</option>
                        <option value="updated">Sort: Recently updated</option>
                        <option value="extracted">Sort: Recently extracted</option>
                        <option value="name">Sort: Name</option>
                      </select>
                    </span>
                  </div>
                )}
              </div>
            </div>

            {overview.isPending && <p className="mt-5 text-sm text-[var(--dim)]">Loading…</p>}
            {overview.error && (
              <p className="mt-5 text-sm font-semibold text-[var(--text)]">
                Couldn&apos;t load your projects. Pull to retry in a moment.
              </p>
            )}
            {overview.data && projects.length === 0 && (
              <div className="mt-5 rounded-[18px] border border-dashed border-[var(--border)] bg-[var(--surface)] p-6 text-center">
                <p className="font-display text-lg font-bold text-[var(--text)]">
                  No projects filed yet
                </p>
                <p className="mx-auto mt-1 max-w-sm text-sm text-[var(--dim)]">
                  Add your first project - the idea in one line, who it&apos;s for, and its
                  first stage. Stages, checklists, gear and decisions build up from there.
                </p>
                <button
                  type="button"
                  className={`${primaryBtn} mt-4`}
                  onClick={() => setProjectForm(true)}
                >
                  + Add your first project
                </button>
              </div>
            )}

            {overview.data && projects.length > 0 && (
              <>
                {/* Stat cards */}
                <div className="mt-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
                  <StatCard
                    label="Active projects"
                    value={String(overview.data.activeCount)}
                    sub={`of ${projects.length} projects · ${overview.data.kbCount} knowledge entries`}
                  />
                  <StatCard
                    label="Buy Now remaining"
                    value={money(overview.data.totalBuyNowRemaining)}
                    sub={`${buyItemCount} item${buyItemCount === 1 ? "" : "s"} · ${money(overview.data.totalSpent)} spent so far`}
                  />
                  <StatCard
                    label="Due soon"
                    value={String(dueSoonCount)}
                    sub={
                      overdueCount > 0
                        ? `${overdueCount} past target date`
                        : "targets inside 30 days"
                    }
                    danger={overdueCount > 0}
                  />
                  <div className="rounded-[18px] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--card-shadow)]">
                    <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--dim)]">
                      Overall progress
                    </p>
                    <p className="tnum mt-1.5 font-display text-[28px] font-extrabold leading-none text-[var(--text)]">
                      {stageTotal > 0 ? Math.round((stagesDoneTotal / stageTotal) * 100) : 0}%
                    </p>
                    <p className="mt-1.5 text-xs text-[var(--dim)]">
                      {stagesDoneTotal} of {stageTotal} stages done
                    </p>
                    <span className="mt-2.5 block h-1.5 w-full overflow-hidden rounded-full bg-[var(--card-track)]" aria-hidden="true">
                      <span
                        className="block h-full rounded-full bg-[var(--success-solid)] transition-all"
                        style={{ width: `${stageTotal > 0 ? Math.round((stagesDoneTotal / stageTotal) * 100) : 0}%` }}
                      />
                    </span>
                  </div>
                </div>
                {overview.data.totalBudget > 0 && (
                  <div className="mt-3 rounded-[18px] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--card-shadow)]">
                    <p className="tnum text-xs font-medium text-[var(--dim)]">
                      Budget: {money(overview.data.totalSpent)} spent of {money(overview.data.totalBudget)}
                    </p>
                    <div className="mt-2">
                      <ProgressBar percent={Math.round((overview.data.totalSpent / overview.data.totalBudget) * 100)} label="Overall budget used" />
                    </div>
                  </div>
                )}
                {(blockedCount > 0 || overdueCount > 0) && (
                  <button
                    type="button"
                    className="mt-3 flex w-full items-center gap-2.5 rounded-[18px] border border-[var(--warning-border)] bg-[var(--warning-bg)] px-4 py-3 text-left text-sm font-semibold text-[var(--text)]"
                    onClick={() => goSection("actions")}
                  >
                    <TriangleAlert size={16} aria-hidden="true" className="shrink-0 text-[var(--warning)]" />
                    <span>
                      Needs attention:{" "}
                      {blockedCount > 0 && <>{blockedCount} blocked</>}
                      {blockedCount > 0 && overdueCount > 0 && " · "}
                      {overdueCount > 0 && <>{overdueCount} past target date</>}
                      {" "}- see Actions →
                    </span>
                  </button>
                )}

                {pinnedProjects.length > 0 && viewMode !== "board" && (
                  <div className="mt-7">
                    <h2 className="mb-3 flex items-center gap-2 font-display text-base font-extrabold tracking-tight text-[var(--text)]">
                      <Pin size={15} aria-hidden="true" className="text-[var(--buy)]" />
                      Pinned
                      <span className="rounded-full bg-[var(--surface-alt)] px-2 py-0.5 text-xs font-bold text-[var(--dim)]">
                        {pinnedProjects.length}
                      </span>
                    </h2>
                    <CompactProjectGrid
                      projects={pinnedProjects}
                      onOpenProject={openProject}
                      pinnedIds={pinnedIds}
                      onTogglePin={togglePin}
                    />
                  </div>
                )}

                <h2 className="mb-3 mt-7 flex items-center gap-2 font-display text-base font-extrabold tracking-tight text-[var(--text)]">
                  All projects
                  <span className="rounded-full bg-[var(--surface-alt)] px-2 py-0.5 text-xs font-bold text-[var(--dim)]">
                    {displayedProjects.length}
                  </span>
                  {displayedProjects.length !== projects.length && (
                    <span className="text-xs font-medium text-[var(--dim)]">
                      of {projects.length} - filters on
                    </span>
                  )}
                </h2>
                {displayedProjects.length === 0 ? (
                  <p className="rounded-[var(--radius)] border border-dashed border-[var(--border)] p-4 text-sm text-[var(--dim)]">
                    No projects match these filters. Clear a filter to see more.
                  </p>
                ) : viewMode === "board" ? (
                  <BoardView projects={displayedProjects} onOpenProject={openProject} />
                ) : viewMode === "compact" ? (
                  <CompactProjectGrid
                    projects={displayedProjects}
                    onOpenProject={openProject}
                    pinnedIds={pinnedIds}
                    onTogglePin={togglePin}
                  />
                ) : (
                <div className="grid items-stretch gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {displayedProjects.map((p) => (
                    <article
                      key={p.id}
                      className="relative flex flex-col rounded-[18px] border border-[var(--card-border)] bg-[var(--card-bg)] shadow-[var(--card-shadow)] transition-shadow duration-200 hover:shadow-[var(--card-shadow-hover)]"
                    >
                      <PinBadge name={p.name} pinned={pinnedIds.includes(p.id)} onToggle={() => togglePin(p.id)} />
                      <button
                        type="button"
                        className="flex flex-1 flex-col p-5 text-left sm:p-6"
                        onClick={() => openProject(p.id)}
                      >
                        <span className="flex items-start justify-between gap-3">
                          <span className="font-display text-2xl font-extrabold leading-tight tracking-tight text-[var(--card-text)]">
                            {p.name}
                          </span>
                          <span className="flex shrink-0 items-center gap-2 pt-1.5">
                            <CardStageChip status={p.status} />
                            <CardOpStatusChip status={p.operationalStatus} />
                          </span>
                        </span>
                        {p.idea && (
                          <span className="mt-3 block text-sm leading-relaxed text-[var(--card-soft)]">{p.idea}</span>
                        )}
                        <span className="mt-6 flex items-start gap-4">
                          <span className="tnum font-display text-[44px] font-extrabold leading-[0.9] tracking-tight text-[var(--card-text)]">
                            {p.progressPercent}
                            <span className="text-2xl">%</span>
                          </span>
                          <span className="min-w-0 flex-1 pt-2.5">
                            <span
                              className="block h-2 w-full overflow-hidden rounded-full bg-[var(--card-track)]"
                              role="progressbar"
                              aria-valuenow={Math.max(0, Math.min(100, p.progressPercent))}
                              aria-valuemin={0}
                              aria-valuemax={100}
                              aria-label="Progress"
                            >
                              <span
                                className="block h-full rounded-full bg-[var(--card-blue)] transition-all"
                                style={{ width: `${Math.max(0, Math.min(100, p.progressPercent))}%`, minWidth: p.progressPercent > 0 ? undefined : 10 }}
                              />
                            </span>
                            <span className="mt-2.5 block text-[13px] text-[var(--card-dim)]">
                              {p.stagesDone}/{p.stageCount} stages · {p.checklistDone}/{p.checklistTotal} steps done
                            </span>
                          </span>
                        </span>
                        {(p.category || p.targetDate || p.priority) && (
                          <span className="mt-5 flex flex-wrap items-center gap-2">
                            {p.category && (
                              <span className="rounded-full bg-[var(--card-cream)] px-3.5 py-1.5 text-[13px] font-bold text-[var(--card-cream-ink)]">
                                {p.category}
                              </span>
                            )}
                            <CardPriorityPill priority={p.priority} />
                            {p.targetDate && (
                              <span className={`inline-flex items-center gap-1 rounded-full border px-3.5 py-1.5 text-[13px] font-semibold ${isOverdue(p.targetDate) && !isClosedProject(p) ? "border-[var(--card-alert-border)] bg-[var(--card-alert-bg)] text-[var(--card-alert-text)]" : "border-[var(--card-chip-border)] text-[var(--card-text)]"}`}>
                                {isOverdue(p.targetDate) && !isClosedProject(p) && <TriangleAlert size={13} aria-hidden="true" />}
                                {isOverdue(p.targetDate) && !isClosedProject(p) ? "Overdue · " : "Target · "}{formatDateLabel(p.targetDate)}
                              </span>
                            )}
                          </span>
                        )}
                        {p.audience && (
                          <span className="mt-3.5 flex items-center gap-2 text-[13px]">
                            <Users size={15} className="shrink-0 text-[var(--card-dim)]" aria-hidden="true" />
                            <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--card-dim)]">For</span>
                            <span className="font-semibold text-[var(--card-text)]">{p.audience}</span>
                          </span>
                        )}
                        {(p.budget != null || p.totalSpent > 0) && (
                          <span className="tnum mt-4 block text-[13px] text-[var(--card-dim)]">
                            Spent {money(p.totalSpent)}{p.budget != null ? ` of ${money(p.budget)} budget` : ""}{p.totalEquipmentCost > 0 ? ` · Total gear ${money(p.totalEquipmentCost)}` : ""}
                          </span>
                        )}
                        {(p.complexity || p.difficulty || p.mvpTime) && (
                          <span className="mt-2 block text-[13px] text-[var(--card-dim)]">
                            {p.complexity && (
                              <>
                                Complexity:{" "}
                                <span style={{ color: levelCardColor(p.complexity) }}>{p.complexity}</span>
                              </>
                            )}
                            {p.complexity && (p.difficulty || p.mvpTime) ? " - " : null}
                            {p.difficulty && (
                              <>
                                Difficulty:{" "}
                                <span style={{ color: levelCardColor(p.difficulty) }}>{p.difficulty}</span>
                              </>
                            )}
                            {p.difficulty && p.mvpTime ? " - " : null}
                            {p.mvpTime && <>MVP: {p.mvpTime}</>}
                          </span>
                        )}
                        <span className="mt-4 block text-sm text-[var(--card-soft)]">
                          Current stage:{" "}
                          <span className="font-bold text-[var(--card-text)]">
                            {p.currentStageTitle
                              ? `${p.currentStageNumber} · ${p.currentStageTitle}`
                              : p.stageCount === 0
                                ? "no stages yet"
                                : "not set"}
                          </span>
                        </span>
                        {p.nextAction && (
                          <span className="relative mt-5 block overflow-hidden rounded-xl bg-[var(--card-panel)] py-4 pl-6 pr-4">
                            <span className="absolute bottom-3 left-0 top-3 w-[5px] rounded-full bg-[var(--card-blue)]" aria-hidden="true" />
                            <span className="block text-xs font-bold uppercase tracking-[0.14em] text-[var(--card-dim)]">
                              Next step
                            </span>
                            <span className="mt-1 block text-sm font-semibold leading-snug text-[var(--card-text)]">
                              {p.nextAction}
                            </span>
                          </span>
                        )}
                        {p.blockedBy && (
                          <span className="relative mt-3 block overflow-hidden rounded-xl bg-[var(--card-blocked-bg)] py-4 pl-6 pr-4 text-[var(--card-text)]">
                            <span className="absolute bottom-3 left-0 top-3 w-[5px] rounded-full bg-[#ee5253]" aria-hidden="true" />
                            <span className="inline-flex items-center gap-1 text-xs font-bold uppercase tracking-[0.14em] text-[var(--card-alert-text)]">
                              <Pause size={12} strokeWidth={2.5} aria-hidden="true" /> Blocked
                            </span>
                            <span className="mt-1 block text-sm">{p.blockedBy}</span>
                          </span>
                        )}
                        <span className="mt-auto block pt-6">
                          <span className="mb-3 block text-[13px] text-[var(--card-dim)]">
                            {p.lastExtractedAt
                              ? <>Last extracted · <span className="font-semibold text-[var(--card-soft)]">{formatDateTimeLabel(p.lastExtractedAt)}</span></>
                              : "Last extracted · not recorded yet"}
                          </span>
                          <span className="flex items-center justify-between gap-2 border-t border-[var(--card-border)] pt-4">
                            {p.buyNowCount > 0 ? (
                              <span className="tnum text-[13px] text-[var(--card-dim)]">
                                <span className="font-bold text-[var(--card-blue)]">● Buy now:</span> {p.buyNowCount} item{p.buyNowCount === 1 ? "" : "s"} ·{" "}
                                <span className="font-bold text-[var(--card-text)]">
                                  {money(p.buyNowRemaining)}
                                </span>
                              </span>
                            ) : (
                              <span className="text-[13px] text-[var(--card-dim)]">Nothing waiting to buy</span>
                            )}
                            <span className="inline-flex shrink-0 items-center gap-1.5 text-sm font-extrabold text-[var(--card-text)]">
                              Open <ArrowRight size={16} aria-hidden="true" />
                            </span>
                          </span>
                        </span>
                      </button>
                    </article>
                  ))}
                </div>
                )}
              </>
            )}
          </section>
        )}

        {projectForm && (
          <ProjectForm
            onClose={() => setProjectForm(false)}
            onSaved={(id) => {
              setProjectForm(false);
              openProject(id);
            }}
          />
        )}
      </main>
      {/* Footer: one static bar under every view - identity and version,
          the project's public home and guides, and the local-data
          promise. Theme tokens keep it correct in light and dark. */}
      <footer className="border-t border-[var(--border)] px-4 py-4 sm:px-6 lg:hidden">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[var(--dim)]">
          <span className="flex items-center gap-1.5">
            <img src="/favicon.svg" alt="" width={16} height={16} className="h-4 w-4 shrink-0" />
            <span className="font-semibold text-[var(--text)]">PlanVault</span>
            <span>v{APP_VERSION}</span>
          </span>
          <nav aria-label="Project links" className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <a
              className="underline-offset-2 hover:text-[var(--text)] hover:underline"
              href="https://github.com/tharindumihi/planvault"
              target="_blank"
              rel="noreferrer"
            >
              GitHub
            </a>
            <a
              className="underline-offset-2 hover:text-[var(--text)] hover:underline"
              href="https://github.com/tharindumihi/planvault/blob/main/docs/IMPORT.md"
              target="_blank"
              rel="noreferrer"
            >
              Import guide
            </a>
            <a
              className="underline-offset-2 hover:text-[var(--text)] hover:underline"
              href="https://github.com/tharindumihi/planvault/blob/main/docs/MCP.md"
              target="_blank"
              rel="noreferrer"
            >
              MCP guide
            </a>
          </nav>
          <span className="ml-auto">Data stays on this device</span>
        </div>
      </footer>
      </div>
    </div>
  );
}

type ProjectSummary = ApiResponse<typeof api, "getOverview">["projects"][number];

// Chips for the always-dark project cards. The card's top line shows
// two values only, no field labels: the Development Stage value, then
// the Operational Status value right after it, each as an outlined
// chip in its own exact colour (the hex is the text, border and tint
// source - the cards are dark in both colour schemes, so the hexes
// read directly). The priority is a filled grey pill, now sitting on
// the category line below the progress bar. StatusStamp /
// OpStatusStamp / PriorityBadge, used by the detail view, carry the
// same colours.
function CardStageChip({ status }: { status: string }) {
  const s = DEV_STAGE_META[status] ?? DEV_STAGE_META.idea!;
  return (
    <span
      className="inline-block rounded-lg border px-2.5 py-1 font-display text-xs font-extrabold tracking-wide"
      style={{ color: s.hex, borderColor: s.hex, backgroundColor: `${s.hex}1f` }}
    >
      {s.label}
    </span>
  );
}

function CardOpStatusChip({ status }: { status: string }) {
  const s = OP_STATUS_META[status] ?? OP_STATUS_META.active!;
  return (
    <span
      className="inline-block rounded-lg border px-2.5 py-1 font-display text-xs font-extrabold tracking-wide"
      style={{ color: s.hex, borderColor: s.hex, backgroundColor: `${s.hex}1f` }}
    >
      {s.label}
    </span>
  );
}

function CardPriorityPill({ priority, small = false }: { priority: string; small?: boolean }) {
  const map: Record<string, { text: string; cls: string }> = {
    low: { text: "Low", cls: "bg-[#26292f] text-[#9ba1ab]" },
    medium: { text: "Medium", cls: "bg-[#3d4149] text-[#ececf0]" },
    high: { text: "High", cls: "bg-[#e4e4e7] text-[#17191f]" },
    critical: { text: "Critical", cls: "bg-[#ee5253] text-[#ffffff]" },
  };
  const s = map[priority] ?? map.medium!;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full font-bold ${s.cls} ${small ? "px-2.5 py-0.5 text-[11px]" : "px-3.5 py-1.5 text-[13px]"}`}>
      {priority === "critical" && <Flame size={small ? 10 : 12} strokeWidth={2.5} aria-hidden="true" />}
      {s.text}
    </span>
  );
}

function ActionPriorityBadge({ priority }: { priority: string }) {
  const map: Record<string, { label: string; cls: string }> = {
    low: {
      label: "Low priority",
      cls: "border-[var(--buy-border)] bg-[var(--buy-bg)] text-[var(--buy)]",
    },
    medium: {
      label: "Medium priority",
      cls: "border-[var(--warning-border)] bg-[var(--warning-bg)] text-[var(--warning)]",
    },
    high: {
      label: "High priority",
      cls: "border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger)]",
    },
    critical: {
      label: "Critical",
      cls: "border-[var(--danger-solid)] bg-[var(--danger-solid)] text-[var(--danger-solid-ink)]",
    },
  };
  const badge = map[priority] ?? map.medium!;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-bold ${badge.cls}`}>
      {priority === "critical" && <Flame size={12} strokeWidth={2.5} aria-hidden="true" />}
      {badge.label}
    </span>
  );
}

function StatCard({
  label,
  value,
  sub,
  danger = false,
}: {
  label: string;
  value: string;
  sub: string;
  danger?: boolean;
}) {
  return (
    <div className="rounded-[18px] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--card-shadow)]">
      <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--dim)]">
        {label}
      </p>
      <p className="tnum mt-1.5 font-display text-[28px] font-extrabold leading-none text-[var(--text)]">
        {value}
      </p>
      <p className={`mt-1.5 text-xs ${danger ? "font-semibold text-[var(--danger)]" : "text-[var(--dim)]"}`}>
        {sub}
      </p>
    </div>
  );
}

// The pin toggle riding a card's top-right corner. A sibling of the
// card's open button (never nested inside it), so pinning never opens
// the project.
function PinBadge({
  name,
  pinned,
  onToggle,
}: {
  name: string;
  pinned: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={pinned}
      aria-label={pinned ? `Unpin ${name}` : `Pin ${name}`}
      title={pinned ? "Unpin" : "Pin to the top"}
      className={`absolute -right-2 -top-2 z-10 flex h-8 w-8 items-center justify-center rounded-full border shadow-sm transition ${
        pinned
          ? "border-[var(--buy-border)] bg-[var(--buy-bg)] text-[var(--buy)]"
          : "border-[var(--border)] bg-[var(--surface)] text-[var(--dim)] hover:text-[var(--text)]"
      }`}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
    >
      <Pin size={14} fill={pinned ? "currentColor" : "none"} aria-hidden="true" />
    </button>
  );
}

function timeAgo(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const mins = Math.max(0, Math.floor((Date.now() - then) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  return `${Math.floor(months / 12)}y ago`;
}

// The Compact home view: a scanning shelf. Each card carries only the
// essentials - name, the two status chips, one progress row, the
// category / priority / target pills, the current stage and the next
// step on a single line. Everything the rich card shows beyond this
// (idea, audience, budget, complexity, blocked) lives on the project's
// Overview, one click away; the rich card itself stays under List view.
function CompactProjectGrid({
  projects,
  onOpenProject,
  pinnedIds,
  onTogglePin,
}: {
  projects: ProjectSummary[];
  onOpenProject: (id: number) => void;
  pinnedIds: number[];
  onTogglePin: (id: number) => void;
}) {
  return (
    <div className="grid items-stretch gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
      {projects.map((p) => (
        <article
          key={p.id}
          className="relative flex flex-col rounded-[18px] border border-[var(--card-border)] bg-[var(--card-bg)] shadow-[var(--card-shadow)] transition-shadow duration-200 hover:shadow-[var(--card-shadow-hover)]"
        >
          <PinBadge name={p.name} pinned={pinnedIds.includes(p.id)} onToggle={() => onTogglePin(p.id)} />
          <button type="button" className="flex flex-1 flex-col p-4 text-left" onClick={() => onOpenProject(p.id)}>
            <span className="block truncate pr-5 font-display text-[15px] font-extrabold leading-snug tracking-tight text-[var(--card-text)]" title={p.name}>
              {p.name}
            </span>
            <span className="mt-2 flex items-center gap-1.5">
              <CardStageChip status={p.status} />
              <CardOpStatusChip status={p.operationalStatus} />
              <span className="ml-auto shrink-0 text-[11px] text-[var(--card-dim)]">
                {p.stagesDone}/{p.stageCount} stages · {p.checklistDone}/{p.checklistTotal} steps
              </span>
            </span>
            <span className="mt-2.5 flex items-center gap-2.5">
              <span
                className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-[var(--card-track)]"
                role="progressbar"
                aria-valuenow={Math.max(0, Math.min(100, p.progressPercent))}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Progress"
              >
                <span
                  className="block h-full rounded-full bg-[var(--card-blue)] transition-all"
                  style={{ width: `${Math.max(0, Math.min(100, p.progressPercent))}%`, minWidth: p.progressPercent > 0 ? undefined : 10 }}
                />
              </span>
              <span className="tnum shrink-0 font-display text-sm font-extrabold leading-none text-[var(--card-text)]">
                {p.progressPercent}
                <span className="text-[11px]">%</span>
              </span>
            </span>
            {(p.category || p.targetDate || p.priority) && (
              <span className="mt-2.5 flex flex-wrap items-center gap-1.5">
                {p.category && (
                  <span className="rounded-full bg-[var(--card-cream)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--card-cream-ink)]">
                    {p.category}
                  </span>
                )}
                <CardPriorityPill priority={p.priority} small />
                {p.targetDate && (
                  <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${isOverdue(p.targetDate) && !isClosedProject(p) ? "border-[var(--card-alert-border)] bg-[var(--card-alert-bg)] text-[var(--card-alert-text)]" : "border-[var(--card-chip-border)] text-[var(--card-text)]"}`}>
                    {isOverdue(p.targetDate) && !isClosedProject(p) && <TriangleAlert size={11} aria-hidden="true" />}
                    {isOverdue(p.targetDate) && !isClosedProject(p) ? "Overdue · " : "Target · "}{formatDateLabel(p.targetDate)}
                  </span>
                )}
              </span>
            )}
            <span className="mt-2.5 block truncate text-xs text-[var(--card-soft)]">
              Stage:{" "}
              <span className="font-bold text-[var(--card-text)]">
                {p.currentStageTitle
                  ? `${p.currentStageNumber} · ${p.currentStageTitle}`
                  : p.stageCount === 0
                    ? "no stages yet"
                    : "not set"}
              </span>
            </span>
            {p.audience && (
              <span className="mt-2 block truncate text-xs text-[var(--card-soft)]" title={p.audience}>
                <span className="font-bold uppercase tracking-wide text-[var(--card-dim)]">For: </span>
                <span className="font-semibold text-[var(--card-text)]">{p.audience}</span>
              </span>
            )}
            {(p.complexity || p.difficulty || p.mvpTime) && (
              <span className="mt-2 block truncate text-xs text-[var(--card-dim)]">
                {p.complexity && (
                  <>
                    Complexity:{" "}
                    <span style={{ color: levelCardColor(p.complexity) }}>{p.complexity}</span>
                  </>
                )}
                {p.complexity && (p.difficulty || p.mvpTime) ? " - " : null}
                {p.difficulty && (
                  <>
                    Difficulty:{" "}
                    <span style={{ color: levelCardColor(p.difficulty) }}>{p.difficulty}</span>
                  </>
                )}
                {p.difficulty && p.mvpTime ? " - " : null}
                {p.mvpTime && <>MVP: {p.mvpTime}</>}
              </span>
            )}
            {p.nextAction && (
              <span className="mt-2 block truncate text-xs text-[var(--card-soft)]" title={p.nextAction}>
                <span className="font-bold uppercase tracking-wide text-[var(--card-dim)]">Next: </span>
                {p.nextAction}
              </span>
            )}
            <span className="mt-auto block pt-3">
              <span className="flex items-center justify-between gap-2 border-t border-[var(--card-border)] pt-2.5 text-[11px] text-[var(--card-dim)]">
                <span>Updated {timeAgo(p.updatedAt)}</span>
                {p.buyNowCount > 0 && (
                  <span className="tnum shrink-0">
                    <span className="font-bold text-[var(--card-blue)]">● Buy now</span>{" "}
                    {money(p.buyNowRemaining)}
                  </span>
                )}
              </span>
            </span>
          </button>
        </article>
      ))}
    </div>
  );
}

// The board groups projects by Development Stage, one column per
// stage, each headed in the stage's own colour.
const BOARD_COLUMNS: { status: string; label: string }[] = [
  { status: "idea", label: "Idea" },
  { status: "research", label: "Research" },
  { status: "planning", label: "Planning" },
  { status: "building", label: "Building" },
  { status: "prototype", label: "Prototype" },
  { status: "operational", label: "Operational" },
  { status: "expansion", label: "Expansion" },
];

function BoardView({
  projects,
  onOpenProject,
}: {
  projects: ProjectSummary[];
  onOpenProject: (id: number) => void;
}) {
  return (
    <div className="flex gap-3 overflow-x-auto pb-2">
      {BOARD_COLUMNS.map((col) => {
        const items = projects.filter((p) => p.status === col.status);
        return (
          <div key={col.status} className="w-56 shrink-0 sm:w-60">
            <p className="mb-2 flex items-center justify-between font-display text-sm font-bold uppercase tracking-wide text-[var(--dim)]">
              <span style={{ color: DEV_STAGE_META[col.status]?.text }}>{col.label}</span>
              <span className="rounded-full bg-[var(--surface-alt)] px-2 py-0.5 text-xs font-bold text-[var(--text)]">
                {items.length}
              </span>
            </p>
            <div className="space-y-2">
              {items.length === 0 && (
                <p className="rounded-[var(--radius)] border border-dashed border-[var(--border)] p-3 text-xs text-[var(--dim)]">
                  Nothing here.
                </p>
              )}
              {items.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="block w-full rounded-[14px] border border-[var(--card-border)] bg-[var(--card-bg)] p-4 text-left shadow-[var(--card-shadow)] transition-shadow duration-200 hover:shadow-[var(--card-shadow-hover)]"
                  onClick={() => onOpenProject(p.id)}
                >
                  <span className="flex items-start justify-between gap-2">
                    <span className="font-display text-base font-extrabold tracking-tight text-[var(--card-text)]">
                      {p.name}
                    </span>
                    <CardPriorityPill priority={p.priority} />
                  </span>
                  <span
                    className="mt-1.5 block text-xs font-bold"
                    style={{ color: (OP_STATUS_META[p.operationalStatus] ?? OP_STATUS_META.active!).hex }}
                  >
                    {opStatusLabel(p.operationalStatus)}
                  </span>
                  {p.currentStageTitle && (
                    <span className="mt-1 block text-xs text-[var(--card-dim)]">
                      Stage {p.currentStageNumber} · {p.currentStageTitle}
                    </span>
                  )}
                  <span className="mt-2.5 block h-1.5 w-full overflow-hidden rounded-full bg-[var(--card-track)]">
                    <span
                      className="block h-full rounded-full bg-[var(--card-blue)] transition-all"
                      style={{ width: `${Math.max(0, Math.min(100, p.progressPercent))}%`, minWidth: p.progressPercent > 0 ? undefined : 8 }}
                    />
                  </span>
                  {p.nextAction && (
                    <span className="mt-2 block text-xs text-[var(--card-soft)]">
                      <span className="font-semibold text-[var(--card-dim)]">Next: </span>
                      {p.nextAction}
                    </span>
                  )}
                  {p.blockedBy && (
                    <span className="mt-2 flex items-center gap-1 rounded bg-[var(--card-blocked-bg)] px-2 py-1 text-xs font-semibold text-[var(--card-alert-text)]">
                      <Pause size={12} strokeWidth={2.5} aria-hidden="true" /> {p.blockedBy}
                    </span>
                  )}
                  {p.buyNowCount > 0 && (
                    <span className="tnum mt-2 block text-xs text-[var(--card-dim)]">
                      <span className="font-bold text-[var(--card-blue)]">● Buy now:</span> {money(p.buyNowRemaining)}
                    </span>
                  )}
                  {(p.complexity || p.difficulty || p.mvpTime) && (
                    <span className="mt-2 block text-xs text-[var(--card-dim)]">
                      {p.complexity && (
                        <>
                          Complexity:{" "}
                          <span style={{ color: levelCardColor(p.complexity) }}>{p.complexity}</span>
                        </>
                      )}
                      {p.complexity && (p.difficulty || p.mvpTime) ? " - " : null}
                      {p.difficulty && (
                        <>
                          Difficulty:{" "}
                          <span style={{ color: levelCardColor(p.difficulty) }}>{p.difficulty}</span>
                        </>
                      )}
                      {p.difficulty && p.mvpTime ? " - " : null}
                      {p.mvpTime && <>MVP: {p.mvpTime}</>}
                    </span>
                  )}
                  <span className="mt-2 block text-xs text-[var(--card-dim)]">
                    {p.lastExtractedAt
                      ? `Last extracted · ${formatDateTimeLabel(p.lastExtractedAt)}`
                      : "Last extracted · not recorded yet"}
                  </span>
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function SearchResults({
  query,
  loading,
  data,
  onOpenProject,
  onOpenKb,
}: {
  query: string;
  loading: boolean;
  data: Awaited<ReturnType<typeof api.search>> | undefined;
  onOpenProject: (id: number) => void;
  onOpenKb: (id: number) => void;
}) {
  if (loading) {
    return (
      <section>
        <SectionTitle level={1}>Search results</SectionTitle>
        <p className="py-6 text-sm text-[var(--dim)]">Searching…</p>
      </section>
    );
  }
  if (!data) return <SectionTitle level={1}>Search results</SectionTitle>;
  const total =
    data.projects.length +
    data.stages.length +
    data.equipment.length +
    data.decisions.length +
    data.kb.length;
  if (total === 0) {
    return (
      <section>
        <SectionTitle level={1}>Search results</SectionTitle>
        <p className="py-6 text-sm text-[var(--dim)]">
          Nothing matches &ldquo;{query}&rdquo; yet - not in projects, stages, equipment,
          decisions or the knowledge base.
        </p>
      </section>
    );
  }
  const row =
    "block w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-left";
  return (
    <section className="space-y-5 pt-2">
      <SectionTitle level={1}>Search results</SectionTitle>
      <p className="text-sm text-[var(--dim)]">
        {total} match{total === 1 ? "" : "es"} for &ldquo;{query}&rdquo;
      </p>
      {data.projects.length > 0 && (
        <div>
          <h2 className="mb-2 font-display text-sm font-bold uppercase tracking-wide text-[var(--dim)]">
            Projects
          </h2>
          <div className="space-y-2">
            {data.projects.map((p) => (
              <button key={p.id} type="button" className={row} onClick={() => onOpenProject(p.id)}>
                <span className="font-semibold text-[var(--text)]">{p.name}</span>
                <span className="block text-xs text-[var(--dim)]">matched in {p.matchedIn}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {data.stages.length > 0 && (
        <div>
          <h2 className="mb-2 font-display text-sm font-bold uppercase tracking-wide text-[var(--dim)]">
            Stages
          </h2>
          <div className="space-y-2">
            {data.stages.map((s) => (
              <button
                key={s.id}
                type="button"
                className={row}
                onClick={() => onOpenProject(s.projectId)}
              >
                <span className="font-semibold text-[var(--text)]">{s.title}</span>
                <span className="block text-xs text-[var(--dim)]">
                  in {s.projectName} · matched in {s.matchedIn}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
      {data.equipment.length > 0 && (
        <div>
          <h2 className="mb-2 font-display text-sm font-bold uppercase tracking-wide text-[var(--dim)]">
            Equipment
          </h2>
          <div className="space-y-2">
            {data.equipment.map((e) => (
              <button
                key={e.id}
                type="button"
                className={row}
                onClick={() => onOpenProject(e.projectId)}
              >
                <span className="font-semibold text-[var(--text)]">{e.name}</span>
                <span className="block text-xs text-[var(--dim)]">
                  {e.projectName} · {e.stageTitle}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
      {data.decisions.length > 0 && (
        <div>
          <h2 className="mb-2 font-display text-sm font-bold uppercase tracking-wide text-[var(--dim)]">
            Decisions
          </h2>
          <div className="space-y-2">
            {data.decisions.map((d) => (
              <button
                key={d.id}
                type="button"
                className={row}
                onClick={() => onOpenProject(d.projectId)}
              >
                <span className="text-[var(--text)]">{d.text}</span>
                <span className="block text-xs text-[var(--dim)]">in {d.projectName}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {data.kb.length > 0 && (
        <div>
          <h2 className="mb-2 font-display text-sm font-bold uppercase tracking-wide text-[var(--dim)]">
            Knowledge base
          </h2>
          <div className="space-y-2">
            {data.kb.map((k) => (
              <button key={k.id} type="button" className={row} onClick={() => onOpenKb(k.id)}>
                <span className="font-semibold text-[var(--text)]">{k.title}</span>
                <span className="block text-xs text-[var(--dim)]">matched in {k.matchedIn}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      <button type="button" className={ghostBtn} onClick={() => window.scrollTo({ top: 0 })}>
        Back to top
      </button>
    </section>
  );
}
