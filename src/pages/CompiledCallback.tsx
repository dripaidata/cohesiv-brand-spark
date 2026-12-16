import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import Navbar from "@/components/site/Navbar";
import Footer from "@/components/site/Footer";
import Seo from "@/components/site/Seo";
import CompiledStory from "@/components/compiled/CompiledStory";
import RepoPicker from "@/components/compiled/RepoPicker";
import { ROUTE_SEO } from "@/seo/routes";
import {
  checkState,
  currentMode,
  finishCompiled,
  listAccounts,
  rememberedEmail,
  savePicked,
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

  const buildRecap = async (repos: string[]) => {
    try {
      savePicked(repos);
      setMode("build");
      setPhase("loading");
      const { authorizeUrl } = await startCompiled();
      window.location.assign(authorizeUrl);
    } catch {
      setMessage("We couldn't reach GitHub. Please try again.");
      setPhase("error");
    }
  };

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
          <RepoPicker accounts={connected.accounts} onAddAccount={pickRepos} onBuild={buildRecap} />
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
