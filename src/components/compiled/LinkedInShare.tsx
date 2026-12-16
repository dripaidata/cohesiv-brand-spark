import { useEffect, useRef, useState } from "react";
import { Linkedin } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { postToLinkedIn, prepareLinkedIn, waitForLinkedIn, type LinkedInSignIn } from "@/lib/linkedin";

export type RenderedCard = { file: File; alt: string };
type Step = "making" | "review" | "signing-in" | "posting" | "posted";

const MAX_TEXT = 2800;

/** Shows the post, then publishes it to the person's own LinkedIn once they approve. Hidden until it's set up. */
const LinkedInShare = ({
  disabled,
  defaultText,
  render,
}: {
  disabled: boolean;
  defaultText: string;
  render: () => Promise<RenderedCard[]>;
}) => {
  const [signIn, setSignIn] = useState<LinkedInSignIn | null>(null);
  const [available, setAvailable] = useState(false);
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>("making");
  const [cards, setCards] = useState<(RenderedCard & { url: string })[]>([]);
  const [text, setText] = useState(defaultText);
  const [error, setError] = useState("");
  const [postUrl, setPostUrl] = useState("");
  const waiting = useRef<AbortController | null>(null);

  const refresh = async () => {
    const next = await prepareLinkedIn().catch(() => null);
    setSignIn(next);
    return next;
  };

  useEffect(() => {
    refresh().then((s) => setAvailable(!!s));
    return () => waiting.current?.abort();
  }, []);

  if (!available) return null;

  const start = async () => {
    setOpen(true);
    setStep("making");
    setError("");
    setText(defaultText);
    try {
      const made = await render();
      setCards(made.map((c) => ({ ...c, url: URL.createObjectURL(c.file) })));
      setStep("review");
    } catch {
      setError("Couldn't make the images. Please close this and try again.");
    }
  };

  const close = () => {
    if (step === "posting") return; // Too late to cancel, so wait for the answer.
    waiting.current?.abort();
    cards.forEach((c) => URL.revokeObjectURL(c.url));
    setCards([]);
    setOpen(false);
  };

  const post = async () => {
    if (!signIn) return;
    setError("");
    // Opened straight from the click, or browsers block it.
    const popup = window.open(signIn.authorizeUrl, "drip-linkedin", "width=600,height=720");
    if (!popup) {
      setError("Your browser blocked the LinkedIn window. Allow pop-ups for this site and try again.");
      return;
    }
    setStep("signing-in");
    const controller = new AbortController();
    waiting.current = controller;
    try {
      const code = await waitForLinkedIn(signIn.state, controller.signal);
      setStep("posting");
      setPostUrl(await postToLinkedIn(code, text.trim(), cards));
      setStep("posted");
    } catch (err) {
      if ((err as Error).name !== "AbortError") setError((err as Error).message);
      setStep("review");
    }
    // Each sign-in link works once.
    setSignIn(null);
    refresh();
  };

  const count = `${cards.length} ${cards.length === 1 ? "image" : "images"}`;

  return (
    <>
      <button
        onClick={start}
        disabled={disabled}
        className="inline-flex items-center gap-2 rounded border border-border px-5 py-3 font-medium transition hover:border-cyan disabled:opacity-60"
      >
        <Linkedin className="h-4 w-4" /> LinkedIn
      </button>

      <Dialog open={open} onOpenChange={(o) => !o && close()}>
        <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
          <DialogTitle className="display-serif text-3xl font-normal">
            {step === "posted" ? "It's on LinkedIn" : "Post to LinkedIn"}
          </DialogTitle>

          {step === "posted" ? (
            <>
              <DialogDescription>Your post is live with {count}.</DialogDescription>
              <a
                href={postUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="justify-self-start rounded bg-cyan px-5 py-3 font-medium text-navy-ink transition hover:bg-cyan-glow"
              >
                See your post
              </a>
            </>
          ) : (
            <>
              <DialogDescription>
                {step === "making" ? "Making your images..." : `This goes on your own feed, with ${count}. Anyone can see it.`}
              </DialogDescription>
              {cards.length > 0 && (
                <div className="flex min-w-0 gap-2 overflow-x-auto pb-2">
                  {cards.map((c) => (
                    <img key={c.url} src={c.url} alt={c.alt} className="h-40 w-auto shrink-0 rounded-sm border border-border" />
                  ))}
                </div>
              )}
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                disabled={step === "signing-in" || step === "posting"}
                maxLength={MAX_TEXT}
                rows={6}
                aria-label="Post text"
                className="w-full min-w-0 rounded border border-border bg-transparent p-3 text-sm focus:border-cyan focus:outline-none"
              />
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-4">
                <button
                  onClick={post}
                  disabled={step !== "review" || !signIn || !text.trim()}
                  className="rounded bg-cyan px-5 py-3 font-medium text-navy-ink transition hover:bg-cyan-glow disabled:opacity-60"
                >
                  {step === "signing-in" ? "Waiting for LinkedIn..." : step === "posting" ? "Posting..." : "Post to my LinkedIn"}
                </button>
                {step === "signing-in" && (
                  <button onClick={() => waiting.current?.abort()} className="text-sm font-medium hover:text-cyan">
                    Cancel
                  </button>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                LinkedIn asks for your OK first. We use it for this one post and don't keep your LinkedIn access.
              </p>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
};

export default LinkedInShare;
