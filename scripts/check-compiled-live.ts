// Asks the deployed Compiled functions whether they match this copy of the repo.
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

// Disconnecting. "check" only reads: it uninstalls nothing.
const ties = await call(sites[0], { action: "check" });
report(
  ties.data.canDisconnect === true,
  "The app can disconnect itself from GitHub accounts",
  "Check the GITHUB_APP_PRIVATE_KEY secret in Lovable. It should hold the whole .pem file.",
);
report(
  ties.data.canDisconnect === true && ties.data.overdue === false,
  "No account has stayed connected for more than 24 hours",
  "The hourly compiled-disconnect-sweep job may not be running. Right after the first release, allow it an hour.",
);

// LinkedIn sharing. Its secret can't be checked here: LinkedIn rejects a made-up code before it looks at the secret.
const liSource = readFileSync(new URL("../supabase/functions/linkedin-share/index.ts", import.meta.url), "utf8");
const liExpected = liSource.match(/^const VERSION = '(.+)'$/m)?.[1];
for (const site of sites) {
  const res = await fetch(`${env.VITE_SUPABASE_URL}/functions/v1/linkedin-share`, {
    method: "POST",
    headers: { Origin: site, apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ action: "start", state: "live-check-0123456789", redirectUri: `${site}/compiled/linkedin` }),
  });
  const data = await res.json().catch(() => ({}));
  if (site === sites[0]) {
    report(data.version === liExpected, "The deployed LinkedIn function matches the repo", `Repo is ${liExpected}, deployed is ${data.version ?? "missing"}. Ask Lovable to deploy linkedin-share.`);
  }
  report(res.status === 200 && !!data.authorizeUrl, `LinkedIn posting can start from ${site}`, `Answer: ${res.status} ${data.error ?? ""}`);
}

process.exit(failed ? 1 : 0);
