# PlanVault over MCP

PlanVault ships an [MCP](https://modelcontextprotocol.io) server that exposes
the app's actions as tools. Any MCP-capable AI client - Claude Desktop,
Claude Code, Cursor and similar - can then file, read and update projects
directly in your PlanVault database. No copy-paste through the Import page
is needed, and no data leaves your machine: the server runs locally and
talks to the same local SQLite file the web app uses.

This is the "pro" path. If your AI chat has no MCP support, use the
[Import page and prompt](IMPORT.md) instead - both paths file the same
data through the same actions.

## Requirements

- [Bun](https://bun.sh) installed (the same requirement as the web app)
- This repository cloned somewhere on your machine
- Dependencies installed once, from the repo root:

```sh
bun install
```

## Running it

You do not start the server yourself. Your MCP client starts it, talks to
it over stdio, and stops it when it exits. The command it runs is:

```sh
bun run <path-to-repo>/server/src/mcp.ts
```

or, from the repo root:

```sh
bun run mcp
```

The server does not need the web app to be running, and both can run at
the same time (the database is in WAL mode). On first run against an
empty database it seeds the same dummy sample projects as the web app.
It uses the database at `PLANVAULT_DB_PATH` if that environment variable
is set, and otherwise `planvault.db` in the repo root - the same default
as the web server, so both see the same projects. All paths are resolved
from the server file's own location, so the client can start it from any
working directory.

## Client configuration

Replace `/absolute/path/to/planvault` in the examples with the real
absolute path of your clone (on Windows, something like
`C:\Users\you\planvault` - in JSON, write backslashes doubled, or use
forward slashes).

### Claude Desktop and other MCP JSON configs

Add this to the client's MCP server configuration (for Claude Desktop,
that is `claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "planvault": {
      "command": "bun",
      "args": ["run", "/absolute/path/to/planvault/server/src/mcp.ts"]
    }
  }
}
```

Restart the client after saving. If the client cannot find `bun`, use
the full path to the bun executable as the `command` value.

### Claude Code

```sh
claude mcp add planvault -- bun run /absolute/path/to/planvault/server/src/mcp.ts
```

### Codex (app and CLI)

Codex runs on your own machine, so it can start the local stdio server
directly, exactly like Claude Code. (ChatGPT on the web cannot do this:
it runs on OpenAI's servers and cannot reach programs on your computer
at all. If you plan in ChatGPT, use the [Import page](IMPORT.md)
instead - or do the filing from Codex.) The Codex app, the Codex CLI
and the IDE extension all share one configuration file:
`%USERPROFILE%\.codex\config.toml` on Windows, `~/.codex/config.toml`
elsewhere. A server added there is user-level, so it is available in
every project you open, not just one folder.

The recommended setup is one terminal command:

```sh
codex mcp add planvault -- bun run "C:\path\to\planvault\server\src\mcp.ts"
```

(Replace the path with the real absolute path of your clone.) Check it
landed:

```sh
codex mcp list
```

`planvault` should appear in the list as enabled.

Some versions of the Codex app also offer MCP server management under
Settings; if it is not there in yours, nothing is lost - the terminal
command above writes the same config. You can also edit `config.toml`
by hand and add:

```toml
[mcp_servers.planvault]
command = "bun"
args = ["run", "C:\\path\\to\\planvault\\server\\src\\mcp.ts"]
```

Note the doubled backslashes in the path - TOML requires them in a
regular quoted string.

After adding the server, fully close and reopen Codex, then start a
**new** thread in a local project and test with:

> Call the planvault tool named getOverview and show me exactly what it returns.

You should get your projects back as JSON (the four dummy projects on a
fresh database).

Troubleshooting, from real setups:

- **The planvault tools do not appear in a thread.** The thread was
  started before the server was added, or it is a cloud task (cloud
  tasks run on OpenAI's machines and never see local tools). Restart
  the app and start a new thread in a local project.
- **Codex cannot find `bun`.** GUI apps do not always inherit the PATH
  your terminal has, especially just after installing Bun. Remove the
  server and re-add it with Bun's full path as the command:
  `codex mcp remove planvault`, then
  `codex mcp add planvault -- "C:\Users\<name>\.bun\bin\bun.exe" run "C:\path\to\planvault\server\src\mcp.ts"`.
- **The server fails with "Cannot find module
  @modelcontextprotocol/sdk".** The installed dependencies predate the
  MCP server. Run `bun install` in the planvault folder, then restart
  Codex.

## Tools

The server exposes one tool per PlanVault action, named after the action.
The main ones:

- `getOverview` - list all projects with current stage, progress and Buy Now totals
- `getProject` - read one project's full card (stages, equipment, checklists, decisions, knowledge links, flows)
- `search` - full-text search across projects, stages, equipment, decisions and knowledge entries
- `importProject` - file a complete new project in one call (see [IMPORT.md](IMPORT.md) for the format)
- `createProject`, `updateProject`, `deleteProject`, `markExtracted`
- Stages: `createStage`, `updateStage`, `moveStage`, `deleteStage`, `setStageKbLinks`
- Checklists: `createChecklistItem`, `updateChecklistItem`, `deleteChecklistItem`
- Equipment: `createEquipment`, `updateEquipment`, `deleteEquipment`
- Decisions: `createDecision`, `updateDecision`, `deleteDecision`
- Knowledge base: `listKb`, `createKb`, `updateKb`, `deleteKb`
- Field options: `listFieldOptions`, `addFieldOption`, `deleteFieldOption`
- Flows: `createFlow`, `updateFlow`, `deleteFlow`, `addFlowStep`, `updateFlowStep`, `setFlowStepStatus`, `advanceFlow`, `resetFlow`, `moveFlowStep`, `deleteFlowStep`

Each tool's input schema is generated from the same validation schema the
web app uses, and invalid arguments come back as readable per-field error
messages. The one action not exposed is `seedDummyData`, an internal
bootstrap step the server runs itself on an empty database.
