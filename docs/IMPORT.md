# Importing projects into PlanVault

PlanVault is built for people who plan projects in AI chats. The Import
page is the door between the two: you plan in a chat, and the chat hands
back one JSON object that PlanVault files as a complete project - details,
stages, checklists, equipment, decisions, new knowledge entries and links
to existing ones - in a single step.

## How it works

1. Plan your project in any AI chat (ChatGPT, Claude, or another), as
   normal.
2. At the end of the conversation, paste the copy-paste prompt below into
   the chat. The AI answers with a single JSON object in the import format.
3. In PlanVault, open the **Import** tab, paste the JSON (or load a `.json`
   file), and press **Import project**.

The same prompt is shown on the Import page itself, with a Copy button.
Programmatically, an import is a single call to the `importProject` server
action with the JSON object as its arguments.

## The rules

- **One project per import.** The JSON object describes exactly one
  project. To file several projects, import them one at a time.
- **Only real facts.** The format has a default for almost every field, so
  anything the conversation did not cover is simply left out. Never invent
  prices, dates, suppliers, links or decisions to fill a field in.
- **Decisions are the user's.** The `decisions` list holds only decisions
  the user actually made, never suggestions an AI made that went
  unanswered.
- **Unknown fields are ignored.** Extra keys in the JSON do not break the
  import; they are dropped.
- **Imports always create a new project.** There is no merge or update
  mode; importing the same JSON twice creates two projects.

## The copy-paste prompt

Paste this into your AI chat, at the end of the planning conversation:

```text
You are helping me file one project into PlanVault, my project dashboard. Read this whole conversation and turn the project we discussed into ONE JSON object in the PlanVault import format below.

Output rules:
- Output ONLY the JSON object: no explanation, no headings, no markdown, no code fences.
- Describe ONE project only.
- Use only facts from this conversation. Never invent prices, dates, suppliers, links or decisions. If something was not discussed, leave the field out entirely - the defaults below will apply.
- Keep every text field to the facts. Do not pad with generic advice.

Project fields:
- "name" (string, required): the project name.
- "idea" (string): one or two sentences on what the project is.
- "category" (string): a short grouping word, for example "Software", "Community" or "Business".
- "audience" (string): who the project is for.
- "status" (string): the development stage, one of "idea", "research", "planning", "building", "prototype", "operational", "expansion". Default "idea".
- "operationalStatus" (string): one of "active", "on_hold", "dormant", "rejected", "archived". Default "active".
- "priority" (string): one of "low", "medium", "high", "critical". Default "medium".
- "complexity" (string): for example "Low", "Medium" or "High" - only if it came up in the conversation.
- "difficulty" (string): the same scale as complexity - only if it came up.
- "mvpTime" (string): time to a first working version, for example "2-4 weeks" - only if it came up.
- "targetDate" (string): a target date or deadline as written in the conversation, or "".
- "budget" (number or null): the total budget as a plain number, only if a budget was stated. Otherwise null.
- "why" (string): why this project is worth doing.
- "successCriteria" (string): what success looks like.
- "nextAction" (string): the single next step to take.
- "blockedBy" (string): what is blocking progress, or "".
- "risks" (string): risks and open questions, one per line, each line starting with [HIGH], [MED] or [LOW] for its severity.
- "lockedDecisions" (string): decisions that are final and should not be reopened, one per line.
- "quirks" (string): important quirks or constraints to remember, one per line.
- "notes" (string): any other useful background from the conversation.
- "currentStageIndex" (number): the 0-based index into "stages" of the stage currently being worked on. Leave it out if no stage is in progress.
- "stages" (array): the project plan, in order. Each stage is an object:
  - "title" (string, required): a short stage name.
  - "whatToDo" (string): what this stage involves.
  - "how" (string): how to do it, in plain steps.
  - "whatNotToDo" (string): mistakes to avoid in this stage.
  - "outcome" (string): what is true when this stage is done.
  - "targetDate" (string): a date for this stage, or "".
  - "durationLabel" (string): how long the stage takes, for example "2 weeks", or "".
  - "status" (string): one of "not_started", "current", "done". Default "not_started". Mark at most one stage "current".
  - "equipment" (array): things to buy or get for this stage. Each item is an object:
    - "name" (string, required): the item name.
    - "bucket" (string): one of "buy_now" (needed for the current stage), "buy_later" (needed in a later stage), "dont_buy_yet" (considered, but should not be bought). Default "buy_now".
    - "cost" (number or null): the price as a plain number, only if a price was stated. Otherwise null.
    - "actualCost" (number or null): what was actually paid, only if the item is already bought and the amount was stated. Otherwise null.
    - "note" (string): why it is needed, or a spec detail.
    - "supplier" (string): where to buy it, only if named in the conversation.
    - "link" (string): a product link, only if one was shared in the conversation.
    - "quantity" (number): how many. Default 1.
  - "checklist" (array of strings): the concrete steps of this stage, in order.
- "decisions" (array of strings): decisions the user actually made in this conversation, one per string, in the user's own meaning. Do not include suggestions the user did not accept.
- "features" (array of strings): what the finished project will have, one feature per string, todo-style. Only features actually discussed in this conversation.
- "kbIds" (array of numbers): leave this out. It only links knowledge entries that already exist in my PlanVault, and you cannot know their ids.
- "resources" (array): web resources discussed in this conversation to save on the project. Each entry has a "name", an "http://" or "https://" "url", and an optional "note". Never include local files or invent links.
- "kb" (array): NEW knowledge-base entries to create and link to this project. Reusable knowledge from this conversation belongs here - rules, prices, how-to steps and reference facts that will matter again - rather than buried in "notes". Each entry is an object:
  - "title" (string, required): a clear title for the entry.
  - "body" (string): the full content of the entry, in plain language, written so it still makes sense months later without this conversation.
  - "stageIndexes" (array of numbers): the 0-based indexes into "stages" of the stages this entry is reading for; those stages will list it in their "Read for this stage" list. Leave it out if the entry applies to the whole project.
  - "stepRefs" (array of objects): individual steps this entry is tagged onto, shown as "More info" on those step cards. Each object has "stageIndex" (the stage's 0-based index into "stages") and "stepIndex" (the step's 0-based index into that stage's "checklist"). Leave it out unless the entry belongs to specific steps.
  Only include knowledge that actually came up in this conversation. Never invent facts to fill an entry. If there is no reusable knowledge, leave "kb" out.

Length limits: "name" under 200 characters; "idea" and "nextAction" under 500 characters; dates under 20 characters; other project text fields under 2000 characters ("risks", "lockedDecisions" and "quirks" under 3000); stage titles under 200 characters and stage text under 3000 characters; equipment names under 200 characters; each checklist item under 300 characters; each decision under 1000 characters; knowledge entry titles under 200 characters and bodies under 10000 characters.

Now output the JSON object for the project in this conversation.
```

## The format in full

The import is one JSON object. Only `name` is required; every other field
has a default and can be omitted. Strings are trimmed where noted in the
server schema, and all lengths below are maximums in characters.

### Project fields

| Field | Type | Default | Max | Notes |
| --- | --- | --- | --- | --- |
| `name` | string | required | 200 | The project name. |
| `idea` | string | `""` | 500 | What the project is, in a sentence or two. |
| `category` | string | `""` | 100 | Short grouping word, e.g. "Software". |
| `audience` | string | `""` | 100 | Who the project is for. |
| `status` | enum | `"idea"` | - | Development Stage, see below. |
| `operationalStatus` | enum | `"active"` | - | Operational Status, see below. |
| `priority` | enum | `"medium"` | - | `low`, `medium`, `high`, `critical`. |
| `complexity` | string | `""` | 100 | Free text, e.g. "Medium-high". |
| `difficulty` | string | `""` | 100 | Free text, same scale as complexity. |
| `mvpTime` | string | `""` | 100 | Free text, e.g. "3-6 months". |
| `targetDate` | string | `""` | 20 | A date or deadline label. |
| `budget` | number or null | `null` | 100000000 | Total budget, plain number. |
| `why` | string | `""` | 2000 | Why the project is worth doing. |
| `successCriteria` | string | `""` | 2000 | What success looks like. |
| `nextAction` | string | `""` | 500 | The single next step. |
| `blockedBy` | string | `""` | 500 | What is blocking progress. |
| `risks` | string | `""` | 3000 | One risk per line; start each line with `[HIGH]`, `[MED]` or `[LOW]` so the project page can badge and sort it. |
| `lockedDecisions` | string | `""` | 3000 | Final decisions, one per line. |
| `quirks` | string | `""` | 3000 | Quirks and constraints, one per line. |
| `notes` | string | `""` | 5000 | Background and pointers. |
| `currentStageIndex` | number | none | - | 0-based index into `stages` marking the current stage. A stage whose own `status` is `"current"` also marks it. |
| `stages` | array | `[]` | - | Stage objects, in plan order. See below. |
| `decisions` | array of strings | `[]` | 1000 each | Decisions the user actually made. |
| `features` | array of strings | `[]` | 300 each, 200 max | Feature titles for the project's Features list, in order, all starting not done. |
| `kbIds` | array of numbers | `[]` | - | Ids of knowledge entries that already exist in this PlanVault, to link to the new project. Unknown ids are rejected with an error. |
| `kb` | array | `[]` | - | New knowledge entries to create and link to the new project. See "Knowledge entries" below. Can be combined with `kbIds`. |

### Web resources

The optional `resources` array saves HTTP/HTTPS links on the imported project. Each item has `name`, `url`, and optional `note` (up to 1000 characters). Local files cannot be imported; add them through the project's Resources tab as references (PlanVault stores the file's path and never copies the file), or with the createFileReference MCP tool from a client on the same machine.

### Enums

- `status` (Development Stage): `idea`, `research`, `planning`,
  `building`, `prototype`, `operational`, `expansion`.
- `operationalStatus` (Operational Status): `active`, `on_hold`,
  `dormant`, `rejected`, `archived`.
- `priority`: `low`, `medium`, `high`, `critical`.
- Stage `status`: `not_started`, `current`, `done`.
- Equipment `bucket`: `buy_now`, `buy_later`, `dont_buy_yet`.

### Stage objects

Each entry in `stages` is an object. Only `title` is required.

| Field | Type | Default | Max | Notes |
| --- | --- | --- | --- | --- |
| `title` | string | required | 200 | Short stage name. |
| `whatToDo` | string | `""` | 3000 | What the stage involves. |
| `how` | string | `""` | 3000 | How to do it, in plain steps. |
| `whatNotToDo` | string | `""` | 3000 | Mistakes to avoid. |
| `outcome` | string | `""` | 2000 | What is true when the stage is done. |
| `targetDate` | string | `""` | 20 | A date for this stage. |
| `durationLabel` | string | `""` | 100 | E.g. "2 weeks". |
| `status` | enum | `"not_started"` | - | `not_started`, `current`, `done`. |
| `equipment` | array | `[]` | - | Equipment objects for this stage, see below. |
| `checklist` | array of strings | `[]` | 300 each | The stage's steps, in order. All start unticked. |

### Equipment objects

Each entry in a stage's `equipment` array is an object. Only `name` is
required.

| Field | Type | Default | Max | Notes |
| --- | --- | --- | --- | --- |
| `name` | string | required | 200 | The item name. |
| `bucket` | enum | `"buy_now"` | - | `buy_now`, `buy_later`, `dont_buy_yet`. |
| `cost` | number or null | `null` | 100000000 | The price (line total for the quantity). |
| `actualCost` | number or null | `null` | 100000000 | What was actually paid, if already bought. |
| `note` | string | `""` | 1000 | Why it is needed, or a spec detail. |
| `supplier` | string | `""` | 200 | Where to buy it. |
| `link` | string | `""` | 1000 | A product link. |
| `quantity` | number | `1` | 9999 | Whole number, at least 1. |

### Knowledge entries

Each entry in the `kb` array creates a **new** knowledge-base entry and
links it to the imported project. Imports never check whether an entry
with the same title already exists: importing the same JSON twice creates
two copies of each `kb` entry (just as it creates two projects). To link
an entry that already exists instead of creating a copy, use `kbIds`.

| Field | Type | Default | Max | Notes |
| --- | --- | --- | --- | --- |
| `title` | string | required | 200 | The entry's title. |
| `body` | string | `""` | 10000 | The full content of the entry. |
| `stageIndexes` | array of numbers | `[]` | - | 0-based indexes into this import's `stages`. The entry is added to those stages' "Read for this stage" lists, on top of the project link every `kb` entry gets. An index that does not match a stage in the import is rejected with an error, before anything is created. |
| `stepRefs` | array of objects | `[]` | 50 | Each object is `{stageIndex, stepIndex}`, both 0-based: the stage in this import's `stages`, and the step in that stage's `checklist`. The entry is tagged onto those steps and shows as "More info" on their step cards. A ref that does not match a stage or step in the import is rejected with an error, before anything is created. |

### Optional bookkeeping fields

These exist for tools that file chats on a schedule; a normal import
leaves them out.

| Field | Type | Notes |
| --- | --- | --- |
| `lastExtractedAt` | string | ISO 8601 date-time of when the source chat was extracted. Defaults to the moment of import. |
| `sourceChatCount` | number or null | How many source chats were extracted into this project (0-999). |
| `chatStoredLocally` | boolean or null | Whether the extracted chat text is stored locally as an archive file. |

## Example

A complete example import (an invented project, also shown on the Import
page):

```json
{
  "name": "Community Repair Cafe",
  "idea": "A monthly volunteer event where neighbours bring broken household items and fix them together instead of throwing them away.",
  "category": "Community",
  "audience": "Local residents",
  "status": "planning",
  "operationalStatus": "active",
  "priority": "medium",
  "budget": 600,
  "nextAction": "Ask the community hall about Saturday morning availability.",
  "currentStageIndex": 1,
  "stages": [
    {
      "title": "Find a venue and fixers",
      "status": "done",
      "checklist": ["Ask the community hall about hire cost and dates", "Confirm the first event date"]
    },
    {
      "title": "Tools and the first event",
      "status": "current",
      "equipment": [
        { "name": "Basic tool kit", "bucket": "buy_now", "cost": 120, "quantity": 2 },
        { "name": "Sewing machine", "bucket": "buy_later", "cost": 250 },
        { "name": "3D printer for spare parts", "bucket": "dont_buy_yet", "cost": null }
      ],
      "checklist": ["Buy the tool kits and safety gear", "Run the event and count repaired items"]
    }
  ],
  "decisions": ["Events run on Saturday mornings, once a month"],
  "kb": [
    {
      "title": "Repair cafe ground rules",
      "body": "Visitors fix their own items with a volunteer working beside them - nobody drops an item off and leaves. Repairs that need certification (gas appliances, mains wiring) are turned away kindly, for safety.",
      "stageIndexes": [1],
      "stepRefs": [{ "stageIndex": 1, "stepIndex": 0 }]
    }
  ]
}
```

Fields not shown in a stage or equipment object take their defaults, as
in the stages above.

## Errors

If the JSON does not match the format, the import fails and nothing is
created. The Import page lists each problem with its field path (for
example `stages.0.equipment.1.cost: Expected number, received string`), so
the fix is usually a one-word change. The most common causes:

- A value from outside an enum (for example `"status": "in progress"`
  instead of `"building"`).
- A price written as text (`"cost": "$120"`) instead of a plain number
  (`"cost": 120`), or with a currency symbol or thousands separators.
- Text longer than the field maximums above.
- A `kbIds` entry that does not match an existing knowledge entry.
- A `kb` entry whose `stageIndexes` points past the end of the `stages`
  list (indexes are 0-based, so with 3 stages the usable indexes are 0, 1
  and 2).
- A `kb` entry whose `stepRefs` points at a stage that is not in the
  import, or at a step past the end of that stage's `checklist` list.
