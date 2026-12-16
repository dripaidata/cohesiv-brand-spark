import { useRef, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Copy } from "lucide-react";
import { toast } from "sonner";
import {
  MONTHS,
  WEEKDAYS,
  hourLabel,
  mergeTimeLabel,
  prettyDate,
  type WrappedResult,
} from "@/lib/wrapped";

const Card = ({ eyebrow, children, dark = false }: { eyebrow: string; children: ReactNode; dark?: boolean }) => (
  <article
    className={`flex h-[560px] w-[85vw] max-w-[380px] shrink-0 snap-center flex-col rounded border p-8 shadow-[var(--shadow-card)] ${
      dark ? "border-navy-ink bg-navy-ink text-primary-foreground" : "border-border bg-card"
    }`}
  >
    <p className={`eyebrow ${dark ? "text-cyan" : "text-[hsl(187_100%_27%)]"}`}>{eyebrow}</p>
    <div className="mt-6 flex flex-1 flex-col">{children}</div>
  </article>
);

const Big = ({ children }: { children: ReactNode }) => (
  <p className="display-serif text-7xl leading-none text-navy-ink">{children}</p>
);

const Bars = ({ values, labels, highlight }: { values: number[]; labels: string[]; highlight?: number | null }) => {
  const max = Math.max(1, ...values);
  return (
    <div className="mt-auto flex h-40 items-end gap-1">
      {values.map((v, i) => (
        <div key={i} className="flex flex-1 flex-col items-center gap-1">
          <div
            className={`w-full rounded-sm ${i === highlight ? "bg-cyan" : "bg-cyan-soft"}`}
            style={{ height: `${Math.max(2, (v / max) * 140)}px` }}
            title={`${labels[i]}: ${v}`}
          />
          <span className="font-mono text-[9px] text-muted-foreground">{labels[i]}</span>
        </div>
      ))}
    </div>
  );
};

const WrappedStory = ({ data }: { data: WrappedResult }) => {
  const track = useRef<HTMLDivElement>(null);
  const s = data.stats!;
  const first = (data.user.name ?? data.user.login).split(" ")[0];
  const scroll = (dir: number) => track.current?.scrollBy({ left: dir * 400, behavior: "smooth" });

  const shareText = `My ${data.year} in code: ${s.commits.toLocaleString()} commits over ${s.activeDays} days, a ${s.streak.days} day streak${
    s.prs.merged ? `, and ${s.prs.merged} pull requests merged` : ""
  }. Builder type: ${s.builderType.name}. Made with Drip AI and Data's GitHub Wrapped.`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shareText);
      toast.success("Copied");
    } catch {
      toast.error("Copy is blocked in this browser");
    }
  };

  const hourLabels = s.hours.map((_, h) => (h % 6 === 0 ? hourLabel(h) : ""));

  return (
    <div>
      <div
        ref={track}
        className="flex snap-x snap-mandatory gap-6 overflow-x-auto px-6 pb-6 md:px-10"
        style={{ scrollbarWidth: "none" }}
      >
        <Card eyebrow={`${data.year} wrapped`} dark>
          {data.user.avatarUrl && (
            <img src={data.user.avatarUrl} alt="" className="h-16 w-16 rounded-full border-2 border-cyan" />
          )}
          <h2 className="display-serif mt-8 text-6xl leading-[0.95]">
            {first}, here's your year <em className="text-cyan">in code.</em>
          </h2>
          <p className="mt-auto text-sm text-primary-foreground/70">Swipe or use the arrows.</p>
        </Card>

        <Card eyebrow="The headline">
          <Big>{s.commits.toLocaleString()}</Big>
          <p className="mt-3 text-lg">commits</p>
          <p className="mt-8 text-muted-foreground">
            Across <b className="text-foreground">{s.activeDays}</b> days and{" "}
            <b className="text-foreground">{s.repos}</b> {s.repos === 1 ? "repo" : "repos"}.
          </p>
        </Card>

        <Card eyebrow="Your year, month by month">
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
        </Card>

        <Card eyebrow="When you build">
          <Big>{hourLabel(s.peakHour)}</Big>
          <p className="mt-3 text-lg">was your peak hour</p>
          <p className="mt-4 text-muted-foreground">
            {s.lateNightPct}% of commits after 9pm. {s.earlyPct}% before 9am.
          </p>
          <Bars values={s.hours} labels={hourLabels} highlight={s.peakHour} />
        </Card>

        <Card eyebrow="Your week">
          <p className="display-serif text-5xl leading-tight">
            {s.busiestWeekday !== null ? WEEKDAYS[s.busiestWeekday] : "-"}
          </p>
          <p className="mt-3 text-lg">was your busiest day</p>
          <Bars values={s.weekday} labels={WEEKDAYS.map((d) => d.slice(0, 3))} highlight={s.busiestWeekday} />
        </Card>

        <Card eyebrow="Your biggest day">
          <Big>{s.topDay?.commits ?? 0}</Big>
          <p className="mt-3 text-lg">commits on {prettyDate(s.topDay?.date ?? null)}</p>
          <p className="mt-auto text-muted-foreground">Whatever happened that day, it shipped.</p>
        </Card>

        <Card eyebrow="Longest streak">
          <Big>{s.streak.days}</Big>
          <p className="mt-3 text-lg">days in a row</p>
          <p className="mt-4 text-muted-foreground">
            {prettyDate(s.streak.start)} to {prettyDate(s.streak.end)}
          </p>
        </Card>

        <Card eyebrow="Shipping">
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
        </Card>

        <Card eyebrow="Languages">
          {s.topLanguages.length ? (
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
          )}
        </Card>

        <Card eyebrow="Your AI pair">
          <Big>{s.aiPct}%</Big>
          <p className="mt-3 text-lg">of commits had an AI co-author</p>
          <p className="mt-auto text-sm text-muted-foreground">
            Counted from co-author lines that name tools like Claude, Copilot or Cursor.
          </p>
        </Card>

        <Card eyebrow="Your builder type" dark>
          <h2 className="display-serif text-6xl leading-none">
            <em className="text-cyan">{s.builderType.name}</em>
          </h2>
          <p className="mt-6 text-lg text-primary-foreground/80">{s.builderType.why}</p>
          <button
            onClick={copy}
            className="mt-auto inline-flex items-center justify-center gap-2 rounded bg-cyan px-5 py-3 font-medium text-navy-ink transition hover:bg-cyan-glow"
          >
            <Copy className="h-4 w-4" /> Copy a post about it
          </button>
        </Card>
      </div>

      <div className="container-wide flex items-center justify-between">
        <p className="text-sm text-muted-foreground">We saved this recap and your email. Never your code or your GitHub access.</p>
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

export default WrappedStory;
