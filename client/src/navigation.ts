export type Section = "projects" | "actions" | "buy" | "kb" | "manage" | "import" | "settings";
export type ProjectTab = "overview" | "stages" | "features" | "flows" | "knowledge" | "calls" | "resources";

export type RouteState = { section: Section; projectId: number | null; detailTab: ProjectTab };

const sections = new Set<Section>(["projects", "actions", "buy", "kb", "manage", "import", "settings"]);
const projectTabs = new Set<ProjectTab>(["overview", "stages", "features", "flows", "knowledge", "calls", "resources"]);

export function readRoute(url = new URL(window.location.href)): RouteState {
  const sectionValue = url.searchParams.get("section") as Section | null;
  const rawId = Number(url.searchParams.get("projectId"));
  const rawDetail = url.searchParams.get("detailTab") as ProjectTab | null;
  return {
    section: sectionValue && sections.has(sectionValue) ? sectionValue : "projects",
    projectId: Number.isSafeInteger(rawId) && rawId > 0 ? rawId : null,
    detailTab: rawDetail && projectTabs.has(rawDetail) ? rawDetail : "overview",
  };
}

export function writeRoute(route: RouteState, mode: "push" | "replace" = "push") {
  const url = new URL(window.location.href);
  url.searchParams.set("section", route.section);
  if (route.projectId === null) {
    url.searchParams.delete("projectId");
    url.searchParams.delete("detailTab");
  } else {
    url.searchParams.set("projectId", String(route.projectId));
    if (route.detailTab === "overview") url.searchParams.delete("detailTab");
    else url.searchParams.set("detailTab", route.detailTab);
  }
  window.history[mode === "push" ? "pushState" : "replaceState"](route, "", url);
}
