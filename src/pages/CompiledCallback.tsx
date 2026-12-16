import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import Navbar from "@/components/site/Navbar";
import Footer from "@/components/site/Footer";
import Seo from "@/components/site/Seo";
import CompiledStory from "@/components/compiled/CompiledStory";
import { ROUTE_SEO } from "@/seo/routes";
import {
  checkState,
  currentMode,
  finishCompiled,
  listAccounts,
  rememberedEmail,
  setMode,
  startCompiled,
  type AccountsResult,
  type CompiledResult,
} from "@/lib/compiled";

const LOADING_LINES = [
  "Counting your commits...",
  "Finding your peak hour...",
  "Measuring your longest streak...",
  "Timing your merges...",
  "Picking your builder type...",
];

type Phase = "loading" | "accounts" | "done" | "install" | "error";

const CompiledCallback = () => {
  const [phase, setPhase] = useState<Phase>("loading");
  const [result, setResult] = useState<CompiledResult | null>(null);
  const [connected, setConnected] = useState<AccountsResult | null>(null);
  const [mode] = useState(currentMode);
  const [message, setMessage] = useState("");
  const [line, setLine] = useState(0);
  const ran = useRef(false);

  useEffect(() => {
    const t = setInterval(() => setLine((l) => (l + 1) % LOADING_LINES.length), 2200);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;

    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    const state = params.get("state");
    const fromInstall = !!params.get("installation_id") || !!params.get("setup_action");
    // Drop the one-time code from the address bar.
    window.history.replaceState(null, "", "/compiled/callback");

    const email = rememberedEmail();
    if (!code || !email || !checkState(state, fromInstall)) {
      setMessage("This sign-in link has expired. Please start again.");
      setPhase("error");
      return;
    }

    if (currentMode() === "accounts") {
      listAccounts(code, email)
        .then((r) => {
          setConnected(r);
          setPhase("accounts");
        })
        .catch((err: Error) => {
          setMessage(err.message || "Something went wrong. Please try again.");
          setPhase("error");
        });
      return;
    }

    finishCompiled(code, email)
      .then((r) => {
        setResult(r);
        setPhase(r.needsInstall ? "install" : "done");
      })
      .catch((err: Error) => {
        setMessage(err.message || "Something went wrong. Please try again.");
        setPhase("error");
      });
  }, []);

  const pickRepos = async () => {
    try {
      setMode("accounts");
      const { installUrl } = await startCompiled();
      window.location.assign(installUrl);
    } catch {
      setMessage("We couldn't reach GitHub. Please try again.");
      setPhase("error");
    }
  };

  const buildRecap = async () => {
    try {
      setMode("build");
      setPhase("loading");
      const { authorizeUrl } = await startCompiled();
      window.location.assign(authorizeUrl);
    } catch {
      setMessage("We couldn't reach GitHub. Please try again.");
      setPhase("error");
    }
  };

  const totalRepos = connected?.accounts.reduce((n, a) => n + a.repoCount, 0) ?? 0;

  return (
    <div className="min-h-screen bg-background font-sans">
      <Seo {...ROUTE_SEO["/compiled/callback"]} />
      <Navbar />
      <main className="py-20 md:py-28">
        {phase === "loading" && mode === "accounts" && (
          <div className="container-wide max-w-xl text-center">
            <div className="mx-auto h-12 w-12 animate-spin rounded-full border-2 border-cyan-soft border-t-cyan" />
            <p className="display-serif mt-8 text-4xl">Checking your connected accounts...</p>
          </div>
        )}

        {phase === "accounts" && connected && (
          <div className="container-wide max-w-xl">
            <p className="eyebrow text-[hsl(187_100%_27%)]">Step 2 of 3</p>
            <h1 className="display-serif mt-4 text-5xl">Connect every account you build in</h1>
            <p className="mt-4 text-muted-foreground">
              GitHub connects one account at a time: your personal account and each organization. Add as many as you
              like, then build your recap. Only commits you authored and pull requests you opened are counted.
            </p>

            <ul className="mt-8 divide-y divide-border rounded border border-border">
              {connected.accounts.length === 0 && (
                <li className="p-4 text-sm text-muted-foreground">No accounts connected yet.</li>
              )}
              {connected.accounts.map((a) => (
                <li key={a.login} className="flex items-center gap-3 p-4">
                  {a.avatarUrl ? (
                    <img src={a.avatarUrl} alt="" className="h-8 w-8 rounded" />
                  ) : (
                    <div className="h-8 w-8 rounded bg-cyan-soft" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{a.login}</p>
                    <p className="text-xs text-muted-foreground">
                      {a.type === "organization" ? "Organization" : "Personal"} · {a.repoCount}{" "}
                      {a.repoCount === 1 ? "repo" : "repos"}
                    </p>
                  </div>
                </li>
              ))}
            </ul>

            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <button
                onClick={pickRepos}
                className="rounded border border-border px-6 py-3 font-medium transition hover:border-cyan hover:text-cyan"
              >
                {connected.accounts.length === 0 ? "Connect an account" : "Add another account"}
              </button>
              <button
                onClick={buildRecap}
                disabled={totalRepos === 0}
                className="rounded bg-cyan px-6 py-3 font-medium text-navy-ink transition hover:bg-cyan-glow disabled:cursor-not-allowed disabled:opacity-50"
              >
                Build my recap
              </button>
            </div>
            <p className="mt-6 text-xs text-muted-foreground">
              To change which repos count in an account, choose Add another account and pick that account again.
              In an organization you don't own, GitHub sends the owner a request to approve first.
            </p>
          </div>
        )}

        {phase === "loading" && mode === "build" && (
          <div className="container-wide max-w-xl text-center">
            <div className="mx-auto h-12 w-12 animate-spin rounded-full border-2 border-cyan-soft border-t-cyan" />
            <p className="display-serif mt-8 text-4xl">{LOADING_LINES[line]}</p>
            <p className="mt-4 text-muted-foreground">Big years can take a minute.</p>
          </div>
        )}

        {phase === "done" && result?.stats && <CompiledStory data={result} />}

        {phase === "install" && (
          <div className="container-wide max-w-xl text-center">
            <h1 className="display-serif text-5xl">Pick the repos to count</h1>
            <p className="mt-4 text-muted-foreground">
              You're signed in, but haven't chosen any repos yet. Choose them on GitHub and you'll come right back here.
            </p>
            <button
              onClick={pickRepos}
              className="mt-8 rounded bg-cyan px-6 py-3 font-medium text-navy-ink transition hover:bg-cyan-glow"
            >
              Choose repos on GitHub
            </button>
          </div>
        )}

        {phase === "error" && (
          <div className="container-wide max-w-xl text-center">
            <h1 className="display-serif text-5xl">That didn't work</h1>
            <p className="mt-4 text-muted-foreground">{message}</p>
            <Link
              to="/compiled"
              className="mt-8 inline-block rounded bg-cyan px-6 py-3 font-medium text-navy-ink transition hover:bg-cyan-glow"
            >
              Start again
            </Link>
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
};

export default CompiledCallback;
