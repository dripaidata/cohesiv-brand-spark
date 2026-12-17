import { supabase } from "@/integrations/supabase/client";

export interface CompiledStats {
  commits: number;
  activeDays: number;
  repos: number;
  months: number[];
  hours: number[];
  weekday: number[];
  peakHour: number | null;
  lateNightPct: number;
  earlyPct: number;
  busiestMonth: number | null;
  busiestWeekday: number | null;
  secondHalfPct: number;
  topDay: { date: string; commits: number } | null;
  streak: { days: number; start: string | null; end: string | null };
  topLanguages: { name: string; pct: number }[];
  aiPct: number;
  prs: {
    opened: number;
    merged: number;
    medianMergeMinutes: number | null;
    sameDayPct: number;
    busiestMonth?: { month: number; merged: number } | null;
  };
  builderType: { name: string; why: string };
  // Added with the ten-card story. Optional, so the page still works until the backend is redeployed.
  nextDays?: { date: string; commits: number }[];
  firstDay?: string | null;
  aiSecondHalfPct?: number;
  orgPct?: number;
}

export interface CompiledResult {
  needsInstall: boolean;
  year: number;
  user: { login: string; name: string | null; avatarUrl: string | null };
  stats?: CompiledStats;
  // Optional, so the page still works until the backend is redeployed.
  connections?: Connection[];
  saved?: boolean;
  /** True when the backend can uninstall the app itself, so anything not removed yet will be within 24 hours. */
  autoDisconnect?: boolean;
}

/** An account the app was installed on, and the GitHub page where this person could uninstall it. */
export interface Connection {
  login: string;
  manageUrl: string | null;
  removed: boolean;
}

const STATE_KEY = "drip-compiled-state";
const MODE_KEY = "drip-compiled-mode";
const EMAIL_KEY = "drip-compiled-email";

export const rememberEmail = (email: string) => sessionStorage.setItem(EMAIL_KEY, email);
export const rememberedEmail = () => sessionStorage.getItem(EMAIL_KEY);

export type CompiledMode = "accounts" | "build";
export const setMode = (mode: CompiledMode) => sessionStorage.setItem(MODE_KEY, mode);
export const currentMode = (): CompiledMode => (sessionStorage.getItem(MODE_KEY) === "build" ? "build" : "accounts");

export interface ConnectedRepo {
  fullName: string;
  name: string;
  private: boolean;
  pushedAt: string | null;
}

export interface ConnectedAccount {
  login: string;
  type: "personal" | "organization";
  avatarUrl: string | null;
  allRepos: boolean;
  repoCount: number;
  repos: ConnectedRepo[];
}

const PICKED_KEY = "drip-compiled-picked";
export const savePicked = (repos: string[]) => sessionStorage.setItem(PICKED_KEY, JSON.stringify(repos));
export const savedPicked = (): string[] | null => {
  try {
    const v = JSON.parse(sessionStorage.getItem(PICKED_KEY) ?? "null");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : null;
  } catch {
    return null;
  }
};

export interface AccountsResult {
  user: { login: string; name: string | null; avatarUrl: string | null };
  accounts: ConnectedAccount[];
}

const PREVIEW_ORIGIN = "https://preview--cohesiv-brand-spark.lovable.app";

/**
 * Where GitHub sign-in works. Lovable's editor runs the site at temporary addresses that the backend
 * and GitHub don't accept, so from there people are sent to the project's fixed preview address.
 */
export function signInOrigin() {
  const { hostname, origin } = window.location;
  const editor = hostname.endsWith(".lovableproject.com") || /^id-preview.*\.lovable\.app$/.test(hostname);
  return editor ? PREVIEW_ORIGIN : origin;
}

export const callbackUrl = () => `${window.location.origin}/compiled/callback`;

export function newState() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Gets GitHub's sign-in and install links for a fresh, one-time state value. */
export async function startCompiled(): Promise<{ authorizeUrl: string; installUrl: string }> {
  const state = newState();
  sessionStorage.setItem(STATE_KEY, state);
  const { data, error } = await supabase.functions.invoke("github-compiled", {
    body: { action: "start", redirectUri: callbackUrl(), state },
  });
  if (error || !data?.authorizeUrl) {
    const reason = await failureReason(error, data);
    throw new Error(
      reason === "Redirect not allowed"
        ? "GitHub sign-in doesn't work from this address. Go to dripaidata.com/compiled."
        : reason,
    );
  }
  return data;
}

/**
 * The state we sent must come back. GitHub's install screen can drop it, so a return from
 * installing the app is accepted when this browser started a sign-in in this session.
 */
export function checkState(returned: string | null, fromInstall = false) {
  const expected = sessionStorage.getItem(STATE_KEY);
  if (!expected) return false;
  if (returned) return expected === returned;
  return fromInstall;
}

/** The backend puts a plain-words reason in the body of a failed answer. Read it, or use a general message. */
export async function failureReason(error: unknown, data: { error?: unknown } | null): Promise<string> {
  let reason = data?.error;
  const response = (error as { context?: unknown } | null)?.context;
  if (response instanceof Response) {
    const body = await response.json().catch(() => null);
    reason = body?.error;
  }
  return typeof reason === "string" && reason ? reason : "Something went wrong. Please try again.";
}

async function finish(code: string, email: string, mode: CompiledMode) {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const repos = mode === "build" ? savedPicked() ?? undefined : undefined;
  const { data, error } = await supabase.functions.invoke("github-compiled", {
    body: { action: "finish", code, email, redirectUri: callbackUrl(), tz, mode, repos },
  });
  if (error || !data || data.error) throw new Error(await failureReason(error, data));
  return data;
}

export const finishCompiled = (code: string, email: string) =>
  finish(code, email, "build") as Promise<CompiledResult>;

export async function listAccounts(code: string, email: string): Promise<AccountsResult> {
  const data = (await finish(code, email, "accounts")) as Partial<AccountsResult> | null;
  // An out-of-date backend answers without an accounts list; fail with a message, not a blank page.
  if (!data || !Array.isArray(data.accounts)) {
    throw new Error("Something went wrong on our side. Please try again in a few minutes.");
  }
  return { ...data, accounts: data.accounts.filter((a) => a && Array.isArray(a.repos)) } as AccountsResult;
}

/** True when the page runs inside another page, such as an editor preview. GitHub won't load in a frame. */
export function inFrame() {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export function hourLabel(h: number | null) {
  if (h === null) return "-";
  const suffix = h < 12 ? "am" : "pm";
  const n = h % 12 === 0 ? 12 : h % 12;
  return `${n}${suffix}`;
}

export function prettyDate(iso: string | null) {
  if (!iso) return "-";
  const d = new Date(`${iso}T12:00:00Z`);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

/** "Friday, December 11" */
export function longDate(iso: string) {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

export function mergeTimeLabel(min: number | null) {
  if (min === null) return "-";
  if (min < 60) return `${min} min`;
  if (min < 48 * 60) return `${Math.round(min / 60)} hr`;
  return `${Math.round(min / 1440)} days`;
}
