import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { ArrowRight, X } from "lucide-react";

const DISMISS_KEY = "drip-compiled-banner-dismissed";

/** Announcement for 2026 Repo Compiled. Slides down under the nav; closing it hides it for this browser session. */
const CompiledBanner = () => {
  const { pathname } = useLocation();
  const [dismissed, setDismissed] = useState(() => {
    try {
      return sessionStorage.getItem(DISMISS_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => setShown(true), 400);
    return () => window.clearTimeout(t);
  }, []);

  if (dismissed || pathname.startsWith("/compiled")) return null;

  const close = () => {
    try {
      sessionStorage.setItem(DISMISS_KEY, "1");
    } catch {
      /* private mode: just hide it for now */
    }
    setDismissed(true);
  };

  return (
    <div
      className={`grid transition-[grid-template-rows] duration-500 ease-out ${shown ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}
    >
      <div className="overflow-hidden">
        <div className="border-t border-navy-ink bg-navy-ink text-primary-foreground">
          <div className="container-wide flex items-center justify-between gap-4 py-2.5">
            <Link to="/compiled" className="group flex min-w-0 items-center gap-3 text-sm">
              <span className="eyebrow shrink-0 text-cyan">New</span>
              <span className="truncate">
                <span className="font-medium">2026 Repo Compiled.</span>{" "}
                <span className="hidden text-primary-foreground/70 sm:inline">Your year in code, built from your GitHub.</span>
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 font-medium text-cyan">
                Get yours <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
              </span>
            </Link>
            <button
              type="button"
              aria-label="Close announcement"
              onClick={close}
              className="shrink-0 rounded-sm p-1 text-primary-foreground/70 transition-colors hover:text-cyan"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CompiledBanner;
