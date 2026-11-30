// Browser-side surface of the vendored standalone space SDK.
//
// Imported as `@hatch/space-sdk/client` from the app's client code:
//
//   import { createActionClient, spaceQueryClient } from "@hatch/space-sdk/client";
//
// `createActionClient` returns a proxy that POSTs `{action, args}` as JSON
// to `./actions` (resolved against the page URL) and returns the response
// body's `data`. This is a behaviour-compatible subset of the hosted
// runtime's client: no viewer assertions, no auth refresh and no cross-tab
// invalidation, because standalone serves one local user from one server.

import { QueryClient } from "@tanstack/react-query";
import {
  createElement,
  type CSSProperties,
  type HTMLAttributes,
} from "react";
import type { input as ZodInput, output as ZodOutput, ZodType } from "zod";

/**
 * Error thrown by a {@link createActionClient} call when the server returns
 * a non-OK HTTP response. Carries the HTTP `status`, the server's error
 * `code` (when present) and any per-field validation `issues`.
 */
export class SpaceActionError extends Error {
  readonly status: number;
  readonly retryAfterMs?: number | undefined;
  readonly retrySafe: boolean;
  readonly code?: string | undefined;
  readonly issues: readonly unknown[];
  readonly detail: string;
  constructor(
    message: string,
    status: number,
    retryAfterMs?: number | undefined,
    retrySafe = false,
    code?: string | undefined,
    issues: readonly unknown[] = [],
    detail: string = message,
  ) {
    super(message);
    this.name = "SpaceActionError";
    this.status = status;
    this.retryAfterMs = retryAfterMs;
    this.retrySafe = retrySafe;
    this.code = code;
    this.issues = issues;
    this.detail = detail;
  }
}

/** HTTP statuses that are permanent client errors: retrying cannot help. */
export const PERMANENT_ACTION_STATUSES: ReadonlySet<number> = new Set([
  400, 401, 403, 404, 409, 413, 415, 422,
]);

/** Retries after the first failure for a retryable action error. */
export const MAX_ACTION_RETRIES = 3;

const RETRY_BASE_MS = 1_000;
const RETRY_CAP_MS = 30_000;

/**
 * Default retry predicate for action queries, used by
 * {@link spaceQueryClient}: retry only errors the server marked safe to
 * retry, never permanent client errors.
 */
export function shouldRetryAction(failureCount: number, error: unknown): boolean {
  if (error instanceof SpaceActionError && PERMANENT_ACTION_STATUSES.has(error.status)) {
    return false;
  }
  return (
    error instanceof SpaceActionError &&
    error.retrySafe &&
    failureCount < MAX_ACTION_RETRIES
  );
}

/** Retry delay: exponential backoff with full jitter, honoring `Retry-After` as a floor. */
export function actionRetryDelay(failureCount: number, error: unknown): number {
  const ceiling = Math.min(RETRY_CAP_MS, RETRY_BASE_MS * 2 ** failureCount);
  const floor =
    error instanceof SpaceActionError && error.retryAfterMs != null
      ? Math.min(RETRY_CAP_MS, Math.max(0, error.retryAfterMs))
      : 0;
  return floor + Math.random() * ceiling;
}

/**
 * Shared TanStack Query client for the app. Defaults are deliberately
 * conservative (no refetch on window focus, a 30s stale window, bounded
 * retries) so a local server is never hit by a retry storm.
 */
export const spaceQueryClient: QueryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: shouldRetryAction,
      retryDelay: actionRetryDelay,
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  },
});

/**
 * Request shape for an action on a typed action client, by name.
 *
 *     import { api } from "./api";
 *     import type { ApiRequest } from "@hatch/space-sdk/client";
 *     type Filter = ApiRequest<typeof api, "listArticles">;
 */
export type ApiRequest<
  C extends Record<string, (args: never) => Promise<unknown>>,
  K extends keyof C,
> = Parameters<C[K]>[0];

/**
 * Response shape for an action on a typed action client, by name.
 *
 *     import type { ApiResponse } from "@hatch/space-sdk/client";
 *     type Article = ApiResponse<typeof api, "listArticles">["articles"][number];
 */
export type ApiResponse<
  C extends Record<string, (args: never) => Promise<unknown>>,
  K extends keyof C,
> = Awaited<ReturnType<C[K]>>;

type ClientActionShape = {
  request: ZodType;
  response: ZodType;
};

export type ActionClient<A extends Record<string, ClientActionShape>> = {
  [K in keyof A]: (
    args: ZodInput<A[K]["request"]>,
  ) => Promise<ZodOutput<A[K]["response"]>>;
};

interface ClientOptions {
  /** Override the action endpoint (defaults to `./actions` resolved against `location.href`). */
  endpoint?: string;
  /** Inject a custom fetch (mostly for tests). */
  fetch?: typeof globalThis.fetch;
}

function parseRetryAfterMs(response: Response): number | undefined {
  const header = response.headers.get("retry-after");
  if (header == null) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(header);
  return Number.isNaN(date) ? undefined : Math.max(0, date - Date.now());
}

function errorText(body: unknown): string | undefined {
  if (body === null || typeof body !== "object") return undefined;
  const error = (body as { error?: unknown }).error;
  if (typeof error === "string" && error !== "") return error;
  if (error !== null && typeof error === "object") {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message !== "") return message;
  }
  return undefined;
}

function errorCode(body: unknown): string | undefined {
  if (body === null || typeof body !== "object") return undefined;
  const direct = (body as { code?: unknown }).code;
  if (typeof direct === "string") return direct;
  const error = (body as { error?: unknown }).error;
  if (error !== null && typeof error === "object") {
    const code = (error as { code?: unknown }).code;
    if (typeof code === "string") return code;
  }
  return undefined;
}

function errorIssues(body: unknown): readonly unknown[] {
  if (body === null || typeof body !== "object") return [];
  const issues = (body as { issues?: unknown }).issues;
  if (Array.isArray(issues)) return issues;
  const error = (body as { error?: unknown }).error;
  if (error !== null && typeof error === "object") {
    const nested = (error as { issues?: unknown }).issues;
    if (Array.isArray(nested)) return nested;
  }
  return [];
}

export function createActionClient<A extends Record<string, ClientActionShape>>(
  options: ClientOptions = {},
): ActionClient<A> {
  const endpoint =
    options.endpoint ??
    new URL(
      "./actions",
      typeof location !== "undefined" ? location.href : "http://localhost/",
    ).toString();
  const fetchImpl = options.fetch ?? globalThis.fetch;
  return new Proxy(
    {},
    {
      get(_target, name) {
        // Symbol keys and promise-protocol names must NOT resolve to a
        // phantom action: if `then` returned a function, `await client`
        // would fire a POST to a non-existent action named "then".
        if (typeof name !== "string") return undefined;
        if (name === "then" || name === "catch" || name === "finally") {
          return undefined;
        }
        return async (args?: unknown) => {
          const response = await fetchImpl(endpoint, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ action: name, args: args ?? {} }),
          });
          const body: unknown = await response.json().catch(() => null);
          if (!response.ok) {
            const message =
              errorText(body) ??
              `action ${name} failed with status ${response.status}`;
            throw new SpaceActionError(
              message,
              response.status,
              parseRetryAfterMs(response),
              false,
              errorCode(body),
              errorIssues(body),
              `action ${name} failed with status ${response.status}: ${JSON.stringify(body ?? null)}`,
            );
          }
          if (
            body !== null &&
            typeof body === "object" &&
            "error" in body &&
            (body as { error?: unknown }).error
          ) {
            throw new Error(
              `action ${name} error: ${String((body as { error?: unknown }).error)}`,
            );
          }
          return (body as { data?: unknown } | null)?.data;
        };
      },
    },
  ) as ActionClient<A>;
}

// ---------------------------------------------------------------------------
// SafeAreaTopScrim
// ---------------------------------------------------------------------------

export type SafeAreaTopScrimVariant = "gradient" | "blur" | "solid";

export interface SafeAreaTopScrimProps
  extends Omit<HTMLAttributes<HTMLDivElement>, "children"> {
  /** Visual treatment for the protected top inset. */
  variant?: SafeAreaTopScrimVariant;
  /** Background used to keep status-bar text readable. Defaults to `var(--bg)`. */
  backgroundColor?: CSSProperties["backgroundColor"];
  /** Stacking layer for the fixed scrim. Defaults to 40. */
  zIndex?: CSSProperties["zIndex"];
}

const TOP_SAFE_AREA_SCRIM_HEIGHT =
  "calc(var(--twsa-safe-area-inset-top, 0px) + min(2rem, var(--twsa-safe-area-inset-top, 0px)))";
const TOP_SAFE_AREA_INSET_HEIGHT = "var(--twsa-safe-area-inset-top, 0px)";
const TOP_SAFE_AREA_GRADIENT_MASK =
  "linear-gradient(to bottom, rgba(0, 0, 0, 1) 0%, rgba(0, 0, 0, 0.99) 10%, rgba(0, 0, 0, 0.96) 20%, rgba(0, 0, 0, 0.90) 30%, rgba(0, 0, 0, 0.80) 40%, rgba(0, 0, 0, 0.67) 50%, rgba(0, 0, 0, 0.52) 60%, rgba(0, 0, 0, 0.36) 70%, rgba(0, 0, 0, 0.20) 80%, rgba(0, 0, 0, 0.08) 90%, rgba(0, 0, 0, 0) 100%)";

/**
 * Fixed top safe-area protection for pages without a top-extending header.
 * It covers the device status-bar inset and, for the default gradient, adds
 * a small fade whose height collapses to zero on desktop.
 */
export function SafeAreaTopScrim({
  variant = "gradient",
  backgroundColor,
  zIndex = 40,
  className,
  style,
  ...props
}: SafeAreaTopScrimProps) {
  const resolvedBackgroundColor =
    backgroundColor ?? style?.backgroundColor ?? "var(--bg)";
  const managedStyle: CSSProperties = {
    ...style,
    position: "fixed",
    top: 0,
    left: 0,
    right: 0,
    zIndex,
    pointerEvents: "none",
    height:
      variant === "gradient"
        ? TOP_SAFE_AREA_SCRIM_HEIGHT
        : TOP_SAFE_AREA_INSET_HEIGHT,
    backgroundColor: resolvedBackgroundColor,
  };
  if (variant === "gradient") {
    managedStyle.maskImage = TOP_SAFE_AREA_GRADIENT_MASK;
    managedStyle.WebkitMaskImage = TOP_SAFE_AREA_GRADIENT_MASK;
  } else if (variant === "blur") {
    managedStyle.backdropFilter = style?.backdropFilter ?? "blur(12px)";
    managedStyle.WebkitBackdropFilter =
      style?.WebkitBackdropFilter ?? "blur(12px)";
  }
  return createElement("div", {
    ...props,
    "aria-hidden": props["aria-hidden"] ?? true,
    className,
    style: managedStyle,
  });
}
