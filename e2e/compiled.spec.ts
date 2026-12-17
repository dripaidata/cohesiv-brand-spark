import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { unzipSync } from "fflate";

/** What the stand-in GitHub should do the next time the site sends someone there. */
type GitHub = { suffix: "" | "-org" | "-none" | "-stuck"; code?: string; visits: string[] };
let counter = 0;

const logged = () =>
  readFileSync(process.env.E2E_LOG!, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));

const uninstalled = () => logged().filter((l) => l.type === "uninstalled").map((l) => l.id);

/** Plays GitHub's side: checks the link we sent, then returns the person to our site as GitHub does. */
async function fakeGitHub(page: Page): Promise<GitHub> {
  const gh: GitHub = { suffix: "", visits: [] };
  const sendBack = (params: Record<string, string>, to: string) => {
    const back = new URL(to);
    for (const [k, v] of Object.entries(params)) back.searchParams.set(k, v);
    return { contentType: "text/html", body: `<script>location.replace(${JSON.stringify(back.href)})</script>` };
  };
  const nextCode = () => gh.code ?? `good-${Date.now()}${counter++}${gh.suffix}`;

  await page.route("https://github.com/**", async (route) => {
    const url = new URL(route.request().url());
    const callback = `${test.info().project.use.baseURL}/compiled/callback`;
    if (url.pathname === "/login/oauth/authorize") {
      gh.visits.push("sign-in");
      expect(url.searchParams.get("client_id")).toBe("test-client");
      expect(url.searchParams.get("redirect_uri")).toBe(callback);
      return route.fulfill(sendBack({ code: nextCode(), state: url.searchParams.get("state")! }, callback));
    }
    if (url.pathname === "/apps/drip-code-wrapped/installations/new") {
      gh.visits.push("install");
      gh.suffix = "-org";
      // GitHub's install screen can drop the state value.
      return route.fulfill(sendBack({ code: nextCode(), installation_id: "2", setup_action: "install" }, callback));
    }
    return route.abort();
  });
  return gh;
}

// The function allows 10 calls a minute per visitor, so each test arrives from its own address.
test.beforeEach(async ({ page }, info) => {
  const n = 1 + (info.workerIndex * 50 + counter++) % 250;
  await page.setExtraHTTPHeaders({ "x-forwarded-for": `203.0.113.${n}` });
});

async function connect(page: Page, email = "person@example.com") {
  await page.goto("/compiled");
  await page.getByLabel("Email", { exact: true }).first().fill(email);
  await page.getByRole("button", { name: "Sign in with GitHub" }).click();
}

test("email to recap, across two accounts, counting only the picked repos", async ({ page }) => {
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message));
  const gh = await fakeGitHub(page);
  const email = `Journey${Date.now()}@Example.com`;
  const before = uninstalled().length;

  await connect(page, email);
  await expect(page.getByRole("heading", { name: "Pick what counts" })).toBeVisible();
  await expect(page.getByText("Personal · 2 of 2 picked")).toBeVisible();
  await expect(page).toHaveURL(/\/compiled\/callback$/); // the one-time code is gone from the address bar

  await page.getByRole("button", { name: "Add another account" }).click();
  await expect(page.getByText("Organization · 1 of 1 picked")).toBeVisible();

  await page.getByRole("checkbox", { name: "beta" }).uncheck();
  await page.getByRole("button", { name: "Build my recap from 2 repos" }).click();

  await expect(page.getByRole("heading", { name: "Octo's year in code" })).toBeVisible();
  await expect(page.getByText("10 of 10 cards picked.")).toBeVisible();
  // alpha has 5 commits and gamma has 100. beta's 20 must not be counted.
  await expect(page.getByText("105", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(10);
  await expect(page.getByRole("article").getByAltText("Drip AI & Data")).toHaveCount(10);
  // 100 of the 105 commits are in the organization's repo.
  await expect(page.getByRole("article").filter({ hasText: "Where the work went" })).toContainText("Organizations95%");
  expect(gh.visits).toEqual(["sign-in", "install", "sign-in"]);

  // Their own account is disconnected straight away. The organization follows within a day.
  await expect(page.getByText("We've disconnected from octocat. We'll disconnect from acme within 24 hours.")).toBeVisible();
  await expect(page.getByRole("link", { name: "acme" })).toHaveAttribute(
    "href",
    "https://github.com/organizations/acme/settings/installations/2",
  );
  expect(uninstalled().slice(before)).toEqual([1]);
  await expect(page.getByText("We saved your recap stats, GitHub username and email.")).toBeVisible();
  expect(crashes).toEqual([]);

  // One recap saved, with no repo names in it, and access cancelled after each of the three visits.
  const saved = logged().filter((l) => l.type === "saved" && l.row.email === email.toLowerCase());
  expect(saved).toHaveLength(1);
  expect(saved[0].row.github_login).toBe("octocat");
  expect(JSON.stringify(saved[0].row)).not.toMatch(/alpha|beta|gamma|acme|token-/);
  // The first two visits cancel the sign-in. The last also cancels their approval of the app.
  expect(logged().filter((l) => l.type === "revoked").slice(-3).map((l) => l.what)).toEqual(["token", "token", "grant"]);
});

test("a failed save still gives the recap, says so, and is logged without the email", async ({ page }) => {
  await fakeGitHub(page);
  const before = logged().filter((l) => l.type === "error-log").length;
  await connect(page, "savefails@example.com");
  await page.getByRole("button", { name: "Build my recap from 2 repos" }).click();
  await expect(page.getByText("10 of 10 cards picked.")).toBeVisible();
  await expect(page.getByText("We couldn't save this recap on our side")).toBeVisible();
  const errors = logged().filter((l) => l.type === "error-log").slice(before);
  expect(errors.map((e) => e.text)).toEqual(["compiled_runs save failed: status 400, code 23514"]);
});

test("a recap from the previous backend still shows a way to remove access", async ({ page }) => {
  await fakeGitHub(page);
  await page.route("**/functions/v1/github-compiled", async (route) => {
    const body = route.request().postDataJSON();
    if (body?.action !== "finish" || body.mode !== "build") return route.fallback();
    const response = await route.fetch();
    const { connections: _c, saved: _s, autoDisconnect: _a, ...old } = await response.json();
    return route.fulfill({ response, json: old });
  });
  await connect(page);
  await page.getByRole("button", { name: "Build my recap from 2 repos" }).click();
  await expect(page.getByRole("link", { name: "GitHub settings" })).toHaveAttribute(
    "href",
    "https://github.com/settings/installations",
  );
});

test("if GitHub can't uninstall the app right away, the recap still works and says when it will happen", async ({ page }) => {
  const gh = await fakeGitHub(page);
  gh.suffix = "-stuck";
  const before = uninstalled().length;
  await connect(page);
  await page.getByRole("button", { name: "Build my recap from 1 repo" }).click();
  await expect(page.getByText("10 of 10 cards picked.")).toBeVisible();
  await expect(page.getByText("We'll disconnect from octocat and hubot within 24 hours.")).toBeVisible();
  await expect(page.getByRole("link", { name: "octocat" })).toHaveAttribute("href", "https://github.com/settings/installations/3");
  await expect(page.getByRole("link", { name: "hubot" })).toHaveCount(0);
  expect(uninstalled()).toHaveLength(before);
});

test("the hourly sweep uninstalls what is due and leaves new connections alone", async ({ request }) => {
  const call = async (action: string) =>
    (await request.post("http://127.0.0.1:8091/functions/v1/github-compiled", {
      data: { action },
      headers: { "x-forwarded-for": "203.0.113.251" },
    })).json();
  const before = uninstalled().length;
  expect(await call("check")).toEqual({ canDisconnect: true, overdue: true });
  expect(uninstalled()).toHaveLength(before); // Checking removes nothing.
  expect(await call("sweep")).toEqual({ ok: true });
  expect(uninstalled().slice(before).sort()).toEqual([902, 903]);
});

test("someone who has not installed the app can connect an account", async ({ page }) => {
  const gh = await fakeGitHub(page);
  gh.suffix = "-none";
  await connect(page);
  await expect(page.getByText("No accounts connected yet.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Build my recap" })).toBeDisabled();
  await page.getByRole("button", { name: "Connect an account" }).click();
  await expect(page.getByText("Organization · 1 of 1 picked")).toBeVisible();
});

for (const [name, code, message] of [
  ["an expired sign-in", "expired", "GitHub sign-in expired. Please start again."],
  ["a wrong secret on our side", "badsecret", "GitHub sign-in is not set up correctly on our side."],
]) {
  test(`${name} shows the real reason`, async ({ page }) => {
    const gh = await fakeGitHub(page);
    gh.code = code;
    await connect(page);
    await expect(page.getByRole("heading", { name: "That didn't work" })).toBeVisible();
    await expect(page.getByText(message)).toBeVisible();
  });
}

test("an out-of-date backend shows a message, not a blank page", async ({ page }) => {
  await fakeGitHub(page);
  // The first released function ignored "accounts" and answered with a recap. This is the December 16 bug.
  await page.route("**/functions/v1/github-compiled", (route) =>
    route.request().postDataJSON()?.action === "finish"
      ? route.fulfill({
          json: { needsInstall: false, year: 2026, user: { login: "octocat", name: null, avatarUrl: null }, stats: {} },
          headers: { "Access-Control-Allow-Origin": "*" },
        })
      : route.fallback(),
  );
  await connect(page);
  await expect(page.getByRole("heading", { name: "That didn't work" })).toBeVisible();
  await expect(page.getByText("Something went wrong on our side.")).toBeVisible();
});

/** Gets to a finished recap, with a share sheet that follows Chrome's rules and records what it was given. */
async function recapWithShareSheet(page: Page, clickExpires = false) {
  await page.addInitScript((expires) => {
    const w = window as unknown as { shared: number[]; refusals: number };
    w.shared = [];
    w.refusals = 0;
    navigator.canShare = () => true;
    navigator.share = async ({ files = [] } = {}) => {
      if (files.length > 10 || (expires && w.refusals === 0)) {
        w.refusals++;
        throw new DOMException("Permission denied", "NotAllowedError");
      }
      w.shared.push(files.length);
    };
  }, clickExpires);
  await fakeGitHub(page);
  await connect(page);
  await page.getByRole("button", { name: "Build my recap from 2 repos" }).click();
  await expect(page.getByText("10 of 10 cards picked.")).toBeVisible();
}
const shared = (page: Page) => page.evaluate(() => (window as unknown as { shared: number[] }).shared);

// Chrome refuses more than 10 files at once, so this also fails if an 11th card is ever added.
test("sharing every card opens the share sheet", async ({ page }) => {
  await recapWithShareSheet(page);
  await page.getByRole("button", { name: "Share", exact: true }).click();
  await expect.poll(() => shared(page), { timeout: 30_000 }).toEqual([10]);
});

test("if making the images takes too long, one more click shares them", async ({ page }) => {
  await recapWithShareSheet(page, true);
  await page.getByRole("button", { name: "Share", exact: true }).click();
  await page.getByRole("button", { name: "Share now" }).click({ timeout: 30_000 });
  await expect.poll(() => shared(page)).toEqual([10]);
  await expect(page.getByRole("button", { name: "Share", exact: true })).toBeVisible();
});

// Lovable's editor runs the site at temporary addresses that GitHub sign-in does not accept.
const EDITOR = "https://id-preview--00000000-0000-0000-0000-000000000000.lovable.app";
const PREVIEW = "https://preview--cohesiv-brand-spark.lovable.app";

/** Serves the local site at Lovable's addresses. */
async function serveAtLovable(page: Page) {
  await page.context().route(/^https:\/\/[^/]+\.lovable\.app\//, async (route) => {
    const url = new URL(route.request().url());
    const response = await route.fetch({ url: `${test.info().project.use.baseURL}${url.pathname}${url.search}` });
    return route.fulfill({ response });
  });
}

test("opening Compiled at the editor's address moves to the preview address", async ({ page }) => {
  await serveAtLovable(page);
  await page.goto(`${EDITOR}/compiled`);
  await expect(page).toHaveURL(`${PREVIEW}/compiled`);
  await expect(page.getByRole("button", { name: "Sign in with GitHub" })).toBeVisible();
});

test("pressing sign in inside the editor opens the preview address", async ({ page }) => {
  await serveAtLovable(page);
  await page.goto("/");
  await page.setContent(`<iframe src="${EDITOR}/compiled" width="1200" height="800"></iframe>`);
  const frame = page.frameLocator("iframe");
  await frame.getByLabel("Email", { exact: true }).first().fill("person@example.com");
  const [tab] = await Promise.all([
    page.waitForEvent("popup"),
    frame.getByRole("button", { name: "Sign in with GitHub" }).click(),
  ]);
  await expect(tab).toHaveURL(`${PREVIEW}/compiled`);
});

test("a refused address says so", async ({ page }) => {
  await page.route("**/functions/v1/github-compiled", (route) =>
    route.fulfill({ status: 400, json: { error: "Redirect not allowed" }, headers: { "Access-Control-Allow-Origin": "*" } }),
  );
  await connect(page);
  await expect(page.getByText("GitHub sign-in doesn't work from this address. Go to dripaidata.com/compiled.")).toBeVisible();
});

async function recap(page: Page) {
  await fakeGitHub(page);
  await connect(page);
  await page.getByRole("button", { name: "Build my recap from 2 repos" }).click();
  await expect(page.getByText("10 of 10 cards picked.")).toBeVisible();
}

test("download saves the picked cards as one zip", async ({ page }) => {
  await recap(page);
  await page.getByRole("button", { name: "In your share" }).first().click();
  const downloads: string[] = [];
  page.on("download", (d) => downloads.push(d.suggestedFilename()));
  const [zip] = await Promise.all([
    page.waitForEvent("download", { timeout: 30_000 }),
    page.getByRole("button", { name: "Download" }).click(),
  ]);
  expect(zip.suggestedFilename()).toMatch(/^repo-compiled-\d{4}\.zip$/);
  const files = unzipSync(readFileSync(await zip.path()));
  expect(Object.keys(files)).toHaveLength(9);
  for (const [name, bytes] of Object.entries(files)) {
    expect(name).toMatch(/^repo-compiled-\d{4}-\d{2}-[a-z]+\.png$/);
    expect([...bytes.slice(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  }
  expect(downloads).toHaveLength(1);
});

/** Plays LinkedIn's approval window. */
async function fakeLinkedIn(page: Page, answer: Record<string, string>) {
  await page.context().route("https://www.linkedin.com/**", async (route) => {
    const url = new URL(route.request().url());
    expect(url.pathname).toBe("/oauth/v2/authorization");
    expect(url.searchParams.get("client_id")).toBe("li-client");
    expect(url.searchParams.get("scope")).toContain("w_member_social");
    const back = new URL(url.searchParams.get("redirect_uri")!);
    expect(back.pathname).toBe("/compiled/linkedin");
    for (const [k, v] of Object.entries({ ...answer, state: url.searchParams.get("state")! })) back.searchParams.set(k, v);
    return route.fulfill({ contentType: "text/html", body: `<script>location.replace(${JSON.stringify(back.href)})</script>` });
  });
}

const posts = () => logged().filter((l) => l.type === "li-post").map((l) => l.payload);

test("LinkedIn gets the picked images, in order, with the edited text", async ({ page }) => {
  await fakeLinkedIn(page, { code: `li-${Date.now()}` });
  await recap(page);
  const before = posts().length;
  await page.getByRole("button", { name: "In your share" }).first().click();
  await page.getByRole("button", { name: "LinkedIn", exact: true }).click();
  await expect(page.getByText("with 9 images")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("dialog").locator("img")).toHaveCount(9);
  expect(posts()).toHaveLength(before); // Nothing is posted until they press the button.

  await page.getByLabel("Post text").fill("My year (so far) #buildinpublic https://dripaidata.com/compiled");
  await page.getByRole("button", { name: "Post to my LinkedIn" }).click();
  await expect(page.getByRole("heading", { name: "It's on LinkedIn" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("link", { name: "See your post" })).toHaveAttribute(
    "href",
    "https://www.linkedin.com/feed/update/urn:li:share:777/",
  );

  expect(posts()).toHaveLength(before + 1);
  const post = posts().at(-1);
  expect(post.author).toBe("urn:li:person:me123");
  expect(post.commentary).toBe("My year \\(so far\\) {hashtag|\\#|buildinpublic} https://dripaidata.com/compiled");
  const images = post.content.multiImage.images;
  expect(images).toHaveLength(9);
  expect(images[0].altText).toContain("The big number"); // The first card was unticked.
  expect(images[8].altText).toContain("Your builder type");
  const uploads = logged().filter((l) => l.type === "li-upload");
  for (const { id } of images) {
    const upload = uploads.find((u) => id.endsWith(u.image));
    expect(upload).toMatchObject({ method: "PUT", width: 1200, height: 1920 });
  }
});

test("LinkedIn accepts a single card", async ({ page }) => {
  await fakeLinkedIn(page, { code: `li-${Date.now()}` });
  await recap(page);
  await page.getByRole("button", { name: "Clear all" }).click();
  await expect(page.getByRole("button", { name: "LinkedIn", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Add to share" }).last().click();
  await page.getByRole("button", { name: "LinkedIn", exact: true }).click();
  await page.getByRole("button", { name: "Post to my LinkedIn" }).click({ timeout: 30_000 });
  await expect(page.getByRole("heading", { name: "It's on LinkedIn" })).toBeVisible({ timeout: 15_000 });
  expect(posts().at(-1).content.media.altText).toContain("Your builder type");
});

for (const [name, answer, message] of [
  ["saying no on LinkedIn", { error: "user_cancelled_authorize" }, "LinkedIn sign-in was cancelled. Nothing was posted."],
  ["missing permission", { code: "li-1-denied" }, "LinkedIn did not give permission to post. Please try again and allow it."],
] as const) {
  test(`${name} posts nothing and lets them try again`, async ({ page }) => {
    await fakeLinkedIn(page, answer);
    await recap(page);
    const before = posts().length;
    await page.getByRole("button", { name: "LinkedIn", exact: true }).click();
    await page.getByRole("button", { name: "Post to my LinkedIn" }).click({ timeout: 30_000 });
    await expect(page.getByRole("alert")).toHaveText(message, { timeout: 15_000 });
    await expect(page.getByRole("button", { name: "Post to my LinkedIn" })).toBeEnabled();
    expect(posts()).toHaveLength(before);
  });
}

test("the LinkedIn button stays hidden until LinkedIn is set up", async ({ page }) => {
  const asked = page.waitForResponse("**/functions/v1/linkedin-share");
  await page.route("**/functions/v1/linkedin-share", (route) =>
    route.fulfill({ status: 503, json: { error: "LinkedIn sharing is not set up yet." }, headers: { "Access-Control-Allow-Origin": "*" } }),
  );
  await recap(page);
  await asked;
  await expect(page.getByRole("button", { name: "Download" })).toBeVisible();
  await expect(page.getByRole("button", { name: "LinkedIn", exact: true })).toHaveCount(0);
});
