"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import RaceCard from "./RaceCard";
import type { RaceView } from "../../lib/elections";
import { CHAMBER_RULES, type ChamberKey } from "../../lib/chambers";

// ---------------------------------------------------------------------------
// Who controls the General Assembly: every seat as a dot in a half-circle (or
// a district map), ordered from the safest Democratic seat on the left to the
// safest Republican seat on the right, plus a "what if" slider that shifts
// every race's margin to show which seats were within reach.
// ---------------------------------------------------------------------------

type Seat = {
  race: RaceView;
  district: number;
  leader: string | null; // party that actually won
  // Democrat's share minus Republican's share, in points, when both a
  // Democrat and a Republican ran. Null otherwise (those seats can't swing).
  margin: number | null;
};

type Highlight = "all" | "flips" | "close";
type View = "seats" | "map";
type MapData = { viewBox: string; outline: string; districts: Record<string, string> };

const CLOSE_PTS = 5;
const SWING_MAX = 20;

const SHADES: Record<string, string[]> = {
  // light → dark: under 3 pts, 3–10, 10–20, 20+ (or no opponent)
  D: ["#c4e5ff", "#7cc7ff", "#2aa1ff", "#0a69bf"],
  R: ["#f8c3c5", "#ec7c81", "#d7262f", "#931219"],
};
const OTHER = "#a5a8d6";
const GOLD = "#c8a24a";
const BANNER: Record<string, string> = { D: "#1683dd", R: "#c0222a" };
const NAVY = "#1a1f8f";

function shadeIndex(absMargin: number | null): number {
  if (absMargin == null) return 3;
  if (absMargin < 3) return 0;
  if (absMargin < 10) return 1;
  if (absMargin < 20) return 2;
  return 3;
}

function buildSeats(races: RaceView[], chamber: ChamberKey): Seat[] {
  return races
    .filter((r) => r.category === chamber)
    .map((race) => {
      const d = race.candidates.find((c) => c.party === "D");
      const r = race.candidates.find((c) => c.party === "R");
      const hasVotes = race.status !== "no-votes";
      return {
        race,
        district: parseInt(race.id.split("-").pop() ?? "", 10),
        leader: hasVotes ? race.candidates[0]?.party ?? null : null,
        margin: d && r && hasVotes ? 100 * (d.pct - r.pct) : null,
      };
    });
}

// Who would win the seat if every race's margin moved `swing` points toward
// Democrats (negative = toward Republicans). A seat won by a third-party
// candidate, or without both a Democrat and a Republican, doesn't change.
function partyAt(seat: Seat, swing: number): string | null {
  if (seat.margin == null || (seat.leader !== "D" && seat.leader !== "R")) return seat.leader;
  const m = seat.margin + swing;
  return m > 0 ? "D" : m < 0 ? "R" : seat.leader;
}

function colorAt(seat: Seat, swing: number): string {
  const party = partyAt(seat, swing);
  const shades = party ? SHADES[party] : undefined;
  if (!shades) return OTHER;
  return shades[shadeIndex(seat.margin == null ? null : Math.abs(seat.margin + swing))];
}

// Left-to-right order: safest Democratic seat first, safest Republican last,
// third-party seats in the middle.
function sortKey(s: Seat): number {
  if (s.margin != null && (s.leader === "D" || s.leader === "R")) return s.margin;
  if (s.leader === "D") return 1000;
  if (s.leader === "R") return -1000;
  return 0;
}

// Seat positions in a half-circle ("parliament chart"), sorted left to right.
function hemicycle(n: number, rows: number) {
  const inner = 0.4;
  const radii = Array.from({ length: rows }, (_, i) => inner + ((1 - inner) * i) / Math.max(rows - 1, 1));
  const sum = radii.reduce((a, b) => a + b, 0);
  const counts = radii.map((r) => Math.round((n * r) / sum));
  counts[rows - 1] += n - counts.reduce((a, b) => a + b, 0);
  const pts: { x: number; y: number; theta: number; r: number }[] = [];
  radii.forEach((r, i) => {
    const k = counts[i];
    for (let j = 0; j < k; j++) {
      const theta = Math.PI * (1 - (k === 1 ? 0.5 : j / (k - 1)));
      // Rounded so the server and browser agree on the exact numbers.
      const round = (v: number) => Math.round(v * 10000) / 10000;
      pts.push({ x: round(r * Math.cos(theta)), y: round(-r * Math.sin(theta)), theta, r });
    }
  });
  pts.sort((a, b) => b.theta - a.theta || a.r - b.r);
  const rowGap = (1 - inner) / Math.max(rows - 1, 1);
  const arcGap = Math.min(...radii.map((r, i) => (Math.PI * r) / Math.max(counts[i] - 1, 1)));
  return { pts, dot: Math.round(4200 * Math.min(rowGap, arcGap)) / 10000 };
}

const ROWS: Record<ChamberKey, number> = { "nc-house": 7, "nc-senate": 4 };

function tallyAt(seats: Seat[], swing: number) {
  const t = { D: 0, R: 0, other: 0 };
  for (const s of seats) {
    const p = partyAt(s, swing);
    if (p === "D") t.D++;
    else if (p === "R") t.R++;
    else t.other++;
  }
  return t;
}

const PARTY = { D: "Democrats", R: "Republicans" } as const;

function controlSentence(t: { D: number; R: number }, chamber: ChamberKey) {
  const { majority, threeFifths } = CHAMBER_RULES[chamber];
  const winner = t.D >= majority ? "D" : t.R >= majority ? "R" : null;
  if (!winner) return { party: null, text: `No majority — neither party reaches ${majority} seats` };
  const n = t[winner];
  return {
    party: winner,
    text:
      n >= threeFifths
        ? `${PARTY[winner]} hold a veto-proof supermajority (${n} seats)`
        : `${PARTY[winner]} hold the majority (${n} seats), ${threeFifths - n} short of veto-proof`,
  };
}

// The smallest shift (in margin points) that would hand `party` enough seats
// to reach `target`, or null if no shift within the slider's range would.
function shiftToReach(seats: Seat[], party: "D" | "R", target: number): number | null {
  const have = tallyAt(seats, 0)[party];
  const need = target - have;
  if (need <= 0) return null;
  const reachable = seats
    .filter((s) => s.margin != null && (s.leader === "D" || s.leader === "R") && s.leader !== party)
    .map((s) => Math.abs(s.margin!))
    .sort((a, b) => a - b);
  const gap = reachable[need - 1];
  if (gap == null || gap >= SWING_MAX) return null;
  // Smallest half-point step that clears the gap.
  const step = Math.floor(gap * 2) / 2 + 0.5;
  return party === "D" ? step : -step;
}

const fmtShift = (s: number) => (s === 0 ? "Actual result" : `${Math.abs(s).toFixed(1)} pts toward ${s > 0 ? "Democrats" : "Republicans"}`);

function seatSummary(s: Seat): string {
  const lead = s.race.candidates[0];
  if (!lead || s.leader == null) return "No votes reported";
  if (s.race.status === "unopposed") return `${lead.name} (${lead.party}) · unopposed`;
  return `${lead.name} (${lead.party}) won by ${s.race.marginPts?.toFixed(1)} pts`;
}

// A switch between a few views, with a navy highlight that slides to the
// active option. Equal-width options, and the active one is unmistakable.
function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  size = "lg",
  className = "",
}: {
  options: { value: T; title: string; sub?: string }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  size?: "lg" | "sm";
  className?: string;
}) {
  const i = Math.max(0, options.findIndex((o) => o.value === value));
  const lg = size === "lg";
  return (
    <div
      role="tablist"
      aria-label={label}
      className={`relative grid border-2 border-navy bg-white p-1 ${lg ? "rounded-xl" : "rounded-lg"} ${className}`}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      <span
        aria-hidden
        className={`absolute bottom-1 left-1 top-1 bg-navy shadow-md transition-transform duration-300 ease-out ${lg ? "rounded-lg" : "rounded-md"}`}
        style={{ width: `calc((100% - 0.5rem) / ${options.length})`, transform: `translateX(${i * 100}%)` }}
      />
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(o.value)}
            className={`relative z-10 text-center transition-colors duration-300 ${lg ? "px-3 py-2.5 sm:py-3" : "px-3 py-1.5"} ${
              active ? "text-white" : "text-navy hover:bg-badge"
            } ${lg ? "rounded-lg" : "rounded-md"}`}
          >
            <span className={`block font-bold ${lg ? "text-base sm:text-lg" : "text-sm"}`}>{o.title}</span>
            {o.sub && (
              <span className={`mt-0.5 block font-mono text-[11px] sm:text-xs ${active ? "text-skyblue" : "text-navymuted"}`}>{o.sub}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export default function ChamberExplorer({ races }: { races: RaceView[] }) {
  const [chamber, setChamber] = useState<ChamberKey>("nc-house");
  const [view, setView] = useState<View>("seats");
  const [highlight, setHighlight] = useState<Highlight>("all");
  const [swing, setSwing] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null);
  const [maps, setMaps] = useState<Partial<Record<ChamberKey, MapData>>>({});
  const [mapFailed, setMapFailed] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);

  const chamberTotals = useMemo(
    () =>
      Object.fromEntries(
        (Object.keys(CHAMBER_RULES) as ChamberKey[]).map((c) => [c, tallyAt(buildSeats(races, c), 0)])
      ) as Record<ChamberKey, ReturnType<typeof tallyAt>>,
    [races]
  );

  // Select a seat. On narrow screens the details sit below the chart, so
  // bring them into view.
  const select = (id: string) => {
    setSelected(id);
    if (window.matchMedia("(max-width: 1023px)").matches) {
      requestAnimationFrame(() => panelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    }
  };

  const rules = CHAMBER_RULES[chamber];
  const seats = useMemo(
    () => buildSeats(races, chamber).sort((a, b) => sortKey(b) - sortKey(a)),
    [races, chamber]
  );
  const byId = useMemo(() => new Map(seats.map((s) => [s.race.id, s])), [seats]);
  const layout = useMemo(() => hemicycle(seats.length, ROWS[chamber]), [seats.length, chamber]);

  const actual = useMemo(() => tallyAt(seats, 0), [seats]);
  const tally = useMemo(() => tallyAt(seats, swing), [seats, swing]);
  const control = controlSentence(tally, chamber);
  const changed = useMemo(
    () => (swing === 0 ? new Set<string>() : new Set(seats.filter((s) => partyAt(s, swing) !== s.leader).map((s) => s.race.id))),
    [seats, swing]
  );

  const isClose = (s: Seat) => s.margin != null && Math.abs(s.margin + swing) < CLOSE_PTS;
  const flipCount = seats.filter((s) => s.race.flip).length;
  const closeCount = seats.filter(isClose).length;
  const lit = (s: Seat) =>
    highlight === "all" || (highlight === "flips" ? s.race.flip != null : isClose(s)) || changed.has(s.race.id);

  const goals = useMemo(() => {
    const out: { party: "D" | "R"; label: string; shift: number; need: number }[] = [];
    for (const party of ["D", "R"] as const) {
      for (const [label, target] of [
        ["a majority", rules.majority],
        ["a veto-proof supermajority", rules.threeFifths],
      ] as const) {
        const shift = shiftToReach(seats, party, target);
        if (shift != null) out.push({ party, label, shift, need: target - actual[party] });
      }
    }
    return out.sort((a, b) => Math.abs(a.shift) - Math.abs(b.shift)).slice(0, 3);
  }, [seats, rules, actual]);

  const closest = useMemo(
    () =>
      seats
        .filter((s) => s.margin != null)
        .sort((a, b) => Math.abs(a.margin!) - Math.abs(b.margin!))
        .slice(0, 5),
    [seats]
  );

  // Load the lightweight district map only when someone switches to it.
  useEffect(() => {
    if (view !== "map" || maps[chamber]) return;
    let cancelled = false;
    fetch(`/maps/results-${chamber}.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((d: MapData) => !cancelled && setMaps((m) => ({ ...m, [chamber]: d })))
      .catch(() => !cancelled && setMapFailed(true));
    return () => {
      cancelled = true;
    };
  }, [view, chamber, maps]);

  const pickChamber = (c: ChamberKey) => {
    setChamber(c);
    setSelected(null);
    setHover(null);
    setSwing(0);
  };

  const onHover = (id: string, e: React.MouseEvent) => {
    const box = boxRef.current?.getBoundingClientRect();
    if (box) setHover({ id, x: e.clientX - box.left, y: e.clientY - box.top });
  };

  const selectedSeat = selected ? byId.get(selected) : undefined;
  const hoverSeat = hover ? byId.get(hover.id) : undefined;
  const map = maps[chamber];
  const seatByDistrict = useMemo(() => new Map(seats.map((s) => [s.district, s])), [seats]);

  const pct = (n: number) => `${(100 * n) / rules.seats}%`;

  return (
    <section className="rounded-xl border border-gray-200 bg-white shadow-sm">
      {/* Header + chamber switch */}
      <div className="border-b border-gray-100 px-5 pb-5 pt-5">
        <p className="section-label text-navymuted">Who controls the General Assembly</p>
        <h2 className="mt-1 font-serif text-2xl font-bold text-navy sm:text-3xl">Every seat, safest to closest</h2>
        <Segmented
          className="mt-4"
          label="Chamber"
          value={chamber}
          onChange={pickChamber}
          options={(Object.keys(CHAMBER_RULES) as ChamberKey[]).map((c) => ({
            value: c,
            title: CHAMBER_RULES[c].name,
            sub: `${CHAMBER_RULES[c].seats} seats · D ${chamberTotals[c].D} – R ${chamberTotals[c].R}`,
          }))}
        />
      </div>

      <div className="grid gap-6 p-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0">
          {/* Control summary */}
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <p className="font-mono text-3xl font-bold sm:text-4xl">
              <span className="text-democrat">D {tally.D}</span>
              <span className="mx-2 text-gray-300">·</span>
              <span className="text-republican">R {tally.R}</span>
              {tally.other > 0 && <span className="ml-2 text-lg text-navymuted">· {tally.other} other</span>}
            </p>
            <p
              className={`text-sm font-semibold ${
                control.party === "D" ? "text-democrat" : control.party === "R" ? "text-republican" : "text-navy"
              }`}
            >
              {control.text}
            </p>
          </div>

          {/* Seat bar with majority / veto-proof markers */}
          <div className="relative mt-3">
            <div className="flex h-4 overflow-hidden rounded-full bg-gray-100">
              <div className="h-full bg-democrat transition-all duration-300" style={{ width: pct(tally.D) }} />
              <div className="h-full transition-all duration-300" style={{ width: pct(tally.other), background: OTHER }} />
              <div className="ml-auto h-full bg-republican transition-all duration-300" style={{ width: pct(tally.R) }} />
            </div>
            <span aria-hidden className="absolute -top-1 left-1/2 h-6 w-0.5 -translate-x-1/2 rounded bg-navy" />
            {[rules.threeFifths, rules.seats - rules.threeFifths].map((n) => (
              <span key={n} aria-hidden className="absolute -top-1 h-6 w-0.5 rounded bg-gold" style={{ left: `calc(${pct(n)} - 1px)` }} />
            ))}
          </div>
          <div className="mt-1.5 flex flex-wrap gap-x-4 text-[11px] text-navymuted">
            <span>
              <span className="mr-1 inline-block h-2.5 w-0.5 bg-navy align-middle" />
              half · {rules.majority} seats for a majority
            </span>
            <span>
              <span className="mr-1 inline-block h-2.5 w-0.5 bg-gold align-middle" />
              {rules.threeFifths} = three-fifths, enough to override a governor&apos;s veto
            </span>
          </div>

          {/* Highlight filters + view switch */}
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["all", "All seats"],
                ["flips", `Flipped seats (${flipCount})`],
                ["close", `Close races, under ${CLOSE_PTS} pts (${closeCount})`],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                aria-pressed={highlight === k}
                onClick={() => setHighlight(k)}
                className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                  highlight === k ? "border-navy bg-navy text-white" : "border-gray-300 bg-white text-navy hover:border-navy"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <Segmented
            size="sm"
            label="View"
            value={view}
            onChange={setView}
            options={[
              { value: "seats", title: "Seat chart" },
              { value: "map", title: "District map" },
            ]}
          />
          </div>

          {/* The chart */}
          <div ref={boxRef} className="relative mt-3" onMouseLeave={() => setHover(null)}>
            {view === "seats" ? (
              <svg
                viewBox="-1.08 -1.08 2.16 1.16"
                className="mx-auto block w-full max-w-[720px]"
                role="img"
                aria-label={`${rules.name} seats: ${tally.D} Democratic, ${tally.R} Republican${
                  tally.other ? `, ${tally.other} other` : ""
                }. Every race is also listed in the full results below.`}
              >
                <line x1="0" y1="-1.07" x2="0" y2="-0.36" stroke={NAVY} strokeWidth="0.006" strokeDasharray="0.02 0.015" opacity="0.5" />
                <text x="0" y="-0.2" textAnchor="middle" fontSize="0.075" fill={NAVY} fontWeight="700" fontFamily="var(--font-ibm-plex-mono), monospace">
                  {rules.majority} TO WIN
                </text>
                <text x="0" y="-0.08" textAnchor="middle" fontSize="0.06" fill="#7a7eb8">
                  {rules.seats} seats
                </text>
                {seats.map((s, i) => {
                  const p = layout.pts[i];
                  if (!p) return null;
                  const isSel = s.race.id === selected;
                  const isHover = hover?.id === s.race.id;
                  const ring = isSel || isHover ? NAVY : changed.has(s.race.id) ? GOLD : s.race.flip && highlight === "flips" ? GOLD : null;
                  return (
                    <circle
                      key={s.race.id}
                      cx={p.x}
                      cy={p.y}
                      r={layout.dot}
                      fill={colorAt(s, swing)}
                      stroke={ring ?? "white"}
                      strokeWidth={ring ? layout.dot * 0.45 : layout.dot * 0.12}
                      opacity={lit(s) ? 1 : 0.15}
                      className="seat-dot cursor-pointer"
                      style={{ animationDelay: `${i * 6}ms` }}
                      onMouseMove={(e) => onHover(s.race.id, e)}
                      onClick={() => select(s.race.id)}
                    />
                  );
                })}
                {selectedSeat && layout.pts[seats.indexOf(selectedSeat)] && (
                  <circle
                    key={`pulse-${selectedSeat.race.id}`}
                    cx={layout.pts[seats.indexOf(selectedSeat)].x}
                    cy={layout.pts[seats.indexOf(selectedSeat)].y}
                    r={layout.dot * 1.6}
                    fill="none"
                    stroke={NAVY}
                    strokeWidth={layout.dot * 0.35}
                    className="seat-pulse"
                    pointerEvents="none"
                  />
                )}
              </svg>
            ) : map ? (
              <svg viewBox={map.viewBox} className="block w-full" role="img" aria-label={`${rules.name} district map colored by winner`}>
                <path d={map.outline} fill="#eef1f6" stroke="#cbd5e1" strokeWidth="1" />
                {Object.entries(map.districts).map(([d, path]) => {
                  const s = seatByDistrict.get(Number(d));
                  if (!s) return null;
                  return (
                    <path
                      key={d}
                      d={path}
                      fill={colorAt(s, swing)}
                      stroke="white"
                      strokeWidth="0.7"
                      strokeLinejoin="round"
                      opacity={lit(s) ? 1 : 0.15}
                      className="cursor-pointer transition-[fill,opacity] duration-300"
                      onMouseMove={(e) => onHover(s.race.id, e)}
                      onClick={() => select(s.race.id)}
                    />
                  );
                })}
                {/* Selected / hovered outlines on top, so neighbors don't cover them. */}
                {[hoverSeat, selectedSeat].map((s, i) =>
                  s && map.districts[s.district] ? (
                    <g key={i} pointerEvents="none">
                      <path d={map.districts[s.district]} fill="none" stroke="white" strokeWidth="5" strokeLinejoin="round" />
                      <path d={map.districts[s.district]} fill="none" stroke={NAVY} strokeWidth="2.2" strokeLinejoin="round" />
                    </g>
                  ) : null
                )}
                {/* Changed seats in the what-if scenario get a gold outline. */}
                {swing !== 0 &&
                  seats
                    .filter((s) => changed.has(s.race.id) && map.districts[s.district])
                    .map((s) => (
                      <path
                        key={`chg-${s.race.id}`}
                        d={map.districts[s.district]}
                        fill="none"
                        stroke={GOLD}
                        strokeWidth="2"
                        pointerEvents="none"
                      />
                    ))}
              </svg>
            ) : (
              <div className="flex aspect-[1000/395] items-center justify-center rounded-lg bg-pagebg text-sm text-navymuted">
                {mapFailed ? "The map couldn't load. Try the Seats view." : "Loading map…"}
              </div>
            )}

            {hoverSeat && hover && (
              <div
                className="pointer-events-none absolute z-10 w-60 -translate-x-1/2 -translate-y-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs shadow-lg"
                style={{ left: Math.min(Math.max(hover.x, 120), (boxRef.current?.clientWidth ?? 0) - 120), top: hover.y - 12 }}
              >
                <p className="font-serif text-sm font-bold text-navy">{hoverSeat.race.title}</p>
                <p className="mt-0.5 text-navymuted">{seatSummary(hoverSeat)}</p>
                {hoverSeat.race.flip && (
                  <p className="mt-0.5 font-semibold text-navy">
                    Flipped {hoverSeat.race.flip.from} → {hoverSeat.race.flip.to}
                  </p>
                )}
                {changed.has(hoverSeat.race.id) && (
                  <p className="mt-0.5 font-semibold" style={{ color: GOLD }}>
                    Goes {partyAt(hoverSeat, swing)} in this scenario
                  </p>
                )}
                <p className="mt-1 text-[10px] uppercase tracking-wide text-navymuted">Click for details</p>
              </div>
            )}
          </div>

          {/* Legend */}
          <div className="mt-3 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[11px] text-navymuted">
            <span className="font-semibold text-navy">Margin of victory</span>
            {(["D", "R"] as const).map((p) => (
              <span key={p} className="inline-flex items-center gap-1">
                {SHADES[p].map((c) => (
                  <span key={c} className="inline-block h-3 w-3 rounded-full" style={{ background: c }} />
                ))}
                <span className="ml-1">{p === "D" ? "Dem" : "Rep"}</span>
              </span>
            ))}
            <span>lighter = closer (under 3 · 3–10 · 10–20 · 20+ pts or unopposed)</span>
          </div>

        </div>

        {/* Detail panel */}
        <aside ref={panelRef} className="min-w-0 scroll-mt-24 lg:sticky lg:top-24 lg:self-start">
          {selectedSeat ? (
            <div key={selectedSeat.race.id} className="seat-panel-in rounded-xl">
              <div
                className="seat-panel-banner flex items-center justify-between gap-3 rounded-t-xl px-4 py-3 text-white"
                style={{ background: BANNER[selectedSeat.leader ?? ""] ?? NAVY }}
              >
                <div>
                  <p className="font-mono text-[10px] font-bold uppercase tracking-[0.15em] opacity-80">Selected seat</p>
                  <p className="font-serif text-2xl font-bold leading-tight">District {selectedSeat.district}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  aria-label="Close seat details"
                  className="rounded-full bg-white/20 px-2.5 py-1 text-xs font-bold hover:bg-white/35"
                >
                  ✕
                </button>
              </div>
              <div className="[&>article]:rounded-t-none [&>article]:border-t-0">
                <RaceCard race={selectedSeat.race} />
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-gray-300 p-4">
              <p className="font-semibold text-navy">Click any seat or district</p>
              <p className="mt-1 text-sm text-navymuted">
                to see the candidates, vote totals, and a link to the precinct-by-precinct map.
              </p>
              <p className="section-label mt-5 text-navymuted">Closest {rules.name} races</p>
              <ul className="mt-2 space-y-1.5">
                {closest.map((s) => {
                  const lead = s.race.candidates[0];
                  const votes = lead && s.race.candidates[1] ? lead.votes - s.race.candidates[1].votes : 0;
                  return (
                    <li key={s.race.id}>
                      <button
                        type="button"
                        onClick={() => select(s.race.id)}
                        className="flex w-full items-center justify-between gap-2 rounded-md border border-gray-200 bg-white px-3 py-2 text-left text-sm transition-colors hover:border-navy"
                      >
                        <span className="flex items-center gap-2">
                          <span className="inline-block h-3 w-3 shrink-0 rounded-full" style={{ background: colorAt(s, 0) }} />
                          <span className="font-semibold text-navy">District {s.district}</span>
                        </span>
                        <span className="font-mono text-xs text-navymuted">
                          {lead?.party} by {votes.toLocaleString("en-US")} votes
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </aside>
      </div>

      <div className="px-5 pb-5">
            {/* What if */}
            <div className="rounded-lg border border-gray-200 bg-pagebg p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-semibold text-navy">What if the vote had shifted?</p>
                <p className={`font-mono text-sm font-bold ${swing > 0 ? "text-democrat" : swing < 0 ? "text-republican" : "text-navy"}`}>
                  {fmtShift(swing)}
                </p>
              </div>
              <div className="mt-3 flex items-center gap-3">
                <span className="text-xs font-bold text-republican">R</span>
                <input
                  type="range"
                  min={-SWING_MAX}
                  max={SWING_MAX}
                  step={0.5}
                  value={swing}
                  onChange={(e) => setSwing(Number(e.target.value))}
                  aria-label="Shift every race's margin toward one party"
                  className="swing-slider w-full"
                />
                <span className="text-xs font-bold text-democrat">D</span>
                <button
                  type="button"
                  onClick={() => setSwing(0)}
                  disabled={swing === 0}
                  className="rounded border border-gray-300 bg-white px-2 py-1 text-xs font-semibold text-navy disabled:opacity-40"
                >
                  Reset
                </button>
              </div>
              <p className="mt-2 text-xs text-navymuted">
                {swing === 0 ? (
                  <>Drag to move every race&apos;s margin toward one party and watch which seats change hands.</>
                ) : (
                  <>
                    {changed.size} seat{changed.size === 1 ? "" : "s"} would change hands (outlined in gold) compared with the actual
                    result of D {actual.D} – R {actual.R}.
                  </>
                )}{" "}
                A 2-point shift in the margin is about 1 voter in 100 switching sides. Races without both a Democrat and a Republican
                don&apos;t change.
              </p>
              {goals.length > 0 && (
                <div className="mt-3 flex flex-col gap-2">
                  {goals.map((g) => (
                    <button
                      key={`${g.party}-${g.label}`}
                      type="button"
                      onClick={() => setSwing(g.shift)}
                      className="group flex items-center justify-between gap-3 rounded-md border border-gray-200 bg-white px-3 py-2 text-left text-xs transition-colors hover:border-navy"
                    >
                      <span>
                        <span className={`font-bold ${g.party === "D" ? "text-democrat" : "text-republican"}`}>{PARTY[g.party]}</span>{" "}
                        were {g.need} seat{g.need === 1 ? "" : "s"} short of {g.label}. A {Math.abs(g.shift).toFixed(1)}-pt shift
                        would have done it.
                      </span>
                      <span className="shrink-0 font-semibold text-navy group-hover:text-skyblue">Show me →</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
      </div>
    </section>
  );
}
