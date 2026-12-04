import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { SectionTitle, inputCls, money } from "./ui";

/** Settings page: the app's global settings, one section each. First
 *  setting: the display currency. Changing it saves instantly, and
 *  every amount in the app re-formats - App watches the same settings
 *  query and feeds the shared money() formatter. */
export function SettingsView() {
  const queryClient = useQueryClient();
  const settings = useQuery({
    queryKey: ["settings"],
    queryFn: () => api.getSettings({}),
  });
  const update = useMutation({
    mutationFn: (code: string) =>
      api.updateSetting({ key: "currency", value: code }),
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
            onChange={(e) => update.mutate(e.target.value)}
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
        {update.isError && (
          <p className="mt-2 text-sm text-[var(--danger)]">
            Could not save the currency. Try again.
          </p>
        )}
      </div>
    </section>
  );
}
