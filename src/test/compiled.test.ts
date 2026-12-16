import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listAccounts } from "@/lib/compiled";

const reply = (body: unknown, status = 200) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      new Response(typeof body === "string" ? body : JSON.stringify(body), {
        status,
        headers: { "Content-Type": typeof body === "string" ? "text/html" : "application/json" },
      }),
    ),
  );

const user = { login: "octocat", name: null, avatarUrl: null };

describe("Compiled: listing connected accounts", () => {
  beforeEach(() => sessionStorage.clear());
  afterEach(() => vi.unstubAllGlobals());

  it("returns the accounts from an up-to-date backend", async () => {
    const account = { login: "octocat", type: "personal", avatarUrl: null, allRepos: true, repoCount: 0, repos: [] };
    reply({ user, accounts: [account] });
    await expect(listAccounts("code", "a@example.com")).resolves.toEqual({ user, accounts: [account] });
  });

  it("fails clearly when an out-of-date backend answers with a recap", async () => {
    reply({ needsInstall: false, year: 2026, user, stats: {} });
    await expect(listAccounts("code", "a@example.com")).rejects.toThrow("Something went wrong on our side");
  });

  it("shows the reason the backend gave for a failure", async () => {
    reply({ error: "GitHub sign-in expired. Please start again." }, 400);
    await expect(listAccounts("code", "a@example.com")).rejects.toThrow("GitHub sign-in expired");
  });

  it("falls back to a general message when the failure has no readable reason", async () => {
    reply("<html>Bad gateway</html>", 502);
    await expect(listAccounts("code", "a@example.com")).rejects.toThrow("Something went wrong");
  });
});
