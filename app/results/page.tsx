import type { Metadata } from "next";
import ResultsInteractive from "../../components/results/ResultsInteractive";
import FindMyPrecinct from "../../components/results/FindMyPrecinct";
import { statewideTurnout } from "../../lib/turnout";
import { CURRENT_ELECTION, raceView } from "../../lib/elections";
import AtAGlance from "../../components/results/AtAGlance";
import { electionResults } from "../../lib/data/store";

export const metadata: Metadata = {
  title: "2026 NC Election Results — NCPoliSearch",
  description:
    "Certified results for every 2026 North Carolina general election race: US Senate and House, statewide courts, the constitutional amendments, and all 170 NC House and Senate seats.",
};

export default function ResultsPage() {
  const results = electionResults(CURRENT_ELECTION);
  if (!results) {
    return (
      <main className="mx-auto max-w-3xl px-6 py-20 text-center text-navymuted">
        Election results aren&apos;t available yet.
      </main>
    );
  }

  const races = results.races.map(raceView);
  const senateRace = results.races.find((r) => r.id === "us-senate");
  const turnout = statewideTurnout(senateRace ? senateRace.candidates.reduce((n, c) => n + c.votes, 0) : 0);
  const updated = new Date(results.sourceUpdated).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/New_York",
  });

  return (
    <main className="bg-pagebg">
      <section className="border-b-4 border-[#c9a84c] bg-navy">
        <div className="mx-auto max-w-[1600px] px-5 py-10 sm:px-6 sm:py-14">
          <h1 className="font-serif text-3xl font-bold leading-tight text-white sm:text-5xl">
            2026 NC General Election Results
          </h1>
          <p className="mt-3 text-lg text-skyblue">November 3, 2026</p>
          <span className="mt-5 inline-flex items-center gap-2 rounded-full bg-[#c9a84c] px-4 py-1.5 text-sm font-bold text-navy">
            {results.certified ? (
              <>
                <svg viewBox="0 0 20 20" className="h-4 w-4" fill="currentColor" aria-hidden>
                  <path
                    fillRule="evenodd"
                    d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm3.7-9.3a1 1 0 0 0-1.4-1.4L9 10.6 7.7 9.3a1 1 0 0 0-1.4 1.4l2 2a1 1 0 0 0 1.4 0l4-4Z"
                  />
                </svg>
                Final results · Certified by the NC State Board of Elections
              </>
            ) : (
              `Unofficial results · State Board of Elections file updated ${updated}`
            )}
          </span>
        </div>
      </section>

      <div className="mx-auto max-w-[1600px] px-4 py-8 sm:px-6 sm:py-10">
        <AtAGlance results={results} turnout={turnout} />

        <div className="mt-10">
          <ResultsInteractive races={races}>
            <div className="mt-10">
              <FindMyPrecinct />
            </div>
          </ResultsInteractive>
        </div>

        <p className="mx-auto mt-12 max-w-3xl text-center text-xs italic leading-relaxed text-gray-500">
          Vote totals from the NC State Board of Elections
          {results.certified ? ", as certified" : ", unofficial until the State Board certifies them"}. NCPoliSearch
          doesn&apos;t call races: &ldquo;Won&rdquo; marks the candidate with the most votes in the
          State Board&apos;s count. &ldquo;Recount margin&rdquo; means the race is close enough that
          the trailing candidate may request a recount under NC law (within 1% of votes cast, or for
          statewide races 0.5% or 10,000 votes, whichever is less). Seat counts are based on who
          won each race. &ldquo;Battleground&rdquo; races are legislative races decided by fewer
          than 10 points. A &ldquo;flip&rdquo; is a seat where the winning candidate&apos;s party
          differs from the party that held it before the election (for NC House and Senate, the
          member serving on Election Day; for Congress, the 2024 results). The &ldquo;what if&rdquo;
          slider moves the gap between each race&apos;s Democrat and Republican by the same amount;
          it&apos;s an illustration, not a prediction. Turnout is the share of registered voters who
          voted in the top race ({turnout.map((t) => `${t.year}: ${t.top}`).join(", ")}). U = unaffiliated.
        </p>
      </div>
    </main>
  );
}
