import { supabase } from "@/integrations/supabase/client";
import { failureReason, newState } from "@/lib/compiled";

// LinkedIn's sign-in happens in its own window, so the recap on the page isn't lost. That window
// reports back over a channel only this site can use.
const CHANNEL = "drip-compiled-linkedin";

interface SignInResult {
  state: string | null;
  code: string | null;
}

export interface LinkedInSignIn {
  authorizeUrl: string;
  state: string;
}

const redirectUri = () => `${window.location.origin}/compiled/linkedin`;

/** A one-time LinkedIn sign-in link, or null when LinkedIn sharing isn't set up. */
export async function prepareLinkedIn(): Promise<LinkedInSignIn | null> {
  const state = newState();
  const { data, error } = await supabase.functions.invoke("linkedin-share", {
    body: { action: "start", redirectUri: redirectUri(), state },
  });
  return error || !data?.authorizeUrl ? null : { authorizeUrl: data.authorizeUrl, state };
}

/** Runs in the sign-in window when LinkedIn sends the person back. */
export function reportLinkedInSignIn() {
  const params = new URLSearchParams(window.location.search);
  const result: SignInResult = { state: params.get("state"), code: params.get("code") };
  window.history.replaceState(null, "", "/compiled/linkedin");
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage(result);
  channel.close();
}

/** Waits for the sign-in window. Only an answer carrying our own one-time state counts. */
export function waitForLinkedIn(state: string, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const channel = new BroadcastChannel(CHANNEL);
    signal.addEventListener("abort", () => {
      channel.close();
      reject(new DOMException("Cancelled", "AbortError"));
    });
    channel.onmessage = ({ data }: MessageEvent<SignInResult>) => {
      if (data?.state !== state) return;
      channel.close();
      if (data.code) resolve(data.code);
      else reject(new Error("LinkedIn sign-in was cancelled. Nothing was posted."));
    };
  });
}

const toBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve((reader.result as string).split(",")[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

/** Publishes the post and returns its link. */
export async function postToLinkedIn(code: string, text: string, cards: { file: File; alt: string }[]): Promise<string> {
  const images = await Promise.all(cards.map(async (c) => ({ alt: c.alt, data: await toBase64(c.file) })));
  const { data, error } = await supabase.functions.invoke("linkedin-share", {
    body: { action: "post", code, redirectUri: redirectUri(), text, images },
  });
  if (error || !data?.url) throw new Error(await failureReason(error, data));
  return data.url;
}
