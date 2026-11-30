# vendor/space-sdk

This package is a small, self-contained implementation of the action/RPC layer PlanVault was originally built against. It provides:

- `defineAction`-style server actions with zod request and response schemas
- a typed client that POSTs `{action, args}` to the server and returns the typed result
- a `fields` macro that derives form field metadata from the action schemas at build time
- the client build helper used by `client/build.mjs`

PlanVault began inside a hosted artifact runtime whose SDK provided that layer. When the app was made standalone, the used subset was re-implemented here under the same package name (`@hatch/space-sdk`) and the same import paths, so the app code did not have to change.

It is maintained as part of PlanVault, in this repo. The client build deliberately resolves these imports to this folder (see `client/build.mjs`), not to any installed copy under `node_modules`.
