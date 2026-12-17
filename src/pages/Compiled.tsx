import { useEffect, useState, type FormEvent } from "react";
import { z } from "zod";
import { toast } from "sonner";
import { Github } from "lucide-react";
import Navbar from "@/components/site/Navbar";
import Footer from "@/components/site/Footer";
import Seo from "@/components/site/Seo";
import { ROUTE_SEO } from "@/seo/routes";
import { inFrame, rememberEmail, setMode, signInOrigin, startCompiled } from "@/lib/compiled";
import compiledIcon from "@/assets/drip-compiled-app-icon.png.asset.json";

const emailSchema = z.string().trim().email("Please enter a valid email").max(255);

const steps = [
  { n: "01", title: "Leave your email", body: "So we can send you next year's edition." },
  { n: "02", title: "Sign in with GitHub", body: "Connect your personal account and any organizations you build in. Share only the repos you want counted." },
  { n: "03", title: "Get your story", body: "Your year in cards: rhythm, streaks, shipping speed and your builder type." },
];

const Compiled = () => {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // Start at an address sign-in accepts. Inside a frame, the button opens that address in a new tab instead.
    if (!inFrame() && signInOrigin() !== window.location.origin) window.location.replace(`${signInOrigin()}/compiled`);
  }, []);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = emailSchema.safeParse(email);
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Please check your email");
      return;
    }
    if (inFrame()) {
      // GitHub refuses to load inside an editor preview, which shows a blank screen. Use a real tab.
      window.open(`${signInOrigin()}/compiled`, "_blank", "noopener");
      toast.info("GitHub can't open inside a preview window, so we opened Compiled in a new tab.");
      return;
    }
    setBusy(true);
    try {
      rememberEmail(parsed.data);
      setMode("accounts");
      const { authorizeUrl } = await startCompiled();
      window.location.assign(authorizeUrl);
    } catch (err) {
      toast.error((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-background font-sans">
      <Seo {...ROUTE_SEO["/compiled"]} />
      <Navbar />
      <main>
        <section className="bg-navy-ink py-28 text-primary-foreground md:py-36">
          <div className="container-wide max-w-3xl">
            <div className="flex items-center gap-5">
              <img src={compiledIcon.url} alt="Repo Compiled logo" className="size-20 shrink-0 rounded-2xl object-contain md:size-24" />
              <p className="eyebrow text-cyan">Compiled</p>
            </div>
            <h1 className="display-serif mt-6 text-5xl text-balance md:text-7xl">
              Your year in code, <em className="text-cyan not-italic">compiled.</em>
            </h1>
            <p className="mt-8 max-w-2xl text-lg leading-relaxed text-primary-foreground/75">
              Connect GitHub and get a shareable recap of your year: when you build, how fast you ship, your
              longest streak and what kind of builder you are.
            </p>

            <form onSubmit={onSubmit} className="mt-10 flex max-w-xl flex-col gap-3 sm:flex-row">
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                aria-label="Email"
                className="flex-1 rounded border border-primary-foreground/20 bg-transparent px-4 py-3 text-primary-foreground placeholder:text-primary-foreground/40 focus:border-cyan focus:outline-none"
              />
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center justify-center gap-2 rounded bg-cyan px-6 py-3 font-medium text-navy-ink transition hover:bg-cyan-glow disabled:opacity-60"
              >
                <Github className="h-4 w-4" /> {busy ? "Opening GitHub..." : "Sign in with GitHub"}
              </button>
            </form>
          </div>
        </section>

        <section className="py-24 md:py-32">
          <div className="container-wide grid gap-10 md:grid-cols-3">
            {steps.map((s) => (
              <div key={s.n}>
                <p className="font-mono text-sm text-cyan">{s.n}</p>
                <h2 className="display-serif mt-3 text-3xl">{s.title}</h2>
                <p className="mt-3 text-muted-foreground">{s.body}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="border-t border-border bg-secondary/40 py-24">
          <div className="container-wide max-w-3xl">
            <p className="eyebrow text-[hsl(187_100%_27%)]">What we keep</p>
            <h2 className="display-serif mt-4 text-4xl">Read-only, and your code stays put.</h2>
            <ul className="mt-8 space-y-4 text-muted-foreground">
              <li>
                <b className="text-foreground">Read-only access</b> to the repos you choose, and nothing else.
              </li>
              <li>
                <b className="text-foreground">Why GitHub says we can read code:</b> GitHub puts commit history and code
                under one permission. We ask for it to count your commits. We never open your code files.
              </li>
              <li>
                <b className="text-foreground">We save</b> your email, your GitHub username and your recap stats.
              </li>
              <li>
                <b className="text-foreground">We never save</b> your code, repo names, commit messages or your access
                key. We cancel the key as soon as your recap is built.
              </li>
              <li>
                <b className="text-foreground">The app stays installed until you remove it.</b> We link you to the right
                GitHub page after your recap, or find it any time in your GitHub settings under Applications.
              </li>
              <li>
                <b className="text-foreground">Work repos:</b> only connect them if you're allowed to.
              </li>
            </ul>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
};

export default Compiled;
