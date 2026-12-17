import { electionResults } from "./data/store";
import type { ElectionCandidate, ElectionResults, Legislator, Race, RaceCategory } from "./data/types";
import { currentMembers } from "./legislators";
import emails from "./legislator-emails.json";
import { sameLastName } from "./names";
import { CHAMBER_RULES } from "./chambers";

export const CURRENT_ELECTION = "2026-general";

// ---------------------------------------------------------------------------
// Matching ballot names to legislators
// ---------------------------------------------------------------------------

// Find the legislator on their district's ballot. Ballot names are full legal
// names ("Edward C. Goodwin") while our roster may use a nickname or a
// different hyphenation, so last names are compared loosely (lib/names.ts).
export function findOnBallot(
  legislatorName: string,
  party: string | null,
  candidates: ElectionCandidate[]
): ElectionCandidate | null {
  const hits = candidates.filter((c) => sameLastName(legislatorName, c.name));
  if (hits.length <= 1) return hits[0] ?? null;
  return hits.find((c) => c.party === party) ?? null;
}

// Sitting members, one per seat. Our roster can't yet tell when someone
// resigned mid-session (their replacement isn't in LegiScan's data until they
// sponsor or vote on something), but ncleg.gov drops a member's official email
// when they leave — so no email on file means they've already left office.
let seatHolders: Map<string, Legislator> | null = null;
function seatHolder(category: RaceCategory, district: number | null): Legislator | null {
  if (!seatHolders) {
    seatHolders = new Map();
    for (const l of currentMembers((x) => x.party != null && x.party !== "")) {
      if (!(emails as Record<string, string>)[String(l.peopleId)]) continue;
      const d = parseInt(l.district?.match(/\d+/)?.[0] ?? "", 10);
      seatHolders.set(`${l.role === "Rep" ? "nc-house" : "nc-senate"}|${d}`, l);
    }
  }
  return seatHolders.get(`${category}|${district}`) ?? null;
}

function legislativeRace(results: ElectionResults, leg: Legislator): Race | undefined {
  const category = leg.role === "Rep" ? "nc-house" : leg.role === "Sen" ? "nc-senate" : null;
  const district = parseInt(leg.district?.match(/\d+/)?.[0] ?? "", 10);
  return results.races.find((r) => r.category === category && r.district === district);
}

// ---------------------------------------------------------------------------
// Legislator profile badge
// ---------------------------------------------------------------------------

// How a sitting legislator fared in the most recent general election.
export type ElectionOutcome = {
  kind: "won" | "lost" | "leaving"; // "leaving" = wasn't on the ballot for their seat
  pct: number | null; // their share of the vote, 0..1 (won/lost only)
  unopposed: boolean;
  certified: boolean;
};

export function getElectionOutcome(leg: Legislator): ElectionOutcome | null {
  const results = electionResults(CURRENT_ELECTION);
  if (!results) return null;

  const race = legislativeRace(results, leg);
  if (!race || race.candidates.length === 0) return null;
  // Only the sitting member for this seat (see seatHolder above).
  if (seatHolder(race.category, race.district)?.peopleId !== leg.peopleId) return null;

  const total = race.candidates.reduce((n, c) => n + c.votes, 0);
  const me = findOnBallot(leg.name ?? "", leg.party, race.candidates);
  if (!me) return { kind: "leaving", pct: null, unopposed: false, certified: results.certified };

  return {
    kind: me === race.candidates[0] ? "won" : "lost",
    pct: total > 0 ? me.votes / total : null,
    unopposed: race.candidates.length === 1,
    certified: results.certified,
  };
}

// ---------------------------------------------------------------------------
// Results page
// ---------------------------------------------------------------------------

export type RaceStatus = "winner" | "recount" | "unopposed" | "passed" | "failed" | "no-votes";

export type CandidateView = ElectionCandidate & {
  pct: number; // 0..1
  leader: boolean;
  incumbent: boolean;
  profileId: number | null; // legislator profile to link, for sitting members
};

export type RaceView = {
  id: string;
  category: RaceCategory;
  title: string;
  area: string;
  status: RaceStatus;
  marginPts: number | null; // leader's margin over second place, in percentage points
  openSeat: boolean; // the sitting member isn't on the ballot
  // The leader's party differs from the party that held the seat before.
  flip: { from: string; to: string } | null;
  candidates: CandidateView[];
};

// Close enough that the trailing candidate can request a recount under NC law
// (G.S. 163-182.7): within 1% of the votes cast, or for statewide races within
// 0.5% or 10,000 votes, whichever is less.
function withinRecountMargin(race: Race, total: number, margin: number): boolean {
  if (race.statewide) return margin <= Math.min(0.005 * total, 10000);
  return margin <= 0.01 * total;
}

export function raceView(race: Race): RaceView {
  const total = race.candidates.reduce((n, c) => n + c.votes, 0);
  const [first, second] = race.candidates;
  const margin = first && second ? first.votes - second.votes : null;

  let status: RaceStatus;
  if (total === 0) status = "no-votes";
  else if (race.category === "amendments") {
    const forVotes = race.candidates.find((c) => c.name === "For")?.votes ?? 0;
    status = forVotes > total - forVotes ? "passed" : "failed";
  } else if (race.candidates.length === 1) status = "unopposed";
  else status = margin != null && withinRecountMargin(race, total, margin) ? "recount" : "winner";

  const holder =
    race.category === "nc-house" || race.category === "nc-senate" ? seatHolder(race.category, race.district) : null;
  const incumbentOnBallot = holder ? findOnBallot(holder.name ?? "", holder.party, race.candidates) : null;
  const leaderParty = total > 0 ? first?.party ?? null : null;
  const flip =
    race.previousParty && leaderParty && race.category !== "amendments" && leaderParty !== race.previousParty
      ? { from: race.previousParty, to: leaderParty }
      : null;

  return {
    id: race.id,
    category: race.category,
    title: race.title,
    area: race.area,
    status,
    marginPts: margin != null && total > 0 ? (100 * margin) / total : null,
    openSeat: Boolean(holder && !incumbentOnBallot),
    flip,
    candidates: race.candidates.map((c, i) => ({
      ...c,
      pct: total > 0 ? c.votes / total : 0,
      leader: i === 0 && total > 0 && race.category !== "amendments",
      incumbent: c === incumbentOnBallot,
      profileId: c === incumbentOnBallot && holder ? holder.peopleId : null,
    })),
  };
}

// Seats each party is leading in, for one chamber.
export type ChamberTally = { r: number; d: number; other: number; seats: number };

export function chamberTally(races: Race[], category: "nc-house" | "nc-senate"): ChamberTally {
  const tally: ChamberTally = { r: 0, d: 0, other: 0, seats: 0 };
  for (const race of races.filter((r) => r.category === category)) {
    tally.seats++;
    const leader = race.candidates[0];
    if (leader?.party === "R") tally.r++;
    else if (leader?.party === "D") tally.d++;
    else tally.other++;
  }
  return tally;
}

// The amendment totals in the shape the interactive ballot expects.
export function amendmentVotes(results: ElectionResults | null) {
  return (results?.races ?? [])
    .filter((r) => r.category === "amendments")
    .map((r) => ({
      contest: r.contest,
      for: r.candidates.find((c) => c.name === "For")?.votes ?? 0,
      against: r.candidates.find((c) => c.name === "Against")?.votes ?? 0,
    }));
}

// ---------------------------------------------------------------------------
// "The big picture" headlines
// ---------------------------------------------------------------------------

const PARTY_NAMES: Record<string, string> = {
  D: "Democrats",
  R: "Republicans",
  L: "Libertarians",
  G: "Greens",
  U: "Unaffiliated candidates",
};
export const partyPlural = (p: string | null | undefined) => (p ? PARTY_NAMES[p] ?? p : "Unknown");

export type Headline = {
  label: string;
  value: string;
  text: string;
  tone: "D" | "R" | "neutral";
  href?: string;
};

const fmtPts = (pts: number) => `${pts.toFixed(1)} points`;
const lastName = (name: string) => name.replace(/,? (Jr|Sr|II|III|IV)\.?$/i, "").split(" ").pop() ?? name;
const toneOf = (p: string | null | undefined): Headline["tone"] => (p === "D" || p === "R" ? p : "neutral");

function chamberHeadline(results: ElectionResults, category: "nc-house" | "nc-senate"): Headline {
  const rules = CHAMBER_RULES[category];
  const races = results.races.filter((r) => r.category === category);
  const tally = chamberTally(results.races, category);
  const before = new Map<string, number>();
  for (const r of races) if (r.previousParty) before.set(r.previousParty, (before.get(r.previousParty) ?? 0) + 1);
  const priorMajority = Array.from(before.entries()).find(([, n]) => n >= rules.majority)?.[0] ?? null;

  const winner = tally.d >= rules.majority ? "D" : tally.r >= rules.majority ? "R" : null;
  const flips = races.filter((r) => r.previousParty && r.candidates[0] && r.candidates[0].party !== r.previousParty).length;
  const value = `D ${tally.d} – R ${tally.r}${tally.other ? ` · ${tally.other} other` : ""}`;
  const flipText = flips ? ` ${flips} seat${flips === 1 ? "" : "s"} changed parties.` : "";
  if (!winner) {
    return { label: rules.name, value, text: `No party won a majority (${rules.majority} seats).${flipText}`, tone: "neutral" };
  }
  const n = winner === "D" ? tally.d : tally.r;
  const verb = priorMajority && priorMajority !== winner ? "took control" : "kept control";
  const veto =
    n >= rules.threeFifths
      ? `a veto-proof three-fifths (${rules.threeFifths}+)`
      : `${rules.threeFifths - n} short of the ${rules.threeFifths} needed to override a veto`;
  return {
    label: rules.name,
    value,
    text: `${partyPlural(winner)} ${verb} with ${n} of ${rules.seats} seats, ${veto}.${flipText}`,
    tone: toneOf(winner),
  };
}

export function electionHeadlines(results: ElectionResults, turnout: { year: number; kind: string; pct: number }[]): Headline[] {
  const out: Headline[] = [];
  const total = (r: Race) => r.candidates.reduce((n, c) => n + c.votes, 0);

  const senate = results.races.find((r) => r.id === "us-senate");
  if (senate && senate.candidates.length > 1) {
    const [a, b] = senate.candidates;
    const pts = (100 * (a.votes - b.votes)) / total(senate);
    const flip = senate.previousParty && a.party !== senate.previousParty;
    out.push({
      label: "US Senate",
      value: `${lastName(a.name)} (${a.party})`,
      text: `${a.name} won by ${fmtPts(pts)}${
        flip ? `, flipping the seat from ${partyPlural(senate.previousParty)}` : `, keeping the seat for ${partyPlural(a.party)}`
      }.`,
      tone: toneOf(a.party),
    });
  }

  out.push(chamberHeadline(results, "nc-house"), chamberHeadline(results, "nc-senate"));

  const house = results.races.filter((r) => r.id.startsWith("us-house-"));
  if (house.length) {
    const d = house.filter((r) => r.candidates[0]?.party === "D").length;
    const r = house.filter((r) => r.candidates[0]?.party === "R").length;
    const flips = house.filter((x) => x.previousParty && x.candidates[0]?.party !== x.previousParty).length;
    const top = d >= r ? "D" : "R";
    out.push({
      label: "US House",
      value: `D ${d} – R ${r}`,
      text: `${partyPlural(top)} won ${Math.max(d, r)} of North Carolina's ${house.length} seats in Congress${
        flips ? `; ${flips} changed parties` : ""
      }.`,
      tone: toneOf(top),
    });
  }

  const courts = results.races.filter((r) => r.category === "courts" && r.candidates.length > 1);
  if (courts.length) {
    const wins = new Map<string, number>();
    for (const c of courts) wins.set(c.candidates[0].party ?? "", (wins.get(c.candidates[0].party ?? "") ?? 0) + 1);
    const [top, n] = Array.from(wins.entries()).sort((a, b) => b[1] - a[1])[0];
    const supreme = courts.find((c) => c.id.startsWith("nc-supreme-court"));
    const supremeText = supreme
      ? ` Supreme Court: ${supreme.candidates[0].name} (${supreme.candidates[0].party}) by ${fmtPts(
          (100 * (supreme.candidates[0].votes - supreme.candidates[1].votes)) / total(supreme)
        )}.`
      : "";
    out.push({
      label: "State courts",
      value: `${partyPlural(top)} ${n} of ${courts.length}`.replace(/^Democrats/, "D").replace(/^Republicans/, "R"),
      text: `${partyPlural(top)} won ${
        n === courts.length ? "every statewide court race" : `${n} statewide court race${n === 1 ? "" : "s"}`
      }.${supremeText}`,
      tone: toneOf(top),
    });
  }

  const amendments = results.races.filter((r) => r.category === "amendments");
  if (amendments.length) {
    const shares = amendments.map((r) => (r.candidates.find((c) => c.name === "For")?.votes ?? 0) / (total(r) || 1));
    const passed = shares.filter((s) => s > 0.5).length;
    out.push({
      label: "Amendments",
      value: `${passed} of ${amendments.length} passed`,
      text:
        passed === amendments.length
          ? `Voters approved every constitutional amendment, each with at least ${Math.floor(100 * Math.min(...shares))}% of the vote.`
          : passed === 0
            ? "Voters rejected every constitutional amendment on the ballot."
            : `Voters approved ${passed} and rejected ${amendments.length - passed}.`,
      tone: "neutral",
      href: "/ballot",
    });
  }

  // Closest race with a real contest, by raw vote margin.
  const contested = results.races
    .filter((r) => r.category !== "amendments" && r.candidates.length > 1 && total(r) > 0)
    .map((r) => ({ r, margin: r.candidates[0].votes - r.candidates[1].votes }))
    .sort((a, b) => a.margin - b.margin);
  if (contested.length) {
    const { r, margin } = contested[0];
    const legislative = r.category === "nc-house" || r.category === "nc-senate";
    out.push({
      label: "Closest race",
      value: `${margin.toLocaleString("en-US")} votes`,
      text: `${r.title}: ${r.candidates[0].name} (${r.candidates[0].party}) edged out ${r.candidates[1].name} (${r.candidates[1].party}).`,
      tone: toneOf(r.candidates[0].party),
      href: legislative ? `/results/${r.id}` : undefined,
    });
  }

  const now = turnout.find((t) => t.year === 2026);
  const prevSame = turnout.filter((t) => t.year < 2026 && t.kind === now?.kind).pop();
  const pres = turnout.filter((t) => t.year < 2026 && t.kind !== now?.kind).pop();
  if (now && now.pct > 0) {
    const cmp = prevSame
      ? `${now.pct >= prevSame.pct ? "up" : "down"} from ${prevSame.pct.toFixed(1)}% in the ${prevSame.year} ${prevSame.kind.toLowerCase()}`
      : "";
    out.push({
      label: "Turnout",
      value: `${now.pct.toFixed(1)}%`,
      text: `of registered voters cast a ballot${cmp ? `, ${cmp}` : ""}${
        pres ? ` (${pres.year} ${pres.kind.toLowerCase()}: ${pres.pct.toFixed(1)}%)` : ""
      }.`,
      tone: "neutral",
    });
  }
  return out;
}
