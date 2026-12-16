import { supabase } from "@/integrations/supabase/client";

export interface WrappedStats {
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
  prs: { opened: number; merged: number; medianMergeMinutes: number | null; sameDayPct: number };
  builderType: { name: string; why: string };
}

export interface WrappedResult {
  needsInstall: boolean;
  year: number;
  user: { login: string; name: string | null; avatarUrl: string | null };
  stats?: WrappedStats;
}

const STATE_KEY = "drip-wrapped-state";
const EMAIL_KEY = "drip-wrapped-email";

export const rememberEmail = (email: string) => sessionStorage.setItem(EMAIL_KEY, email);
export const rememberedEmail = () => sessionStorage.getItem(EMAIL_KEY);

export const callbackUrl = () => `${window.location.origin}/wrapped/callback`;

function newState() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Gets GitHub's sign-in and install links for a fresh, one-time state value. */
export async function startWrapped(): Promise<{ authorizeUrl: string; installUrl: string }> {
  const state = newState();
  sessionStorage.setItem(STATE_KEY, state);
  const { data, error } = await supabase.functions.invoke("github-wrapped", {
    body: { action: "start", redirectUri: callbackUrl(), state },
  });
  if (error || !data?.authorizeUrl) throw new Error("Could not start GitHub sign-in");
  return data;
}

export function checkState(returned: string | null) {
  const expected = sessionStorage.getItem(STATE_KEY);
  return !!expected && !!returned && expected === returned;
}

export async function finishWrapped(code: string, email: string): Promise<WrappedResult> {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const { data, error } = await supabase.functions.invoke("github-wrapped", {
    body: { action: "finish", code, email, redirectUri: callbackUrl(), tz },
  });
  if (error || !data || data.error) throw new Error(data?.error ?? "Something went wrong");
  return data as WrappedResult;
}

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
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

export function mergeTimeLabel(min: number | null) {
  if (min === null) return "-";
  if (min < 60) return `${min} min`;
  if (min < 48 * 60) return `${Math.round(min / 60)} hr`;
  return `${Math.round(min / 1440)} days`;
}
