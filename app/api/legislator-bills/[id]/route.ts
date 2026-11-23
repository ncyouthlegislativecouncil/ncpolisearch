import { NextResponse } from "next/server";
import { allLegislators } from "../../../../lib/data/store";
import { getLegislatorBills } from "../../../../lib/legislators";

// A legislator's full sponsored/cosponsored bill lists, one pre-built JSON
// file per legislator. Profile pages only include the first few bills of each
// list in their HTML (keeping the pages small: every copy Vercel's CDN pulls
// from storage counts toward Fast Origin Transfer). "Show more" fetches this.
export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams() {
  return allLegislators().map((l) => ({ id: String(l.peopleId) }));
}

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const { sponsored, cosponsored } = await getLegislatorBills(Number(params.id));
  return NextResponse.json({ sponsored, cosponsored });
}
