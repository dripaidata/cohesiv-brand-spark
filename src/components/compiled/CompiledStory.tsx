import { useRef, useState, type ReactNode } from "react";
import { Check, ChevronLeft, ChevronRight, Copy, Download, Share2 } from "lucide-react";
import { toast } from "sonner";
import { toPng } from "html-to-image";
import { zipSync } from "fflate";
import LinkedInShare, { type RenderedCard } from "@/components/compiled/LinkedInShare";
import RemoveAccess from "@/components/compiled/RemoveAccess";
import logo from "@/assets/logo-full.png";
import {
  MONTHS,
  MONTH_NAMES,
  WEEKDAYS,
  hourLabel,
  longDate,
  mergeTimeLabel,
  prettyDate,
  type CompiledResult,
} from "@/lib/compiled";

type Tone = "plain" | "dark" | "cyan" | "amber";
type CardDef = { key: string; eyebrow: string; tone?: Tone; body: ReactNode };

const TONES: Record<Tone, { card: string; accent: string }> = {
  plain: { card: "border-border bg-card text-foreground", accent: "text-[hsl(187_100%_27%)]" },
  dark: { card: "border-navy-ink bg-navy-ink text-primary-foreground", accent: "text-cyan" },
  cyan: { card: "border-border bg-cyan-soft text-foreground", accent: "text-[hsl(187_100%_27%)]" },
  amber: { card: "border-border bg-[hsl(42_90%_92%)] text-foreground", accent: "text-[hsl(36_80%_28%)]" },
};

const Big = ({ tone = "plain", children }: { tone?: Tone; children: ReactNode }) => (
  <p className={`display-serif text-8xl leading-none ${TONES[tone].accent}`}>{children}</p>
);

const Title = ({ children }: { children: ReactNode }) => (
  <h3 className="display-serif text-4xl leading-tight">{children}</h3>
);

const Em = ({ tone = "plain", children }: { tone?: Tone; children: ReactNode }) => (
  <em className={TONES[tone].accent}>{children}</em>
);

const Lead = ({ children }: { children: ReactNode }) => <p className="text-xl leading-snug">{children}</p>;

const Note = ({ dark, children }: { dark?: boolean; children: ReactNode }) => (
  <p className={dark ? "text-primary-foreground/75" : "text-muted-foreground"}>{children}</p>
);

/** Two-by-two numbers, as on the first and last cards. */
const Numbers = ({ items }: { items: [string, string][] }) => (
  <div className="grid grid-cols-2 gap-4 rounded border border-cyan/40 p-4">
    {items.map(([value, label]) => (
      <div key={label}>
        <p className="display-serif text-4xl leading-none text-cyan">{value}</p>
        <p className="mt-1 text-sm text-primary-foreground/75">{label}</p>
      </div>
    ))}
  </div>
);

const Bars = ({ values, labels, highlight, height }: { values: number[]; labels?: string[]; highlight: number | null; height: number }) => {
  const max = Math.max(1, ...values);
  return (
    <div className="flex items-end gap-1">
      {values.map((v, i) => (
        <div key={i} className="flex flex-1 flex-col items-center gap-1">
          <div
            className={`w-full rounded-t-sm ${i === highlight ? "bg-[hsl(187_100%_27%)]" : "bg-cyan"}`}
            style={{ height: `${Math.max(2, (v / max) * height)}px` }}
          />
          {labels && <span className="font-mono text-[11px] text-muted-foreground">{labels[i]}</span>}
        </div>
      ))}
    </div>
  );
};

const Row = ({ label, value, width }: { label: string; value: string; width: number }) => (
  <div>
    <div className="flex justify-between text-[15px]">
      <span>{label}</span>
      <span>{value}</span>
    </div>
    <div className="mt-1 h-2.5 rounded-sm bg-secondary">
      <div className="h-2.5 rounded-sm bg-[hsl(187_100%_27%)]" style={{ width: `${width}%` }} />
    </div>
  </div>
);

/** The streak as a small calendar, starting on the right weekday. Long streaks use more, smaller squares. */
const StreakCalendar = ({ days, start }: { days: number; start: string }) => {
  const before = (new Date(`${start}T12:00:00Z`).getUTCDay() + 6) % 7;
  const weeks = Math.ceil((before + days) / 7);
  const columns = weeks <= 5 ? 7 : weeks <= 20 ? 14 : 28;
  return (
    <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, width: weeks <= 5 ? "78%" : "100%" }}>
      {Array.from({ length: Math.ceil((before + days) / columns) * columns }, (_, i) => (
        <div key={i} className={`aspect-square rounded-sm ${i >= before && i < before + days ? "bg-cyan" : "bg-background"}`} />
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
    className={`flex h-[640px] w-[86vw] max-w-[400px] flex-col rounded border p-7 ${TONES[def.tone ?? "plain"].card}`}
  >
    <p className={`eyebrow ${TONES[def.tone ?? "plain"].accent}`}>{def.eyebrow}</p>
    <div className="mt-5 flex min-h-0 flex-1 flex-col gap-5">{def.body}</div>
    <div className="mt-6 flex items-center justify-between">
      <img
        src={logo}
        alt="Drip AI & Data"
        className={`h-11 w-auto ${def.tone === "dark" ? "rounded-sm bg-background/95 px-1.5 py-1" : ""}`}
      />
      <span className={`font-mono text-[10px] ${def.tone === "dark" ? "text-primary-foreground/60" : "text-muted-foreground"}`}>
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
  const perDay = s.activeDays ? Math.round(s.commits / s.activeDays) : 0;
  const weekdayMax = Math.max(1, ...s.weekday);
  // The four busiest days of the week, in week order.
  const topWeekdays = s.weekday
    .map((commits, day) => ({ commits, day }))
    .sort((a, b) => b.commits - a.commits)
    .slice(0, 4)
    .sort((a, b) => a.day - b.day);
  const nextDays = s.nextDays ?? [];
  const org = s.orgPct ?? 0;
  const merge = mergeTimeLabel(s.prs.medianMergeMinutes);
  const count = (n: number, one: string) => `${n.toLocaleString()} ${n === 1 ? one : `${one}s`}`;

  const cards: CardDef[] = [
    {
      key: "intro",
      eyebrow: `${data.year} compiled`,
      tone: "dark",
      body: (
        <>
          <h2 className="display-serif text-5xl leading-none">
            {first}'s year <Em tone="dark">in code</Em>
          </h2>
          <Note dark>You built a lot of software this year. Here's what it added up to.</Note>
          <Numbers
            items={[
              [s.commits.toLocaleString(), "commits"],
              [String(s.activeDays), "days you shipped"],
              [String(s.repos), s.repos === 1 ? "repo" : "repos"],
              [s.prs.merged.toLocaleString(), "pull requests merged"],
            ]}
          />
        </>
      ),
    },
    {
      key: "commits",
      eyebrow: "The big number",
      body: (
        <>
          <Big>{s.commits.toLocaleString()}</Big>
          <Lead>
            {s.commits === 1 ? "commit" : "commits"}. That's about <Em>{perDay} for every day</Em> you shipped.
          </Lead>
          <Note>
            {s.firstDay && `Your first commit of the year landed on ${longDate(s.firstDay)}. `}
            You were active on {count(s.activeDays, "day")} in all.
          </Note>
        </>
      ),
    },
    {
      key: "months",
      eyebrow: "Time machine",
      body: (
        <>
          <Title>
            {s.busiestMonth === null ? (
              "A quiet year"
            ) : s.secondHalfPct >= 60 ? (
              <>
                You saved your <Em>best for last</Em>
              </>
            ) : s.secondHalfPct <= 40 ? (
              <>
                You came out <Em>swinging</Em>
              </>
            ) : (
              <>
                You kept it going <Em>all year</Em>
              </>
            )}
          </Title>
          <Bars values={s.months} labels={MONTHS.map((m) => m[0])} highlight={s.busiestMonth} height={190} />
          <p>
            <b>{s.secondHalfPct}%</b> of the year's commits came after July 1.
            {s.busiestMonth !== null &&
              ` ${MONTH_NAMES[s.busiestMonth]} was your biggest month, with ${s.months[s.busiestMonth].toLocaleString()}.`}
          </p>
        </>
      ),
    },
    {
      key: "topday",
      eyebrow: "Your biggest day",
      tone: "amber",
      body: (
        <>
          <Big tone="amber">{(s.topDay?.commits ?? 0).toLocaleString()}</Big>
          {s.topDay && (
            <Lead>
              {s.topDay.commits === 1 ? "commit" : "commits"} on <Em tone="amber">{longDate(s.topDay.date)}</Em>.
            </Lead>
          )}
          {nextDays.length > 0 && (
            <p className={TONES.amber.accent}>
              Next biggest: {nextDays.map((d) => `${prettyDate(d.date)} with ${d.commits}`).join(", and ")}.
            </p>
          )}
        </>
      ),
    },
    {
      key: "rhythm",
      eyebrow: "Your rhythm",
      body: (
        <>
          <Title>
            {s.peakHour === null ? (
              "No set hours"
            ) : (
              <>
                Your peak hour: <Em>{hourLabel(s.peakHour)}</Em>
              </>
            )}
          </Title>
          <div>
            <Bars values={s.hours} highlight={s.peakHour} height={110} />
            <div className="mt-1 flex justify-between font-mono text-[11px] text-muted-foreground">
              {["12am", "6am", "12pm", "6pm", "11pm"].map((h) => (
                <span key={h}>{h}</span>
              ))}
            </div>
          </div>
          <p>
            {s.lateNightPct}% of commits came after 9pm
            {s.lateNightPct <= 10 ? ", so the code happens in daylight." : s.lateNightPct >= 25 ? ". The night shift is yours." : "."}
          </p>
          <div className="space-y-2">
            {topWeekdays.map((d) => (
              <Row key={d.day} label={WEEKDAYS[d.day]} value={d.commits.toLocaleString()} width={(d.commits / weekdayMax) * 100} />
            ))}
          </div>
        </>
      ),
    },
    {
      key: "streak",
      eyebrow: "Longest streak",
      tone: "cyan",
      body: (
        <>
          <Big>{s.streak.days}</Big>
          {s.streak.start && (
            <>
              <Lead>
                {s.streak.days === 1 ? (
                  <>
                    day, on <Em>{prettyDate(s.streak.start)}</Em>.
                  </>
                ) : (
                  <>
                    days in a row, from{" "}
                    <Em>
                      {prettyDate(s.streak.start)} to {prettyDate(s.streak.end)}
                    </Em>
                    .
                  </>
                )}
              </Lead>
              <StreakCalendar days={s.streak.days} start={s.streak.start} />
              {s.streak.days >= 7 && <Note>You shipped something every single day, weekends included.</Note>}
            </>
          )}
        </>
      ),
    },
    {
      key: "where",
      eyebrow: "Where the work went",
      body: (
        <>
          <Title>
            {org >= 10 && org <= 90 ? (
              <>
                Split between <Em>your own</Em> repos and <Em>your teams'</Em>
              </>
            ) : org > 90 ? (
              <>
                Nearly all of it was <Em>team work</Em>
              </>
            ) : s.topLanguages[0] ? (
              <>
                Mostly written in <Em>{s.topLanguages[0].name}</Em>
              </>
            ) : (
              "A bit of everything"
            )}
          </Title>
          {s.orgPct !== undefined && (
            <div className="space-y-3">
              <Row label="Organizations" value={`${org}%`} width={org} />
              <Row label="Personal accounts" value={`${100 - org}%`} width={100 - org} />
            </div>
          )}
          {s.topLanguages.length > 0 && (
            <div className="space-y-3">
              <p className="eyebrow text-muted-foreground">Top languages</p>
              {s.topLanguages.map((l) => (
                <Row key={l.name} label={l.name} value={`${l.pct}%`} width={l.pct} />
              ))}
            </div>
          )}
          <Note>Share of commits. Your recap never names a client, an organization or a repo.</Note>
        </>
      ),
    },
    {
      key: "shipping",
      eyebrow: "How fast you ship",
      body: s.prs.merged ? (
        <>
          <p className={`display-serif text-6xl leading-none ${TONES.plain.accent}`}>{merge}</p>
          <Lead>
            median time from opening a pull request to <Em>merging it</Em>.
          </Lead>
          <div className="grid grid-cols-2 gap-4">
            {[
              [s.prs.opened.toLocaleString(), s.prs.opened === 1 ? "pull request opened" : "pull requests opened"],
              [`${s.prs.sameDayPct}%`, "merged within a day"],
            ].map(([value, label]) => (
              <div key={label}>
                <p className={`display-serif text-4xl leading-none ${TONES.plain.accent}`}>{value}</p>
                <p className="mt-1 text-sm">{label}</p>
              </div>
            ))}
          </div>
          {s.prs.busiestMonth && (
            <Note>
              {MONTH_NAMES[s.prs.busiestMonth.month]} was your heaviest month for merges, with{" "}
              {s.prs.busiestMonth.merged.toLocaleString()}.
            </Note>
          )}
        </>
      ) : (
        <>
          <Title>
            Straight to <Em>main</Em>
          </Title>
          <Note>No merged pull requests this year. You skipped the line.</Note>
        </>
      ),
    },
    {
      key: "ai",
      eyebrow: "Your pair programmer",
      tone: "cyan",
      body: (
        <>
          <Big>{s.aiPct}%</Big>
          <Lead>
            of your commits had an <Em>AI coding tool</Em> as co-author.
          </Lead>
          <Note>
            Counted from commit lines that name tools like Claude, Copilot or Cursor.
            {s.aiPct > 0 &&
              s.aiSecondHalfPct !== undefined &&
              s.aiSecondHalfPct >= 60 &&
              " Most of the AI help landed in the second half of the year."}
          </Note>
        </>
      ),
    },
    {
      key: "type",
      eyebrow: "Your builder type",
      tone: "dark",
      body: (
        <>
          <h2 className="display-serif text-5xl leading-none">
            The <Em tone="dark">{s.builderType.name.replace(/^The /, "")}</Em>
          </h2>
          <Note dark>
            {s.builderType.why}
            {s.busiestMonth !== null && ` ${MONTH_NAMES[s.busiestMonth]} was your biggest month.`}
          </Note>
          <Numbers
            items={[
              [s.commits.toLocaleString(), "commits"],
              [String(s.streak.days), "day streak"],
              s.prs.merged ? [merge, "to merge"] : [String(s.activeDays), "days you shipped"],
              [hourLabel(s.peakHour), "peak hour"],
            ]}
          />
        </>
      ),
    },
  ];

  const [selected, setSelected] = useState<Set<number>>(() => new Set(cards.map((_, i) => i)));
  const [busy, setBusy] = useState(false);
  // Images made, waiting for a fresh click. Browsers only open the share sheet within seconds of a click.
  const [ready, setReady] = useState<File[] | null>(null);
  const allSelected = selected.size === cards.length;

  const pick = (next: Set<number>) => {
    setSelected(next);
    setReady(null);
  };

  const toggle = (i: number) => {
    const next = new Set(selected);
    if (next.has(i)) next.delete(i);
    else next.add(i);
    pick(next);
  };

  const scroll = (dir: number) => track.current?.scrollBy({ left: dir * 400, behavior: "smooth" });

  const shareText = `My ${data.year} in code: ${s.commits.toLocaleString()} commits over ${s.activeDays} days, a ${s.streak.days} day streak${
    s.prs.merged ? `, and ${s.prs.merged} pull requests merged` : ""
  }. Builder type: ${s.builderType.name}. Compiled by Drip AI and Data: https://dripaidata.com/compiled`;

  const renderSelected = async () => {
    await document.fonts.ready;
    const made: RenderedCard[] = [];
    for (const i of [...selected].sort((a, b) => a - b)) {
      const el = cardEls.current[i];
      if (!el) continue;
      const url = await toPng(el, { pixelRatio: 3, cacheBust: true });
      made.push({
        file: dataUrlToFile(url, `repo-compiled-${data.year}-${String(i + 1).padStart(2, "0")}-${cards[i].key}.png`),
        alt: `${cards[i].eyebrow}. ${data.year} Repo Compiled by Drip AI and Data.`,
      });
    }
    return made;
  };

  /** One card saves as an image. Several save as one zip. */
  const download = async (files: File[]) => {
    let file = files[0];
    if (files.length > 1) {
      const entries = await Promise.all(files.map(async (f) => [f.name, new Uint8Array(await f.arrayBuffer())] as const));
      // PNGs are already compressed, so just pack them.
      const zip = zipSync(Object.fromEntries(entries), { level: 0 });
      file = new File([zip], `repo-compiled-${data.year}.zip`, { type: "application/zip" });
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  };

  const onShare = async (mode: "share" | "download") => {
    if (!selected.size) {
      toast.error("Pick at least one card");
      return;
    }
    setBusy(true);
    try {
      const files = ready ?? (await renderSelected()).map((c) => c.file);
      if (mode === "download") {
        await download(files);
      } else if (!navigator.canShare?.({ files })) {
        await download(files);
        toast.success("Saved to your downloads. Your browser can't share files directly.");
      } else {
        await share(files);
      }
    } catch {
      toast.error("Couldn't make the images. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const share = async (files: File[]) => {
    try {
      await navigator.share({ files, text: shareText });
      setReady(null);
    } catch (err) {
      const name = (err as Error)?.name;
      if (name === "AbortError") return; // They closed the share sheet.
      if (name === "NotAllowedError" && !ready) {
        // Making the images outlasted the click. Keep them and ask for one more.
        setReady(files);
        toast.info("Your images are ready. Press Share now.");
        return;
      }
      setReady(null);
      await download(files);
      toast.success("Your browser wouldn't share these, so we saved them to your downloads.");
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
              disabled={busy}
              onClick={() => pick(allSelected ? new Set() : new Set(cards.map((_, i) => i)))}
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
            <Share2 className="h-4 w-4" /> {busy ? "Making images..." : ready ? "Share now" : "Share"}
          </button>
          <LinkedInShare disabled={busy || !selected.size} defaultText={shareText} render={renderSelected} />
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
              disabled={busy}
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

      <div className="container-wide flex items-center justify-between gap-6">
        <div>
          <p className="text-xs text-muted-foreground">
            {data.saved === false
              ? "We couldn't save this recap on our side, so download any cards you want to keep."
              : "We saved your recap stats, GitHub username and email. Never your code or your GitHub access key."}
          </p>
          <RemoveAccess connections={data.connections} autoDisconnect={data.autoDisconnect} />
        </div>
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
