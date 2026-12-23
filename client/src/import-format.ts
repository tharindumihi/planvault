// The PlanVault import format, shared by the Import page.
//
// IMPORT_PROMPT is the copy-paste prompt a user gives any AI chat at the
// end of a planning conversation: the AI answers with one JSON object in
// the exact shape the server's `importProject` action accepts (see
// server/src/actions.ts), and the user pastes that JSON into the Import
// page. The same text is published verbatim in docs/IMPORT.md - keep the
// two in sync.
//
// EXAMPLE_IMPORT is a small, complete, invented project in the format,
// shown on the Import page so users (and AIs) can copy the shape. It is
// not one of the seeded sample projects and not a real project.

export const IMPORT_PROMPT = `You are helping me file one project into PlanVault, my project dashboard. Read this whole conversation and turn the project we discussed into ONE JSON object in the PlanVault import format below.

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

Now output the JSON object for the project in this conversation.`;

export const EXAMPLE_IMPORT = {
  name: "Community Repair Cafe",
  idea: "A monthly volunteer event where neighbours bring broken household items and fix them together instead of throwing them away.",
  category: "Community",
  audience: "Local residents",
  status: "planning",
  operationalStatus: "active",
  priority: "medium",
  complexity: "Low",
  difficulty: "Medium",
  mvpTime: "3-4 weeks",
  targetDate: "",
  budget: 600,
  why: "Keeps repairable items out of landfill and gives neighbours a regular reason to meet and learn from each other.",
  successCriteria:
    "The first event runs with at least 5 volunteer fixers and 20 items brought in, and half of the items leave repaired.",
  nextAction: "Ask the community hall about Saturday morning availability.",
  blockedBy: "",
  risks:
    "[MED] The hall may charge for weekend hire, which eats into the tool budget\n[LOW] Electrical repairs need a qualified volunteer to sign off for safety",
  lockedDecisions: "",
  quirks: "",
  notes:
    "Modelled on the repair cafe format: visitors fix their items with the volunteers, nobody drops items off, and coffee is served while people wait.",
  currentStageIndex: 1,
  stages: [
    {
      title: "Find a venue and fixers",
      whatToDo:
        "Secure a hall for one Saturday morning a month and recruit the first volunteer fixers.",
      how: "Ask the community hall first, then the library. Post in the neighbourhood group asking for people who can repair bikes, clothing, small appliances and furniture.",
      whatNotToDo:
        "Do not promise a drop-off repair service - visitors fix items with the volunteers, not instead of them.",
      outcome: "A venue is booked and at least 5 fixers have signed up.",
      targetDate: "",
      durationLabel: "2 weeks",
      status: "done",
      equipment: [],
      checklist: [
        "Ask the community hall about hire cost and dates",
        "Post the fixer call-out in the neighbourhood group",
        "Confirm the first event date",
      ],
    },
    {
      title: "Tools and the first event",
      whatToDo:
        "Buy the shared tools, set up repair tables by skill area and run the first event.",
      how: "Two tables for tools, one sewing corner, one welcome desk with the sign-in sheet and donation jar. Fixers wear name badges showing what they can repair.",
      whatNotToDo:
        "Do not take on repairs that need certification, like gas appliances - turn those away kindly.",
      outcome: "The first event has run and the repair tally is posted in the group.",
      targetDate: "",
      durationLabel: "2 weeks",
      status: "current",
      equipment: [
        {
          name: "Basic tool kit (screwdriver, pliers and wrench set)",
          bucket: "buy_now",
          cost: 120,
          actualCost: null,
          note: "One shared kit per repair table",
          supplier: "",
          link: "",
          quantity: 2,
        },
        {
          name: "Sewing machine",
          bucket: "buy_later",
          cost: 250,
          actualCost: null,
          note: "Only once the clothing table proves popular at the first events",
          supplier: "",
          link: "",
          quantity: 1,
        },
        {
          name: "3D printer for spare parts",
          bucket: "dont_buy_yet",
          cost: null,
          actualCost: null,
          note: "Interesting later, but too costly and slow for the first events",
          supplier: "",
          link: "",
          quantity: 1,
        },
      ],
      checklist: [
        "Buy the tool kits and safety gear",
        "Print sign-in sheets and fixer badges",
        "Announce the first event in the neighbourhood group",
        "Run the event and count repaired items",
      ],
    },
    {
      title: "Monthly rhythm",
      whatToDo:
        "Turn the event into a monthly fixture with a simple rota and a small stock of common spare parts.",
      how: "Agree the dates for the next six months with the hall, set up a fixer rota, and track which spare parts get used most.",
      whatNotToDo: "Do not expand to a second venue before the first one runs smoothly.",
      outcome: "Six monthly dates are booked and the rota covers every skill area.",
      targetDate: "",
      durationLabel: "Ongoing",
      status: "not_started",
      equipment: [],
      checklist: [
        "Book six monthly dates with the hall",
        "Set up the fixer rota",
        "Review the first event tally and adjust",
      ],
    },
  ],
  decisions: [
    "Events run on Saturday mornings, once a month",
    "Repairs are free - a donation jar covers coffee and consumables",
  ],
  features: [
    "Monthly Saturday repair events",
    "Tool library members can borrow from",
    "Tally sheet counting every item brought in",
  ],
  kb: [
    {
      title: "Repair cafe ground rules",
      body: "Visitors fix their own items with a volunteer working beside them - nobody drops an item off and leaves. Repairs that need certification (gas appliances, mains wiring) are turned away kindly, for safety. Every item is counted on the tally sheet, repaired or not, before the visitor leaves.",
      stageIndexes: [1],
      stepRefs: [{ stageIndex: 1, stepIndex: 0 }],
    },
  ],
};

export const EXAMPLE_IMPORT_JSON = JSON.stringify(EXAMPLE_IMPORT, null, 2);
