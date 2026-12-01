# PlanVault

PlanVault is an open-source personal project dashboard for organising many projects in one place. It was designed for people who plan projects in AI chats and need one durable home for the details that would otherwise stay scattered across conversations.

## Quick start

You need [Bun](https://bun.sh) installed (version 1.3 or newer). Then:

```sh
git clone https://github.com/tharindumihi/planvault.git
cd planvault
bun install
bun run start
```

Open http://localhost:4173 in your browser. On first run the app creates a local `planvault.db` database and seeds it with dummy sample projects, so you can look around straight away.

Two ways to get your own projects in:

- **Import page** - plan in any AI chat, turn the conversation into one JSON object with a copy-paste prompt, and file it from the Import tab. See [docs/IMPORT.md](docs/IMPORT.md).
- **MCP server** - if your AI client supports MCP (Claude Desktop, Claude Code, Cursor), it can file and update projects directly. See [docs/MCP.md](docs/MCP.md).

## Features

- Project cards and a board view grouped by Development Stage
- Stages with checklists, progress bars and a "Read for this stage" knowledge list
- A decisions log for every project, so choices and their reasons are not lost
- Equipment buy lists in three buckets: Buy Now, Buy Later and Don't Buy Yet, with costs, quantities, amounts actually paid and a combined cross-project Buy list
- A knowledge base of reusable know-how, linked to projects and stages
- Interactive workflows (step flows) that live inside a stage
- A Manage table with inline dropdown editing, sortable columns and a delete confirmation popup
- Development Stage tracking (Idea, Research, Planning, Building, Prototype, Operational, Expansion) and Operational Status tracking (Active, On Hold, Rejected, Archived), each with its own colour
- Complexity, Difficulty and MVP time estimates per project
- Full-text search across projects, stages, equipment, decisions and knowledge entries
- An Import page that files a complete project from one JSON object, with a copy-paste prompt that turns any AI chat's planning conversation into that JSON
- An MCP server that exposes every action as a tool, so MCP-capable AI clients (Claude Desktop, Claude Code, Cursor) can file and update projects directly

## Screenshots

All screenshots show the dummy sample projects the app seeds on first run.

![Projects list](docs/images/home.png)
*The Projects list: every project on one screen, with its Development Stage, Operational Status and progress.*

![Project detail](docs/images/project.png)
*One project in full: stages with checklists, the decisions log, equipment and linked knowledge.*

![Board by stage](docs/images/board.png)
*The board view: projects grouped into columns by Development Stage.*

![Manage table](docs/images/manage.png)
*The Manage table: inline dropdown editing, sortable columns and a delete confirmation popup.*

![Import page](docs/images/import.png)
*The Import page: paste one JSON object and a complete project is filed for you.*

## Status: early preview

PlanVault is an early preview under active development. It runs fully on your own machine - a local Bun server and a SQLite database, no account, no cloud. The interface and data model may still change between releases, so keep a copy of your `planvault.db` before upgrading.

The database is created from the SQL migrations in `drizzle/`. On first run the app seeds a few dummy sample projects so you can see how it works:

Project file attachments are copied into the `planvault_files/` folder beside `planvault.db`. Back up this folder together with the database to keep attached files available. Removing a file in PlanVault deletes its managed copy only; the original file is left where it was.

- Bakery Website Redesign
- Community Garden
- Mobile Fitness App
- Neighbourhood Coffee Cart

All sample content is invented. No real project data is included.

## Tech stack

- Runtime: Bun 1.3 or newer (TypeScript throughout)
- Client: React 19, HeroUI 3, TanStack React Query, Recharts, Lucide icons, Tailwind CSS 4
- Server: TypeScript server actions over a small local HTTP API (POST /actions), served by Bun; the action contract and typed client live in the vendored `vendor/space-sdk/` package
- Database: SQLite (a local file via bun:sqlite), accessed with Drizzle ORM; schema in `server/src/schema.ts`, migrations in `drizzle/`
- Validation: Zod

## Setup

You need [Bun](https://bun.sh) installed. Then, from a fresh clone:

```sh
bun install
bun run start
```

`bun run start` builds the client and server bundles and starts the app. Open:

```
http://localhost:4173
```

To use a different port, set `PORT` (for example `PORT=8080 bun run start`). If the client is already built, `bun run serve` starts the server without rebuilding.

On first run the server creates a local SQLite database file, `planvault.db`, in the app root, applies the migrations, and seeds the dummy sample projects listed above. The database file is yours: back it up by copying it, and delete it to start over with a fresh set of sample data. Set `PLANVAULT_DB_PATH` to keep the database somewhere else.

Other scripts:

```sh
bun run build       # build the client and server bundles only
bun run typecheck   # type-check the client and server
bun run mcp         # run the MCP server over stdio (for AI clients, see docs/MCP.md)
```

The client lives in `client/src/`, the server actions in `server/src/actions.ts`, and the data model in `server/src/schema.ts`.

## Importing projects

The **Import** tab in the app files a complete project from a single JSON object. The workflow: plan the project in any AI chat, paste the prompt shown on the Import page into that chat, and paste the JSON it answers with into PlanVault. The full format, the prompt verbatim, and the rules (one project per import, no invented values) are documented in [docs/IMPORT.md](docs/IMPORT.md).

## Connecting an AI client (MCP)

If your AI client supports MCP (Claude Desktop, Claude Code, Cursor and similar), it can skip the copy-paste step and work with PlanVault directly: one tool per action, over a local stdio server, with all data staying on your machine. Setup and client configuration examples are in [docs/MCP.md](docs/MCP.md).

## Roadmap

Where PlanVault is heading, including the attachments and resources design planned for v0.2.0, is in [ROADMAP.md](ROADMAP.md).

## Contributing

Bug reports, feature ideas and pull requests are welcome - see [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

MIT - see [LICENSE](LICENSE).
