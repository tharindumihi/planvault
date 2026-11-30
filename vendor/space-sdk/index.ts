// Server-side surface of the vendored standalone space SDK.
//
// Imported as `@hatch/space-sdk` from `server/src/actions.ts`:
//
//   import { defineAction, z, type ActionsModule } from "@hatch/space-sdk";
//
//   export const Actions = {
//     listEntries: defineAction({
//       request: z.object({ limit: z.number() }),
//       response: z.object({ entries: z.array(z.string()) }),
//       async handler(ctx, args) { ... },
//     }),
//   } satisfies ActionsModule;
//
// This is a behaviour-compatible subset of the hosted runtime's SDK: an
// action is a branded record of its zod request/response schemas plus its
// handler, and the standalone server (server/src/standalone.ts) builds its
// dispatch table by scanning the Actions module for the brand. The browser
// counterpart lives at `@hatch/space-sdk/client`.

import { z } from "zod";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";

export { z };

/** A loose JSON value, used for streaming frames and wire payloads. */
export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

/**
 * Typed Drizzle DB surface handed to action handlers. Standalone runs on
 * `drizzle-orm/bun-sqlite` over a local SQLite file; the schema TYPE flows
 * from the call site (`ctx.db<typeof schema>()`) into Drizzle's query types.
 */
export type SpaceDb<
  TSchema extends Record<string, unknown> = Record<string, never>,
> = BunSQLiteDatabase<TSchema> & {
  /**
   * Run a list of Drizzle statements as one unit and resolve with their
   * results, in order. The bun-sqlite driver has no batch of its own, so
   * the standalone server supplies it (statements run sequentially inside
   * one SQLite transaction on the same connection).
   */
  batch(items: readonly unknown[]): Promise<unknown[]>;
};

/** Per-invocation typed DB accessor. */
export type SpaceDbAccessor = <
  TSchema extends Record<string, unknown> = Record<string, never>,
>() => SpaceDb<TSchema>;

/** Per-invocation context passed to every action handler. */
export interface Ctx {
  readonly db: SpaceDbAccessor;
  readonly slug: string;
  readonly invocationId: string;
  readonly spaceDir: string;
  /** Emit a streaming frame. No-op on non-streaming actions. */
  emit(data: JsonValue): void;
  /**
   * Signal open clients to refetch their query data. Standalone serves a
   * single local user, so this is a no-op kept for contract compatibility:
   * the client refetches through its own mutation lifecycle instead.
   */
  invalidateQueries(): void;
}

/**
 * Versioned brand identifying a value as an action definition produced by
 * `defineAction(...)`. A stable string (not a Symbol) so independently
 * bundled copies of this module recognise each other's actions.
 */
export const ACTION_BRAND = "@hatch/space-sdk/action/v1" as const;

export interface ActionDefinition<
  Req extends z.ZodType = z.ZodType,
  Res extends z.ZodType = z.ZodType,
> {
  readonly __brand: typeof ACTION_BRAND;
  readonly request: Req;
  readonly response: Res;
  readonly description?: string;
  readonly handler: (
    ctx: Ctx,
    args: z.infer<Req>,
  ) => Promise<z.infer<Res>>;
}

/** Runtime check used by the server to filter module exports. */
export function isAction(value: unknown): value is ActionDefinition {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { __brand?: unknown }).__brand === ACTION_BRAND
  );
}

/**
 * Define a single action. The schemas drive both runtime validation (in
 * the standalone server) and static typing (on the client via
 * `createActionClient`).
 */
export function defineAction<Req extends z.ZodType, Res extends z.ZodType>(spec: {
  request: Req;
  response: Res;
  /** One sentence telling the user's agent what the action does. */
  description?: string;
  handler: (ctx: Ctx, args: z.infer<Req>) => Promise<z.infer<Res>>;
}): ActionDefinition<Req, Res> {
  return {
    __brand: ACTION_BRAND,
    request: spec.request,
    response: spec.response,
    description: spec.description,
    handler: spec.handler,
  };
}

/**
 * The shape every `actions.ts` must satisfy. Use as
 * `} satisfies ActionsModule;` to flag stray non-action values without
 * widening the inferred type.
 */
export type ActionsModule = Record<
  string,
  Omit<ActionDefinition, "handler"> & {
    handler: (ctx: Ctx, args: never) => Promise<unknown>;
  }
>;

/** Extract the request payload type for a given action. */
export type ActionRequest<A extends { request: z.ZodType }> = z.infer<
  A["request"]
>;

/** Extract the response payload type for a given action. */
export type ActionResponse<A extends { response: z.ZodType }> = z.infer<
  A["response"]
>;
