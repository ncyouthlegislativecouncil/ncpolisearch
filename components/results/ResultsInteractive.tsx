"use client";

import type { ReactNode } from "react";
import ChamberExplorer from "./ChamberExplorer";
import ResultsExplorer from "./ResultsExplorer";
import type { RaceView } from "../../lib/elections";

// The results page's interactive parts share one copy of the race data, so
// it's sent to the browser once rather than once per component.
export default function ResultsInteractive({ races, children }: { races: RaceView[]; children?: ReactNode }) {
  return (
    <>
      <ChamberExplorer races={races} />
      {children}
      <section className="mt-10">
        <p className="section-label text-navymuted">Every race</p>
        <h2 className="mb-4 mt-1 font-serif text-2xl font-bold text-navy sm:text-3xl">Search all {races.length} races</h2>
        <ResultsExplorer races={races} />
      </section>
    </>
  );
}
