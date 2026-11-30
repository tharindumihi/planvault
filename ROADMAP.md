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

- Resources belong to a project. Each project page gains an Attachments section; there is no global attachments page.
- Two kinds of resource live in one list: files (images, documents, videos and other files) and web resources (a URL with a title).
- Files are copied into a folder PlanVault manages next to its database (`planvault.db`), so a project stays whole even if the original file is later moved or deleted. The database stores only the metadata: name, kind, size, relative path, date added and an optional note.
- Viewing happens in the app: images preview inline, videos play in the browser, and documents and other files open or download through the local server.
- Removing an attachment asks for confirmation and deletes PlanVault's copy only. The user's original file is never touched; it was only read at the moment it was attached.
- Imports and MCP can carry web resources, because a URL means the same thing on every machine. They cannot attach local files, because a file path only means something on the machine it lives on. Attaching files is a by-hand action in the app.
- Later extensions under consideration: attaching resources to stages and to knowledge entries as well as to projects.

## Further out (ideas, not committed)

- An update or merge mode for imports, so an existing project can be refreshed from a new JSON object instead of only created fresh.
