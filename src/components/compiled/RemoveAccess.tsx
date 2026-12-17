import { ExternalLink } from "lucide-react";
import type { Connection } from "@/lib/compiled";

// GitHub's own list of installed apps, for when we don't have a direct link.
const ALL_APPS = "https://github.com/settings/installations";

const safeLink = (url: string | null) => (url?.startsWith("https://github.com/") ? url : ALL_APPS);

/** Shown after the recap: the app stays installed on GitHub until the person uninstalls it there. */
const RemoveAccess = ({ connections = [] }: { connections?: Connection[] }) => {
  const links = connections.length
    ? connections.map((c) => ({ key: c.login, label: `Remove from ${c.login}`, href: safeLink(c.manageUrl) }))
    : [{ key: "all", label: "Open GitHub settings", href: ALL_APPS }];
  const hasOrg = connections.some((c) => c.type === "organization");

  return (
    <section className="container-wide mt-12">
      <div className="rounded border border-border p-6">
        <h2 className="display-serif text-3xl">All done? Remove our access.</h2>
        <p className="mt-3 max-w-2xl text-muted-foreground">
          The app stays installed on GitHub until you remove it. Your cards are made, so it's no longer needed. Each
          link opens GitHub in a new tab. Scroll down and press Uninstall.
        </p>
        <div className="mt-5 flex flex-wrap gap-2">
          {links.map((l) => (
            <a
              key={l.key}
              href={l.href}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded border border-border px-4 py-2 text-sm font-medium transition hover:border-cyan"
            >
              {l.label} <ExternalLink className="h-4 w-4" aria-hidden />
            </a>
          ))}
        </div>
        {hasOrg && (
          <p className="mt-4 text-xs text-muted-foreground">
            Removing it from an organization removes it for everyone there, and an owner may need to do it.
          </p>
        )}
      </div>
    </section>
  );
};

export default RemoveAccess;
