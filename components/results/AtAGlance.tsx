import Link from "@/components/Link";
import type { ElectionResults, Race } from "../../lib/data/types";
import { chamberTally } from "../../lib/elections";
import { CHAMBER_RULES } from "../../lib/chambers";

// "Results at a glance": one row per contest, newspaper-table style. Race on
// the left, a small chart in the middle, and the outcome in wire-service terms
// ("Dem. gain", "Rep. hold") on the right.

const ABBR: Record<string, string> = { D: "Dem.", R: "Rep.", L: "Lib.", G: "Green", U: "Unaff." };
const FULL: Record<string, string> = { D: "Democrats", R: "Republicans", L: "Libertarians", G: "Greens", U: "Unaffiliated" };
const BG: Record<string, string> = { D: "bg-democrat", R: "bg-republican" };
const TEXT: Record<string, string> = { D: "text-democrat", R: "text-republican" };
const bg = (p: string | null | undefined) => (p && BG[p]) || "bg-navymuted";
const text = (p: string | null | undefined) => (p && TEXT[p]) || "text-navy";

const total = (r: Race) => r.candidates.reduce((n, c) => n + c.votes, 0);
const pct = (n: number, of: number) => (of > 0 ? (100 * n) / of : 0);
const isFlip = (r: Race) => Boolean(r.previousParty && r.candidates[0] && r.candidates[0].party !== r.previousParty);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function Row({
  title,
  sub,
  chart,
  outcome,
  outcomeParty,
  detail,
}: {
  title: string;
  sub?: string;
  chart: React.ReactNode;
  outcome: string;
  outcomeParty?: string | null;
  detail?: React.ReactNode;
}) {
  return (
    <div className="grid gap-x-6 gap-y-3 px-1 py-5 md:grid-cols-[170px_minmax(0,1fr)_210px] md:items-center">
      <div>
        <p className="font-serif text-lg font-bold leading-tight text-navy">{title}</p>
        {sub && <p className="mt-0.5 text-xs text-navymuted">{sub}</p>}
      </div>
      <div className="min-w-0">{chart}</div>
      <div className="flex items-start gap-2 md:border-l md:border-gray-200 md:pl-5">
        <span className={`mt-1.5 inline-block h-2.5 w-2.5 shrink-0 ${bg(outcomeParty)}`} aria-hidden />
        <div>
          <p className={`font-mono text-sm font-bold uppercase tracking-wide ${text(outcomeParty)}`}>{outcome}</p>
          {detail && <p className="mt-0.5 text-xs leading-snug text-gray-600">{detail}</p>}
        </div>
      </div>
    </div>
  );
}

// Two (or more) candidates on one bar, winner's name and share above it.
function VoteBar({ race }: { race: Race }) {
  const t = total(race);
  const [a, b] = race.candidates;
  return (
    <div>
      <div className="flex items-end justify-between gap-3 text-sm">
        <div className="min-w-0">
          <p className={`font-mono text-xl font-bold leading-none ${text(a.party)}`}>
            {pct(a.votes, t).toFixed(1)}%<span className="ml-1 text-base text-gold" aria-label="winner">✓</span>
          </p>
          <p className="mt-1 truncate">
            <span className="font-semibold text-navy">{a.name}</span> <span className={`text-xs font-bold ${text(a.party)}`}>{a.party}</span>
          </p>
        </div>
        {b && (
          <div className="min-w-0 text-right">
            <p className={`font-mono text-xl font-bold leading-none ${text(b.party)}`}>{pct(b.votes, t).toFixed(1)}%</p>
            <p className="mt-1 truncate">
              <span className="text-navymuted">{b.name}</span> <span className={`text-xs font-bold ${text(b.party)}`}>{b.party}</span>
            </p>
          </div>
        )}
      </div>
      <div className="mt-1.5 flex h-3 overflow-hidden bg-gray-100">
        {/* Winner from the left, runner-up from the right, others in between. */}
        <div className={bg(a.party)} style={{ width: `${pct(a.votes, t)}%` }} />
        <div className="flex-1 bg-gray-300" />
        {b && <div className={bg(b.party)} style={{ width: `${pct(b.votes, t)}%` }} />}
      </div>
    </div>
  );
}

// Seats as a split bar with majority (navy) and three-fifths (gold) ticks.
function SeatBar({ d, r, other, seats, majority, threeFifths }: { d: number; r: number; other: number; seats: number; majority: number; threeFifths: number }) {
  const w = (n: number) => `${(100 * n) / seats}%`;
  return (
    <div>
      <div className="relative">
        <div className="flex h-7 overflow-hidden bg-gray-100 font-mono text-sm font-bold text-white">
          <div className="flex items-center bg-democrat pl-2" style={{ width: w(d) }}>
            D {d}
          </div>
          {other > 0 && <div className="bg-navymuted" style={{ width: w(other) }} title={`${other} other`} />}
          <div className="ml-auto flex items-center justify-end bg-republican pr-2" style={{ width: w(r) }}>
            R {r}
          </div>
        </div>
        <span className="absolute -top-1 left-1/2 h-9 w-0.5 -translate-x-1/2 bg-navy" aria-hidden />
        {[threeFifths, seats - threeFifths].map((n) => (
          <span key={`t${n}`} className="absolute -top-1 h-9 w-0.5 bg-gold" style={{ left: `calc(${w(n)} - 1px)` }} aria-hidden />
        ))}
      </div>
      <p className="mt-1.5 text-[11px] text-navymuted">
        <span className="font-semibold text-navy">|</span> half · {majority} for a majority ·{" "}
        <span className="font-semibold text-gold">|</span> {threeFifths} to override a veto
        {other > 0 && ` · ${other} unaffiliated`}
      </p>
    </div>
  );
}

// One square per seat, labeled, with flipped seats underlined in gold.
function SeatSquares({ items }: { items: { label: string; party: string | null; flip: boolean; title: string }[] }) {
  return (
    <div>
      <ul className="flex flex-wrap gap-1.5">
        {items.map((s) => (
          <li
            key={s.label}
            title={s.title}
            className={`relative flex h-9 min-w-[2.25rem] items-center justify-center px-1.5 font-mono text-xs font-bold text-white ${bg(s.party)}`}
          >
            {s.label}
            {s.flip && <span className="absolute inset-x-0 -bottom-1.5 h-1 bg-gold" aria-label="flipped" />}
          </li>
        ))}
      </ul>
      {items.some((s) => s.flip) && (
        <p className="mt-3 text-[11px] text-navymuted">
          <span className="mr-1 inline-block h-1 w-3 bg-gold align-middle" /> changed parties
        </p>
      )}
    </div>
  );
}

export default function AtAGlance({
  results,
  turnout,
}: {
  results: ElectionResults;
  turnout: { year: number; kind: string; pct: number }[];
}) {
  const rows: React.ReactNode[] = [];

  const senate = results.races.find((r) => r.id === "us-senate");
  if (senate && senate.candidates.length > 1) {
    const [a, b] = senate.candidates;
    const margin = pct(a.votes - b.votes, total(senate));
    rows.push(
      <Row
        key="senate"
        title="US Senate"
        sub="Statewide"
        chart={<VoteBar race={senate} />}
        outcome={`${ABBR[a.party ?? ""] ?? a.party} ${isFlip(senate) ? "gain" : "hold"}`}
        outcomeParty={a.party}
        detail={
          <>
            Won by {margin.toFixed(1)} pts{isFlip(senate) && <>; seat was held by {FULL[senate.previousParty!]}</>}
          </>
        }
      />
    );
  }

  for (const key of ["nc-house", "nc-senate"] as const) {
    const rules = CHAMBER_RULES[key];
    const races = results.races.filter((r) => r.category === key);
    if (!races.length) continue;
    const t = chamberTally(results.races, key);
    const beforeD = races.filter((r) => r.previousParty === "D").length;
    const beforeR = races.filter((r) => r.previousParty === "R").length;
    const before = beforeD >= rules.majority ? "D" : beforeR >= rules.majority ? "R" : null;
    const after = t.d >= rules.majority ? "D" : t.r >= rules.majority ? "R" : null;
    const netD = t.d - beforeD;
    const winnerSeats = after === "D" ? t.d : t.r;
    rows.push(
      <Row
        key={key}
        title={rules.name}
        sub={`${rules.seats} seats`}
        chart={<SeatBar d={t.d} r={t.r} other={t.other} seats={rules.seats} majority={rules.majority} threeFifths={rules.threeFifths} />}
        outcome={after ? `${ABBR[after]} ${before && before !== after ? "gain" : "hold"}` : "No majority"}
        outcomeParty={after}
        detail={
          <>
            {netD !== 0 && `Democrats net ${netD > 0 ? "+" : ""}${netD}. `}
            {after &&
              (winnerSeats >= rules.threeFifths
                ? "Veto-proof three-fifths."
                : `${plural(rules.threeFifths - winnerSeats, "seat")} short of veto-proof.`)}
          </>
        }
      />
    );
  }

  const house = results.races.filter((r) => r.id.startsWith("us-house-"));
  if (house.length) {
    const d = house.filter((r) => r.candidates[0]?.party === "D").length;
    const r = house.filter((r) => r.candidates[0]?.party === "R").length;
    const netD = d - house.filter((x) => x.previousParty === "D").length;
    const top = d >= r ? "D" : "R";
    rows.push(
      <Row
        key="us-house"
        title="US House"
        sub={`NC's ${house.length} districts`}
        chart={
          <SeatSquares
            items={house.map((x) => ({
              label: String(x.district),
              party: x.candidates[0]?.party ?? null,
              flip: isFlip(x),
              title: `${x.title}: ${x.candidates[0]?.name} (${x.candidates[0]?.party})${isFlip(x) ? `, flipped from ${x.previousParty}` : ""}`,
            }))}
          />
        }
        outcome={`${ABBR.D} ${d} · ${ABBR.R} ${r}`}
        outcomeParty={top}
        detail={netD !== 0 ? `${FULL[netD > 0 ? "D" : "R"]} net +${Math.abs(netD)} seats` : "No seats changed parties"}
      />
    );
  }

  const courts = results.races.filter((r) => r.category === "courts" && r.candidates.length > 1);
  if (courts.length) {
    const wins = new Map<string, number>();
    for (const c of courts) wins.set(c.candidates[0].party ?? "", (wins.get(c.candidates[0].party ?? "") ?? 0) + 1);
    const [top, n] = Array.from(wins.entries()).sort((a, b) => b[1] - a[1])[0];
    rows.push(
      <Row
        key="courts"
        title="State courts"
        sub="Statewide"
        chart={
          <SeatSquares
            items={courts.map((c) => ({
              label: c.id.startsWith("nc-supreme") ? "Supreme Ct." : `Appeals ${parseInt(c.id.split("-").pop() ?? "", 10)}`,
              party: c.candidates[0].party,
              flip: isFlip(c),
              title: `${c.title}: ${c.candidates[0].name} (${c.candidates[0].party})`,
            }))}
          />
        }
        outcome={n === courts.length ? `${ABBR[top] ?? top} sweep` : `${ABBR[top] ?? top} ${n} of ${courts.length}`}
        outcomeParty={top}
        detail={(() => {
          const s = courts.find((c) => c.id.startsWith("nc-supreme"));
          return s ? `Supreme Court: ${s.candidates[0].name}, by ${pct(s.candidates[0].votes - s.candidates[1].votes, total(s)).toFixed(1)} pts` : null;
        })()}
      />
    );
  }

  const amendments = results.races.filter((r) => r.category === "amendments");
  if (amendments.length) {
    const yes = amendments.map((r) => ({
      title: r.title.replace(/ Amendment$/, ""),
      share: pct(r.candidates.find((c) => c.name === "For")?.votes ?? 0, total(r)),
    }));
    const passed = yes.filter((y) => y.share > 50).length;
    rows.push(
      <Row
        key="amendments"
        title="Amendments"
        sub="Constitutional"
        chart={
          <ul className="space-y-1.5">
            {yes.map((y) => (
              <li key={y.title} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)] items-center gap-3 text-xs sm:grid-cols-[11rem_minmax(0,1fr)]">
                <span className="truncate font-semibold text-navy">{y.title}</span>
                <span className="relative flex h-4 overflow-hidden bg-ncred/80">
                  <span className="flex items-center bg-lowrisk pl-1.5 font-mono text-[10px] font-bold text-white" style={{ width: `${y.share}%` }}>
                    {y.share.toFixed(0)}% yes
                  </span>
                  <span className="absolute inset-y-0 left-1/2 w-px bg-white" aria-hidden />
                </span>
              </li>
            ))}
          </ul>
        }
        outcome={passed === amendments.length ? "All passed" : passed === 0 ? "All failed" : `${passed} of ${amendments.length} passed`}
        detail={
          <Link href="/ballot" className="font-semibold text-navy hover:text-skyblue">
            What each one does →
          </Link>
        }
      />
    );
  }

  const now = turnout.find((t) => t.year === 2026);
  if (now && now.pct > 0) {
    const prev = turnout.filter((t) => t.year < 2026 && t.kind === now.kind).pop();
    rows.push(
      <Row
        key="turnout"
        title="Turnout"
        sub="Share of registered voters"
        chart={
          <ul className="space-y-1">
            {turnout.map((t) => (
              <li key={t.year} className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-3 text-xs">
                <span className={t.year === 2026 ? "font-bold text-navy" : "text-navymuted"}>
                  {t.year} <span className="font-normal">{t.kind.toLowerCase()}</span>
                </span>
                <span className="flex h-4 items-center bg-gray-100">
                  <span
                    className={`flex h-full items-center justify-end pr-1.5 font-mono text-[10px] font-bold ${
                      t.year === 2026 ? "bg-navy text-white" : "bg-navymuted/40 text-navy"
                    }`}
                    style={{ width: `${t.pct}%` }}
                  >
                    {t.pct.toFixed(1)}%
                  </span>
                </span>
              </li>
            ))}
          </ul>
        }
        outcome={`${now.pct.toFixed(1)}% voted`}
        detail={prev ? `${now.pct >= prev.pct ? "Up" : "Down"} ${Math.abs(now.pct - prev.pct).toFixed(1)} pts from the ${prev.year} ${prev.kind.toLowerCase()}` : null}
      />
    );
  }

  return (
    <section className="rounded-xl border border-gray-200 bg-white px-5 pb-2 pt-5 shadow-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b-[3px] border-navy pb-2">
        <h2 className="font-serif text-2xl font-bold text-navy sm:text-3xl">Results at a glance</h2>
        <p className="text-xs text-navymuted">
          <span className="font-mono font-bold uppercase text-navy">Gain</span> = seat or chamber changed parties ·{" "}
          <span className="font-mono font-bold uppercase text-navy">Hold</span> = same party kept it
        </p>
      </div>
      <div className="divide-y divide-gray-200 border-b border-gray-300">{rows}</div>
    </section>
  );
}
