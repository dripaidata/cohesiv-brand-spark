// Asks the deployed github-compiled function whether it matches this copy of the repo.
// Run after merging and redeploying:  npm run check:live
// Uses only the public key and a made-up sign-in code. It signs nobody in and saves nothing.
import { readFileSync } from "node:fs";

const env = Object.fromEntries(
  readFileSync(new URL("../.env", import.meta.url), "utf8")
    .split("\n")
    .map((l) => l.match(/^(\w+)=["']?(.*?)["']?\s*$/))
    .filter((m): m is RegExpMatchArray => !!m)
    .map((m) => [m[1], m[2]]),
);
const source = readFileSync(new URL("../supabase/functions/github-compiled/index.ts", import.meta.url), "utf8");
const expected = source.match(/^const VERSION = '(.+)'$/m)?.[1];
const key = env.VITE_SUPABASE_PUBLISHABLE_KEY;
const sites = ["https://preview--cohesiv-brand-spark.lovable.app", "https://dripaidata.com", "https://www.dripaidata.com"];

async function call(site: string, body: Record<string, unknown>) {
  const res = await fetch(`${env.VITE_SUPABASE_URL}/functions/v1/github-compiled`, {
    method: "POST",
    headers: { Origin: site, apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ redirectUri: `${site}/compiled/callback`, ...body }),
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

let failed = false;
const report = (ok: boolean, label: string, detail = "") => {
  if (!ok) failed = true;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${ok || !detail ? "" : `\n      ${detail}`}`);
};

let version: string | undefined;
for (const site of sites) {
  const r = await call(site, { action: "start", state: "live-check-0123456789" });
  version ??= r.data.version;
  report(r.status === 200 && !!r.data.authorizeUrl, `Sign-in can start from ${site}`, `Answer: ${r.status} ${r.data.error ?? ""}`);
}

report(
  !!expected && version === expected,
  "The deployed function matches the repo",
  `Repo is ${expected}, deployed is ${version ?? "an older copy with no version"}. Ask Lovable to redeploy github-compiled.`,
);

const finish = { action: "finish", code: "made-up-code", email: "live-check@example.com" };
const accounts = await call(sites[0], { ...finish, mode: "accounts" });
report(
  accounts.status === 400 && /expired/.test(accounts.data.error ?? ""),
  "A made-up sign-in code is refused by GitHub",
  `Answer: ${accounts.status} ${accounts.data.error ?? ""}`,
);
const nonsense = await call(sites[0], { ...finish, mode: "nonsense" });
report(nonsense.data.error === "Bad request", "The function understands the accounts and build steps", `Answer: ${nonsense.status} ${nonsense.data.error ?? ""}`);

process.exit(failed ? 1 : 0);
