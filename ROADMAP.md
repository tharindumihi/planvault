# PlanVault roadmap

This roadmap shows the direction PlanVault is heading. It is a direction, not a promise of dates: items move as the project learns what its users actually need.

## v0.1.0 - first release (current)

The first public release. Everything in it runs on your own machine, with your data in a local file you own.

- Project dashboard: project cards and a board view grouped by Development Stage
- Stages with checklists, equipment buy lists and a decisions log per project
- A knowledge base of reusable know-how, linked to projects and to stages
- A Manage table with inline editing for the whole project list
- Standalone local running: Bun and SQLite, no account, no cloud, data stays on your own device
- An Import page and a documented import format, so a project planned in any AI chat can be filed from one JSON object
- An MCP server (39 tools), so local AI clients such as Claude Desktop, Claude Code, Codex and Cursor can file and update projects directly
- Light and dark themes, with a switch in the app

## v0.2.0 - attachments and resources (headline)

Projects collect files and links as they grow: a design mockup, a supplier PDF, a photo of a whiteboard, a tutorial video, a useful web page. Because PlanVault lives on the user's own computer, it can hold those files directly, with no upload limits and no storage fees. The design decisions for this release:

- Resources belong to a project. Each project page gains a Resources tab; there is no global resources page.
- Two kinds of resource live in one gallery: files (images, documents, videos and other files) and web resources (a URL with a title).
- Files are references, never copies: PlanVault stores only the file's path on the user's own machine, plus metadata (name, kind, size, date added and an optional note). The file itself stays where it lives, so the database and app folder never grow with attachments, and the user's own filing remains the single source of truth. If a referenced file is later moved or deleted, its card shows a clear "file not found" state instead of failing silently. (An early build copied files into a managed folder; those legacy copies still open, and removing one deletes the copy.)
- Viewing happens in the app: images preview inline, videos play in the browser, and documents and other files open or download through the local server, which serves only paths registered as resources.
- Removing a resource asks for confirmation and removes only the reference. The user's file is never copied, moved or deleted by PlanVault.
- Imports carry web resources only, because a URL means the same thing on every machine. File references are added in the app by pasting a path, or through MCP by a client running on the same machine, where the path means something.
- Resources also attach to stages: a resource can be used in one or more of its project's stages, shows as chips on those stages, and can be filtered by stage in the Resources tab. (Attaching resources to knowledge entries remains a later extension.)

## Further out (ideas, not committed)

- An update or merge mode for imports, so an existing project can be refreshed from a new JSON object instead of only created fresh.
