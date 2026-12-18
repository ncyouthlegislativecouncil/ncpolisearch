import {
  allBills,
  ascNullsLast,
  billById,
  compareText,
  descNullsLast,
  legislatorById,
  type BillSummary,
} from "./data/store";
import { getBillVoteSummary, type BillVoteSummary } from "./votes";
import { currentMemberCount } from "./legislators";
import { billNumberMatch, matchesAll, parseBillNumber, parseTextQuery } from "./bill-query";

// All bill data comes from the committed data files (see lib/data/store.ts).
// Functions stay async with the same return shapes the database version had, so
// pages didn't need to change.

// Newest activity first; ties broken by newer bill id so results are stable.
function byNewest(a: BillSummary, b: BillSummary): number {
  return descNullsLast(a.lastActionDate, b.lastActionDate) || b.billId - a.billId;
}

// The first primary sponsor's name for each of the given bills.
function primarySponsorNames(billIds: number[]): Record<number, string> {
  const map: Record<number, string> = {};
  for (const id of billIds) {
    const s = billById(id)?.sponsors.find((sp) => sp.isPrimary === true && sp.name);
    if (s?.name) map[id] = s.name;
  }
  return map;
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

// Everything a search can match for one bill: number, title, topic, the plain-
// English summary, and the primary sponsors' names. Built once per bill.
const searchTextCache = new Map<number, string>();
function searchText(b: BillSummary): string {
  let t = searchTextCache.get(b.billId);
  if (t === undefined) {
    const sponsors = b.sponsors.filter((s) => s.isPrimary === true && s.name).map((s) => s.name);
    t = [b.billNumber, b.title, b.topic, b.aiSummary, ...sponsors].filter(Boolean).join(" \n ");
    searchTextCache.set(b.billId, t);
  }
  return t;
}

// How well each bill matches a search. Higher is better; bills not in the map
// don't match at all.
//   4  the exact bill number ("HB 958" -> H958)
//   3  a bill number starting with what was typed ("H95" -> H958)
//   2  every search word is in the title
//   1  every search word is somewhere in the number, title, topic, summary or sponsor
// A bill-number search that finds nothing ("2026") falls back to a word search.
function scoreBills(bills: BillSummary[], raw: string, allowPrefix: boolean): Map<number, number> {
  const scores = new Map<number, number>();
  const num = parseBillNumber(raw);
  if (num) {
    for (const b of bills) {
      const m = billNumberMatch(b.billNumber, num);
      if (m === "exact") scores.set(b.billId, 4);
      else if (m === "prefix" && allowPrefix) scores.set(b.billId, 3);
    }
    if (scores.size) return scores;
  }
  const q = parseTextQuery(raw);
  for (const b of bills) {
    if (matchesAll(b.title ?? "", q)) scores.set(b.billId, 2);
    else if (matchesAll(searchText(b), q)) scores.set(b.billId, 1);
  }
  return scores;
}

// Best match first, newest first among equally good matches.
function byScoreThenNewest(scores: Map<number, number>) {
  return (a: BillSummary, b: BillSummary) =>
    (scores.get(b.billId) ?? 0) - (scores.get(a.billId) ?? 0) || byNewest(a, b);
}

// Every bill id, for pre-building all /bills/[id] pages as static HTML.
export async function getAllBillIds(): Promise<number[]> {
  return allBills().map((b) => b.billId);
}

// Homepage "What's Moving in Raleigh" feed with a deliberate featured pick.
// The large featured slot should hold the BIGGEST and NEWEST bill: among the
// most recently active bills, the one with the most substantial text (a proxy
// for major legislation over short procedural resolutions) that already has an
// AI summary, so the featured card reads richly. The remaining cards are simply
// the newest bills, minus whichever one we featured (no duplicate).
export async function getHomeFeed(gridSize = 5) {
  // RECENT_WINDOW bounds "newest" so we never feature a stale giant bill that
  // hasn't moved in months.
  const RECENT_WINDOW = 40;
  const window = [...allBills()]
    .sort(byNewest)
    .slice(0, RECENT_WINDOW)
    .map((b) => ({
      billId: b.billId,
      billNumber: b.billNumber,
      title: b.title,
      status: b.status,
      chamber: b.chamber,
      lastAction: b.lastAction,
      lastActionDate: b.lastActionDate,
      aiSummary: b.aiSummary,
      textLen: b.textLength,
    }));

  // Prefer already-analyzed bills for the featured slot; fall back to the whole
  // window if none in it have a summary yet.
  const analyzed = window.filter((b) => b.aiSummary && b.aiSummary.trim() !== "");
  const pool = analyzed.length ? analyzed : window;
  const featured =
    [...pool].sort((a, b) => {
      if (b.textLen !== a.textLen) return b.textLen - a.textLen; // biggest first
      return (b.lastActionDate ?? "").localeCompare(a.lastActionDate ?? ""); // then newest
    })[0] ?? null;

  // Grid: the newest bills, excluding whatever we featured.
  const rest = window
    .filter((b) => !featured || b.billId !== featured.billId)
    .slice(0, gridSize);

  const shown = featured ? [featured, ...rest] : rest;
  const sponsorMap = primarySponsorNames(shown.map((r) => r.billId));
  const withSponsor = <T extends { billId: number }>(b: T) => ({
    ...b,
    sponsor: sponsorMap[b.billId] ?? null,
  });

  return {
    featured: featured ? withSponsor(featured) : null,
    recent: rest.map(withSponsor),
  };
}

// Homepage stats bar. Statuses are stored as LegiScan numeric codes:
// "1" = Introduced, "4" = Passed (i.e. enacted/chaptered into law).
export type HomeStats = {
  totalBills: number;
  introduced: number;
  enacted: number;
  legislators: number;
};

export async function getHomeStats(): Promise<HomeStats> {
  const bills = allBills();
  return {
    totalBills: bills.length,
    introduced: bills.filter((b) => b.status === "1").length,
    enacted: bills.filter((b) => b.status === "4").length,
    // Only the CURRENT member per district (120 House + 50 Senate = 170),
    // matching the /legislators roster — departed members from mid-session
    // turnover are still on file and would otherwise overcount.
    legislators: currentMemberCount(),
  };
}

// Most recently updated bills for the homepage activity ticker.
export async function getTickerBills(limit = 20) {
  return [...allBills()]
    .sort(byNewest)
    .slice(0, limit)
    .map((b) => ({
      billId: b.billId,
      billNumber: b.billNumber,
      title: b.title,
      lastAction: b.lastAction,
      lastActionDate: b.lastActionDate,
    }));
}

export async function getBill(billId: number) {
  const b = billById(billId);
  if (!b) return null;
  const { sponsors: _sponsors, ...bill } = b; // eslint-disable-line @typescript-eslint/no-unused-vars
  return bill;
}

export async function getBillSponsors(billId: number) {
  const rows = (billById(billId)?.sponsors ?? []).map((s) => {
    // Joined from the roster so sponsor cards can show a photo + role/district.
    const leg = s.peopleId != null ? legislatorById(s.peopleId) : undefined;
    return {
      peopleId: s.peopleId,
      name: s.name,
      party: s.party,
      isPrimary: s.isPrimary,
      imageUrl: leg?.imageUrl ?? null,
      role: leg?.role ?? null,
      district: leg?.district ?? null,
    };
  });

  return {
    sponsors: rows.filter((r) => r.isPrimary),
    cosponsors: rows.filter((r) => !r.isPrimary),
  };
}

// Lightweight typeahead search for the compare-page panels. Same matching as
// the /bills search; bill-number prefixes count too since people type as they go.
export type BillSearchResult = {
  billId: number;
  billNumber: string | null;
  title: string | null;
  chamber: string | null;
  status: string | null;
};

export async function searchBillsLite(q: string, limit = 8): Promise<BillSearchResult[]> {
  const term = q.trim();
  if (!term) return [];

  const bills = allBills();
  const scores = scoreBills(bills, term, true);
  return bills
    .filter((b) => scores.has(b.billId))
    .sort(byScoreThenNewest(scores))
    .slice(0, limit)
    .map((b) => ({
      billId: b.billId,
      billNumber: b.billNumber,
      title: b.title,
      chamber: b.chamber,
      status: b.status,
    }));
}

// Everything one side of the comparison view needs about a bill.
export type CompareBill = {
  billId: number;
  billNumber: string | null;
  title: string | null;
  status: string | null;
  chamber: string | null;
  lastAction: string | null;
  lastActionDate: string | null;
  url: string | null;
  aiSummary: string | null;
  aiProArguments: string | null;
  aiConArguments: string | null;
  primarySponsor: { peopleId: number | null; name: string | null; party: string | null } | null;
  vote: BillVoteSummary | null;
};

export async function getBillForCompare(billId: number): Promise<CompareBill | null> {
  const bill = await getBill(billId);
  if (!bill) return null;

  const [{ sponsors }, vote] = await Promise.all([
    getBillSponsors(billId),
    getBillVoteSummary(billId),
  ]);

  const primary = sponsors.find((s) => s.isPrimary) ?? sponsors[0] ?? null;

  return {
    billId: bill.billId,
    billNumber: bill.billNumber,
    title: bill.title,
    status: bill.status,
    chamber: bill.chamber,
    lastAction: bill.lastAction,
    lastActionDate: bill.lastActionDate,
    url: bill.url,
    aiSummary: bill.aiSummary,
    aiProArguments: bill.aiProArguments,
    aiConArguments: bill.aiConArguments,
    primarySponsor: primary
      ? { peopleId: primary.peopleId, name: primary.name, party: primary.party }
      : null,
    vote,
  };
}

export type BillFilters = {
  search?: string;
  chamber?: string;
  status?: string;
  party?: string; // "Republican" | "Democrat" | "Bipartisan"
  topic?: string;
  sort?: string; // "relevance" (default when searching) | "newest" (default otherwise) | "oldest" | "title"
  page?: number;
  pageSize?: number;
};

// Bipartisan requires REAL cross-party support, not just one token sponsor from
// the minority side: at least this many sponsors from each party (calibrated
// against H1104, 7 Democrat / 16 Republican sponsors, and H1200, 18 Democrat /
// 15 Republican — both comfortably clear this bar).
const MIN_BIPARTISAN_SPONSORS = 5;

export async function getBills(filters: BillFilters) {
  const { search, chamber, status, party, topic, page = 1, pageSize = 24 } = filters;
  const term = search?.trim() ?? "";
  const sort = filters.sort ?? (term ? "relevance" : "newest");

  // An exact bill number shows just that bill; prefixes only matter while typing
  // in the small pickers, not on the full results page.
  const scores = term ? scoreBills(allBills(), term, false) : null;

  let matches = allBills().filter((b) => {
    if (scores && !scores.has(b.billId)) return false;
    if ((chamber === "H" || chamber === "S") && b.chamber !== chamber) return false;
    if (status && b.status !== status) return false;
    if (topic && b.topic !== topic) return false;
    // "Republican"/"Democrat" match the bill's primary sponsor's party — the
    // same party BillCard displays as "Introduced by".
    if (party === "Republican" || party === "Democrat") {
      const code = party === "Republican" ? "R" : "D";
      if (!b.sponsors.some((s) => s.isPrimary === true && s.party === code)) return false;
    } else if (party === "Bipartisan") {
      const dems = b.sponsors.filter((s) => s.party === "D").length;
      const reps = b.sponsors.filter((s) => s.party === "R").length;
      if (dems < MIN_BIPARTISAN_SPONSORS || reps < MIN_BIPARTISAN_SPONSORS) return false;
    }
    return true;
  });

  matches = [...matches].sort(
    sort === "oldest"
      ? (a, b) => ascNullsLast(a.lastActionDate, b.lastActionDate) || a.billId - b.billId
      : sort === "title"
        ? (a, b) => compareText(a.title ?? "", b.title ?? "") || a.billId - b.billId
        : sort === "relevance" && scores
          ? byScoreThenNewest(scores)
          : byNewest
  );

  const total = matches.length;
  const rows = matches.slice((page - 1) * pageSize, page * pageSize).map((b) => ({
    // Only what the result cards display — the old database version sent every
    // column (including full bill text) to the browser on each page view.
    billId: b.billId,
    billNumber: b.billNumber,
    title: b.title,
    status: b.status,
    chamber: b.chamber,
    lastAction: b.lastAction,
    lastActionDate: b.lastActionDate,
    aiSummary: b.aiSummary,
    topic: b.topic,
  }));
  const sponsorMap = primarySponsorNames(rows.map((r) => r.billId));

  return { bills: rows, total, sponsorMap, page, pageSize };
}

// For the /write page's pickers: every bill, newest first.
export function getBillsForPicker(): { id: number; n: string; t: string }[] {
  return [...allBills()].sort(byNewest).map((b) => ({ id: b.billId, n: b.billNumber ?? "", t: b.title ?? "" }));
}

