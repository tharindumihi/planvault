import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { SectionTitle, inputCls, money } from "./ui";

const VIEW_OPTIONS = [
  { value: "compact", label: "Compact" },
  { value: "list", label: "List view" },
  { value: "board", label: "Board by stage" },
] as const;

/** Settings page: the app's global settings, one section each -
 *  display currency and the default home view so far. Changes save
 *  instantly. App watches the same settings query and applies both:
 *  the currency feeds the shared money() formatter, and the default
 *  view decides which mode the Projects page opens in. */
export function SettingsView() {
  const queryClient = useQueryClient();
  const settings = useQuery({
    queryKey: ["settings"],
    queryFn: () => api.getSettings({}),
  });
  const update = useMutation({
    mutationFn: (input: { key: "currency" | "defaultView"; value: string }) =>
      api.updateSetting(input),
    onSuccess: () =>
      void queryClient.invalidateQueries({ queryKey: ["settings"] }),
  });
  const data = settings.data;
  return (
    <section>
      <SectionTitle level={1}>Settings</SectionTitle>
      <p className="mt-1 text-sm text-[var(--dim)]">
        Global settings for the whole app. They save as you change them.
      </p>
      <div className="mt-5 max-w-xl rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
        <h2 className="text-sm font-bold text-[var(--text)]">Currency</h2>
        <p className="mt-1 text-sm text-[var(--dim)]">
          The symbol shown in front of every amount - equipment prices,
          totals and budgets. Display only: your stored amounts are never
          converted.
        </p>
        <label className="mt-4 block">
          <span className="mb-1 block text-xs font-semibold text-[var(--dim)]">
            Currency
          </span>
          <select
            className={inputCls}
            value={data?.currency ?? "LKR"}
            disabled={!data || update.isPending}
            onChange={(e) =>
              update.mutate({ key: "currency", value: e.target.value })
            }
          >
            {(data?.currencies ?? []).map((c) => (
              <option key={c.code} value={c.code}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <p className="mt-3 text-sm text-[var(--dim)]">
          Preview:{" "}
          <span className="font-bold text-[var(--text)]">{money(150000)}</span>
        </p>
      </div>
      <div className="mt-4 max-w-xl rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
        <h2 className="text-sm font-bold text-[var(--text)]">Default view</h2>
        <p className="mt-1 text-sm text-[var(--dim)]">
          The view the Projects page opens in. The toggle on the Projects
          page still switches the view for the session - a reload returns
          to this default.
        </p>
        <div className="mt-4">
          <span
            className="inline-flex gap-1 rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5"
            role="group"
            aria-label="Default view"
          >
            {VIEW_OPTIONS.map((o) => {
              const active = (data?.defaultView ?? "compact") === o.value;
              return (
                <button
                  key={o.value}
                  type="button"
                  aria-pressed={active}
                  disabled={!data || update.isPending}
                  className={`hq-compact rounded-full px-3.5 py-1 text-[13px] font-semibold whitespace-nowrap disabled:opacity-50 ${active ? "bg-[var(--text)] text-[var(--bg)]" : "text-[var(--dim)]"}`}
                  onClick={() =>
                    update.mutate({ key: "defaultView", value: o.value })
                  }
                >
                  {o.label}
                </button>
              );
            })}
          </span>
        </div>
      </div>
      {update.isError && (
        <p className="mt-3 text-sm text-[var(--danger)]">
          Could not save the setting. Try again.
        </p>
      )}
    </section>
  );
}
