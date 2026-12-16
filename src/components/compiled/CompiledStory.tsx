import { useRef, useState, type ReactNode } from "react";
import { Check, ChevronLeft, ChevronRight, Copy, Download, Share2 } from "lucide-react";
import { toast } from "sonner";
import { toPng } from "html-to-image";
import logo from "@/assets/logo-full.png";
import {
  MONTHS,
  WEEKDAYS,
  hourLabel,
  mergeTimeLabel,
  prettyDate,
  type CompiledResult,
} from "@/lib/compiled";

type CardDef = { key: string; eyebrow: string; dark?: boolean; body: ReactNode };

const Big = ({ children }: { children: ReactNode }) => (
  <p className="display-serif text-7xl leading-none text-navy-ink">{children}</p>
);

const Bars = ({ values, labels, highlight }: { values: number[]; labels: string[]; highlight?: number | null }) => {
  const max = Math.max(1, ...values);
  return (
    <div className="mt-auto flex h-36 items-end gap-1">
      {values.map((v, i) => (
        <div key={i} className="flex flex-1 flex-col items-center gap-1">
          <div
            className={`w-full rounded-sm ${i === highlight ? "bg-cyan" : "bg-cyan-soft"}`}
            style={{ height: `${Math.max(2, (v / max) * 120)}px` }}
            title={`${labels[i]}: ${v}`}
          />
          <span className="font-mono text-[9px] text-muted-foreground">{labels[i]}</span>
        </div>
      ))}
    </div>
  );
};

/** One story card. Everything inside the article is what gets exported as an image. */
const StoryCard = ({
  def,
  year,
  index,
  total,
  cardRef,
}: {
  def: CardDef;
  year: number;
  index: number;
  total: number;
  cardRef: (el: HTMLElement | null) => void;
}) => (
  <article
    ref={cardRef}
    className={`flex h-[560px] w-[85vw] max-w-[380px] flex-col rounded border p-8 ${
      def.dark ? "border-navy-ink bg-navy-ink text-primary-foreground" : "border-border bg-card text-foreground"
    }`}
  >
    <p className={`eyebrow ${def.dark ? "text-cyan" : "text-[hsl(187_100%_27%)]"}`}>{def.eyebrow}</p>
    <div className="mt-6 flex min-h-0 flex-1 flex-col">{def.body}</div>
    <div className="mt-6 flex items-center justify-between">
      <img
        src={logo}
        alt="Drip AI & Data"
        className={`h-8 w-auto ${def.dark ? "rounded-sm bg-background/95 px-1.5 py-1" : ""}`}
      />
      <span className={`font-mono text-[10px] ${def.dark ? "text-primary-foreground/60" : "text-muted-foreground"}`}>
        {year} compiled · {index + 1}/{total}
      </span>
    </div>
  </article>
);

function dataUrlToFile(dataUrl: string, name: string) {
  const [meta, b64] = dataUrl.split(",");
  const mime = meta.match(/data:(.*?);/)?.[1] ?? "image/png";
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  return new File([bytes], name, { type: mime });
}

const CompiledStory = ({ data }: { data: CompiledResult }) => {
  const track = useRef<HTMLDivElement>(null);
  const cardEls = useRef<(HTMLElement | null)[]>([]);
  const s = data.stats!;
  const first = (data.user.name ?? data.user.login).split(" ")[0];

  const cards: CardDef[] = [
    {
      key: "intro",
      eyebrow: `${data.year}, compiled`,
      dark: true,
      body: (
        <>
          {data.user.avatarUrl && (
            <img
              src={data.user.avatarUrl}
              alt=""
              crossOrigin="anonymous"
              className="h-16 w-16 rounded-full border-2 border-cyan"
            />
          )}
          <h2 className="display-serif mt-8 text-6xl leading-[0.95]">
            {first}, here's your year <em className="text-cyan">in code.</em>
          </h2>
        </>
      ),
    },
    {
      key: "headline",
      eyebrow: "The headline",
      body: (
        <>
          <Big>{s.commits.toLocaleString()}</Big>
          <p className="mt-3 text-lg">commits</p>
          <p className="mt-8 text-muted-foreground">
            Across <b className="text-foreground">{s.activeDays}</b> days and{" "}
            <b className="text-foreground">{s.repos}</b> {s.repos === 1 ? "repo" : "repos"}.
          </p>
        </>
      ),
    },
    {
      key: "months",
      eyebrow: "Your year, month by month",
      body: (
        <>
          <p className="display-serif text-4xl leading-tight">
            {s.busiestMonth !== null ? (
              <>
                {MONTHS[s.busiestMonth]} was your <em className="text-cyan">biggest month.</em>
              </>
            ) : (
              "A quiet year."
            )}
          </p>
          <p className="mt-4 text-muted-foreground">{s.secondHalfPct}% of your commits came after July 1.</p>
          <Bars values={s.months} labels={MONTHS.map((m) => m[0])} highlight={s.busiestMonth} />
        </>
      ),
    },
    {
      key: "hours",
      eyebrow: "When you build",
      body: (
        <>
          <Big>{hourLabel(s.peakHour)}</Big>
          <p className="mt-3 text-lg">was your peak hour</p>
          <p className="mt-4 text-muted-foreground">
            {s.lateNightPct}% of commits after 9pm. {s.earlyPct}% before 9am.
          </p>
          <Bars
            values={s.hours}
            labels={s.hours.map((_, h) => (h % 6 === 0 ? hourLabel(h) : ""))}
            highlight={s.peakHour}
          />
        </>
      ),
    },
    {
      key: "week",
      eyebrow: "Your week",
      body: (
        <>
          <p className="display-serif text-5xl leading-tight">
            {s.busiestWeekday !== null ? WEEKDAYS[s.busiestWeekday] : "-"}
          </p>
          <p className="mt-3 text-lg">was your busiest day</p>
          <Bars values={s.weekday} labels={WEEKDAYS.map((d) => d.slice(0, 3))} highlight={s.busiestWeekday} />
        </>
      ),
    },
    {
      key: "topday",
      eyebrow: "Your biggest day",
      body: (
        <>
          <Big>{s.topDay?.commits ?? 0}</Big>
          <p className="mt-3 text-lg">commits on {prettyDate(s.topDay?.date ?? null)}</p>
          <p className="mt-auto text-muted-foreground">Whatever happened that day, it shipped.</p>
        </>
      ),
    },
    {
      key: "streak",
      eyebrow: "Longest streak",
      body: (
        <>
          <Big>{s.streak.days}</Big>
          <p className="mt-3 text-lg">days in a row</p>
          <p className="mt-4 text-muted-foreground">
            {prettyDate(s.streak.start)} to {prettyDate(s.streak.end)}
          </p>
        </>
      ),
    },
    {
      key: "shipping",
      eyebrow: "Shipping",
      body: (
        <>
          <Big>{s.prs.merged}</Big>
          <p className="mt-3 text-lg">pull requests merged</p>
          <ul className="mt-8 space-y-3 text-muted-foreground">
            <li>
              <b className="text-foreground">{s.prs.opened}</b> opened
            </li>
            <li>
              <b className="text-foreground">{mergeTimeLabel(s.prs.medianMergeMinutes)}</b> median from open to merge
            </li>
            <li>
              <b className="text-foreground">{s.prs.sameDayPct}%</b> merged the same day
            </li>
          </ul>
        </>
      ),
    },
    {
      key: "languages",
      eyebrow: "Languages",
      body: s.topLanguages.length ? (
        <ul className="space-y-6">
          {s.topLanguages.map((l) => (
            <li key={l.name}>
              <div className="flex justify-between">
                <span className="display-serif text-3xl">{l.name}</span>
                <span className="font-mono text-sm text-muted-foreground">{l.pct}%</span>
              </div>
              <div className="mt-2 h-2 rounded-sm bg-cyan-soft">
                <div className="h-2 rounded-sm bg-cyan" style={{ width: `${l.pct}%` }} />
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground">No language data this year.</p>
      ),
    },
    {
      key: "ai",
      eyebrow: "Your AI pair",
      body: (
        <>
          <Big>{s.aiPct}%</Big>
          <p className="mt-3 text-lg">of commits had an AI co-author</p>
          <p className="mt-auto text-sm text-muted-foreground">
            Counted from co-author lines that name tools like Claude, Copilot or Cursor.
          </p>
        </>
      ),
    },
    {
      key: "type",
      eyebrow: "Your builder type",
      dark: true,
      body: (
        <>
          <h2 className="display-serif text-6xl leading-none">
            <em className="text-cyan">{s.builderType.name}</em>
          </h2>
          <p className="mt-6 text-lg text-primary-foreground/80">{s.builderType.why}</p>
        </>
      ),
    },
  ];

  const [selected, setSelected] = useState<Set<number>>(() => new Set(cards.map((_, i) => i)));
  const [busy, setBusy] = useState(false);
  const allSelected = selected.size === cards.length;

  const toggle = (i: number) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });

  const scroll = (dir: number) => track.current?.scrollBy({ left: dir * 400, behavior: "smooth" });

  const shareText = `My ${data.year} in code: ${s.commits.toLocaleString()} commits over ${s.activeDays} days, a ${s.streak.days} day streak${
    s.prs.merged ? `, and ${s.prs.merged} pull requests merged` : ""
  }. Builder type: ${s.builderType.name}. Compiled by Drip AI and Data: https://dripaidata.com/compiled`;

  const renderSelected = async () => {
    await document.fonts.ready;
    const files: File[] = [];
    for (const i of [...selected].sort((a, b) => a - b)) {
      const el = cardEls.current[i];
      if (!el) continue;
      const url = await toPng(el, { pixelRatio: 3, cacheBust: true });
      files.push(dataUrlToFile(url, `github-compiled-${data.year}-${String(i + 1).padStart(2, "0")}-${cards[i].key}.png`));
    }
    return files;
  };

  const download = (files: File[]) => {
    for (const f of files) {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(f);
      a.download = f.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }
  };

  const onShare = async (mode: "share" | "download") => {
    if (!selected.size) {
      toast.error("Pick at least one card");
      return;
    }
    setBusy(true);
    try {
      const files = await renderSelected();
      if (mode === "share" && navigator.canShare?.({ files })) {
        await navigator.share({ files, text: shareText });
      } else {
        download(files);
        if (mode === "share") toast.success("Saved as images. Your browser can't share files directly.");
      }
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") toast.error("Couldn't make the images. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shareText);
      toast.success("Copied");
    } catch {
      toast.error("Copy is blocked in this browser");
    }
  };

  return (
    <div>
      <div className="container-wide mb-8 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="eyebrow text-[hsl(187_100%_27%)]">Share</p>
          <p className="mt-2 text-muted-foreground">
            {selected.size} of {cards.length} cards picked.{" "}
            <button
              onClick={() => setSelected(allSelected ? new Set() : new Set(cards.map((_, i) => i)))}
              className="font-medium text-navy-deep underline-offset-4 hover:text-cyan hover:underline"
            >
              {allSelected ? "Clear all" : "Pick all"}
            </button>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => onShare("share")}
            disabled={busy}
            className="inline-flex items-center gap-2 rounded bg-cyan px-5 py-3 font-medium text-navy-ink transition hover:bg-cyan-glow disabled:opacity-60"
          >
            <Share2 className="h-4 w-4" /> {busy ? "Making images..." : "Share"}
          </button>
          <button
            onClick={() => onShare("download")}
            disabled={busy}
            className="inline-flex items-center gap-2 rounded border border-border px-5 py-3 font-medium transition hover:border-cyan disabled:opacity-60"
          >
            <Download className="h-4 w-4" /> Download
          </button>
          <button
            onClick={copy}
            className="inline-flex items-center gap-2 rounded border border-border px-5 py-3 font-medium transition hover:border-cyan"
          >
            <Copy className="h-4 w-4" /> Copy post text
          </button>
        </div>
      </div>

      <div
        ref={track}
        className="flex snap-x snap-mandatory gap-6 overflow-x-auto px-6 pb-6 md:px-10"
        style={{ scrollbarWidth: "none" }}
      >
        {cards.map((def, i) => (
          <div key={def.key} className="flex shrink-0 snap-center flex-col items-center gap-3">
            <StoryCard
              def={def}
              year={data.year}
              index={i}
              total={cards.length}
              cardRef={(el) => (cardEls.current[i] = el)}
            />
            <button
              onClick={() => toggle(i)}
              aria-pressed={selected.has(i)}
              className={`inline-flex items-center gap-2 rounded border px-3 py-1.5 text-sm transition ${
                selected.has(i) ? "border-cyan bg-cyan-soft text-navy-ink" : "border-border text-muted-foreground"
              }`}
            >
              <span
                className={`flex h-4 w-4 items-center justify-center rounded-sm border ${
                  selected.has(i) ? "border-cyan bg-cyan text-navy-ink" : "border-border"
                }`}
              >
                {selected.has(i) && <Check className="h-3 w-3" />}
              </span>
              {selected.has(i) ? "In your share" : "Add to share"}
            </button>
          </div>
        ))}
      </div>

      <div className="container-wide flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          We saved this recap and your email. Never your code or your GitHub access.
        </p>
        <div className="flex gap-2">
          <button onClick={() => scroll(-1)} aria-label="Previous card" className="rounded border border-border p-2 hover:border-cyan">
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button onClick={() => scroll(1)} aria-label="Next card" className="rounded border border-border p-2 hover:border-cyan">
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>
      </div>
    </div>
  );
};

export default CompiledStory;
