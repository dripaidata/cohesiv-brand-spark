import { useMemo, useState } from "react";
import { ChevronDown, Lock, Search } from "lucide-react";
import type { ConnectedAccount } from "@/lib/compiled";

const recapYear = () => {
  const now = new Date();
  return now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
};

const PREVIEW_ROWS = 8;

/** Lets people tick which repos count, across every account they connected. */
const RepoPicker = ({
  accounts,
  onAddAccount,
  onBuild,
}: {
  accounts: ConnectedAccount[];
  onAddAccount: () => void;
  onBuild: (repos: string[]) => void;
}) => {
  const year = recapYear();
  const yearStart = `${year}-01-01`;
  const [picked, setPicked] = useState<Set<string>>(
    () => new Set(accounts.flatMap((a) => a.repos.map((r) => r.fullName))),
  );
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const q = query.trim().toLowerCase();
  const visible = useMemo(
    () =>
      accounts.map((a) => ({
        ...a,
        shown: q ? a.repos.filter((r) => r.fullName.toLowerCase().includes(q)) : a.repos,
      })),
    [accounts, q],
  );

  const toggle = (name: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });

  const setAccount = (a: ConnectedAccount, on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev);
      for (const r of a.repos) {
        if (on) next.add(r.fullName);
        else next.delete(r.fullName);
      }
      return next;
    });

  const totalRepos = accounts.reduce((n, a) => n + a.repos.length, 0);

  return (
    <div className="container-wide max-w-2xl">
      <p className="eyebrow text-[hsl(187_100%_27%)]">Step 2 of 3</p>
      <h1 className="display-serif mt-4 text-5xl">Pick what counts</h1>
      <p className="mt-4 text-muted-foreground">
        Everything you connected is ticked. Untick anything you want left out. Only commits you wrote and pull requests
        you opened are counted.
      </p>

      {totalRepos > 0 && (
        <label className="mt-8 flex items-center gap-2 rounded border border-border px-3 py-2">
          <Search className="size-4 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a repo"
            className="w-full bg-transparent text-sm outline-none"
          />
        </label>
      )}

      <div className="mt-4 space-y-4">
        {accounts.length === 0 && (
          <p className="rounded border border-border p-4 text-sm text-muted-foreground">No accounts connected yet.</p>
        )}
        {visible.map((a) => {
          const count = a.repos.filter((r) => picked.has(r.fullName)).length;
          const all = count === a.repos.length && a.repos.length > 0;
          const open = expanded.has(a.login) || !!q;
          const rows = open ? a.shown : a.shown.slice(0, PREVIEW_ROWS);
          return (
            <section key={a.login} className="rounded border border-border">
              <header className="flex items-center gap-3 border-b border-border p-4">
                {a.avatarUrl ? (
                  <img src={a.avatarUrl} alt="" className="h-8 w-8 rounded" />
                ) : (
                  <div className="h-8 w-8 rounded bg-cyan-soft" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{a.login}</p>
                  <p className="text-xs text-muted-foreground">
                    {a.type === "organization" ? "Organization" : "Personal"} · {count} of {a.repos.length} picked
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAccount(a, !all)}
                  className="text-sm font-medium text-[hsl(187_100%_27%)] hover:text-cyan"
                >
                  {all ? "Clear all" : "Pick all"}
                </button>
              </header>
              <ul className="divide-y divide-border">
                {rows.map((r) => {
                  const quiet = !r.pushedAt || r.pushedAt < yearStart;
                  return (
                    <li key={r.fullName}>
                      <label className="flex cursor-pointer items-center gap-3 px-4 py-2.5 hover:bg-cyan-soft/20">
                        <input
                          type="checkbox"
                          checked={picked.has(r.fullName)}
                          onChange={() => toggle(r.fullName)}
                          className="size-4 accent-[hsl(187_100%_27%)]"
                        />
                        <span className="min-w-0 flex-1 truncate text-sm">{r.name}</span>
                        {r.private && <Lock className="size-3.5 text-muted-foreground" aria-label="Private" />}
                        {quiet && <span className="text-xs text-muted-foreground">No pushes in {year}</span>}
                      </label>
                    </li>
                  );
                })}
                {a.shown.length === 0 && <li className="px-4 py-2.5 text-sm text-muted-foreground">No matches.</li>}
              </ul>
              {!q && a.shown.length > PREVIEW_ROWS && (
                <button
                  type="button"
                  onClick={() =>
                    setExpanded((prev) => {
                      const next = new Set(prev);
                      if (next.has(a.login)) next.delete(a.login);
                      else next.add(a.login);
                      return next;
                    })
                  }
                  className="flex w-full items-center justify-center gap-1 border-t border-border py-2 text-sm text-muted-foreground hover:text-cyan"
                >
                  {open ? "Show fewer" : `Show all ${a.shown.length}`}
                  <ChevronDown className={`size-4 transition-transform ${open ? "rotate-180" : ""}`} />
                </button>
              )}
              {!a.allRepos && (
                <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
                  Only the repos you picked on GitHub show here. To count more, add this account again and pick them
                  there.
                </p>
              )}
            </section>
          );
        })}
      </div>

      <div className="mt-8 flex flex-col gap-3 sm:flex-row">
        <button
          type="button"
          onClick={onAddAccount}
          className="rounded border border-border px-6 py-3 font-medium transition hover:border-cyan hover:text-cyan"
        >
          {accounts.length === 0 ? "Connect an account" : "Add another account"}
        </button>
        <button
          type="button"
          onClick={() => onBuild([...picked])}
          disabled={picked.size === 0}
          className="rounded bg-cyan px-6 py-3 font-medium text-navy-ink transition hover:bg-cyan-glow disabled:cursor-not-allowed disabled:opacity-50"
        >
          Build my recap{picked.size > 0 ? ` from ${picked.size} ${picked.size === 1 ? "repo" : "repos"}` : ""}
        </button>
      </div>
      <p className="mt-6 text-xs text-muted-foreground">
        GitHub connects one account at a time: your personal account and each organization. When you add one, choose
        "Only select repositories" and pick just the ones you want counted. Only connect work repos if you're allowed
        to. Some organizations need an owner to approve first. We disconnect once your recap is made.
      </p>
    </div>
  );
};

export default RepoPicker;
