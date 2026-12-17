import { Fragment } from "react";
import type { CompiledResult, Connection } from "@/lib/compiled";

// GitHub's own list of installed apps, for when we don't have a direct link.
const ALL_APPS = "https://github.com/settings/installations";

const GitHubLink = ({ href, children }: { href: string; children: string }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-cyan">
    {children}
  </a>
);

/** "octocat, acme and globex", each linked to its GitHub page when there is one. */
const Names = ({ items, link = false }: { items: Connection[]; link?: boolean }) => (
  <>
    {items.map((c, i) => (
      <Fragment key={c.login}>
        {i > 0 && (i === items.length - 1 ? " and " : ", ")}
        {link && c.manageUrl?.startsWith("https://github.com/") ? (
          <GitHubLink href={c.manageUrl}>{c.login}</GitHubLink>
        ) : (
          c.login
        )}
      </Fragment>
    ))}
  </>
);

/** Fine print under the recap: what happened to the app's access on GitHub. */
const RemoveAccess = ({ connections = [], autoDisconnect }: Pick<CompiledResult, "connections" | "autoDisconnect">) => {
  const removed = connections.filter((c) => c.removed);
  const waiting = connections.filter((c) => !c.removed);

  if (!autoDisconnect) {
    return (
      <p className="mt-1 text-xs text-muted-foreground">
        To disconnect, uninstall our app in your <GitHubLink href={ALL_APPS}>GitHub settings</GitHubLink>.
      </p>
    );
  }
  return (
    <p className="mt-1 text-xs text-muted-foreground">
      {removed.length > 0 && (
        <>
          We've disconnected from <Names items={removed} />.{" "}
        </>
      )}
      {waiting.length > 0 && (
        <>
          We'll disconnect from <Names items={waiting} link /> within 24 hours.{" "}
        </>
      )}
      To make another recap, just connect again.
    </p>
  );
};

export default RemoveAccess;
