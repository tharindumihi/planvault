# PlanVault

PlanVault is an open-source personal project dashboard for organising many projects in one place. It was designed for people who plan projects in AI chats and need one durable home for the details that would otherwise stay scattered across conversations.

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

## Status: early preview

PlanVault is an **early preview**. It currently runs inside the Muse artifact runtime, and standalone setup (clone, install and run on your own machine) is being worked on and tested now. Expect the setup instructions below to change as that work lands.

The database is created from the SQL migrations in `drizzle/`. On first run the app seeds a few dummy sample projects so you can see how it works:

- Bakery Website Redesign
- Community Garden
- Mobile Fitness App
- Neighbourhood Coffee Cart

All sample content is invented. No real project data is included.

## Tech stack

- Runtime: Bun 1.3 (TypeScript throughout)
- Client: React 19, HeroUI 3, TanStack React Query, Recharts, Lucide icons, Tailwind CSS 4
- Server: TypeScript server actions on the Muse space runtime (`@hatch/space-sdk`)
- Database: SQLite, accessed with Drizzle ORM; schema in `server/src/schema.ts`, migrations in `drizzle/`
- Validation: Zod

## Setup (in progress)

The standalone flow is being finalised after the first standalone test. The expected flow is:

```sh
bun install
bun run build
# run the server - exact standalone command to be confirmed
```

Until the standalone runner is published, the most reliable way to explore PlanVault is to read the code: the client lives in `client/src/`, the server actions in `server/src/actions.ts`, and the data model in `server/src/schema.ts`.

## Licence

MIT - see [LICENSE](LICENSE).
