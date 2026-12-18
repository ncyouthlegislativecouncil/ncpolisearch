// Turns what someone types into a bill search box into something we can match.
// Pure string code with no data imports, so client components (the /write page
// picker) can share it with the server-side search.

// "HB 958", "H.B. 958", "hb958", "House Bill 958", "H958", "h 958" -> H958.
// "SB 12", "Senate Bill 12", "S12" -> S12. Bare digits ("958") -> either chamber.
export type BillNumberQuery = { chamber: "H" | "S" | null; num: string };

const BILL_NUMBER_RE =
  /^(?:(h|house)|(s|senate))?\s*\.?\s*(?:b\.?|bill)?\s*(?:no\.?|number|#)?\s*0*(\d{1,4})$/;

export function parseBillNumber(raw: string): BillNumberQuery | null {
  const q = raw.trim().toLowerCase().replace(/\s+/g, " ");
  const m = q.match(BILL_NUMBER_RE);
  if (!m) return null;
  return { chamber: m[1] ? "H" : m[2] ? "S" : null, num: m[3] };
}

// Does a stored bill number ("H958") match the query exactly, or start with it
// (for type-as-you-go boxes, where "H95" is on its way to "H958")?
export function billNumberMatch(billNumber: string | null, q: BillNumberQuery): "exact" | "prefix" | null {
  if (!billNumber) return null;
  const chamber = billNumber[0]?.toUpperCase();
  const digits = billNumber.slice(1);
  if (q.chamber && chamber !== q.chamber) return null;
  if (digits === q.num) return "exact";
  if (digits.startsWith(q.num)) return "prefix";
  return null;
}

// Words that carry no meaning in a search ("bills about guns" -> "guns").
const STOPWORDS = new Set([
  "a", "an", "and", "any", "are", "about", "as", "at", "be", "by", "for", "from", "how", "in", "into",
  "is", "it", "its", "of", "on", "or", "that", "the", "this", "to", "what", "which", "with",
  "bill", "bills", "law", "laws", "nc", "north", "carolina",
]);

// Trim plurals so "phones" finds "phone", "taxes" finds "tax", "policies" finds
// "policy". Matching is by word start, so a shorter stem still finds the longer
// forms ("gun" finds "guns" and "gunshot", but not "begun").
function stem(word: string): string {
  if (word.length > 4 && word.endsWith("ies")) return word.slice(0, -3);
  if (word.length > 4 && /(ches|shes|xes|ses|zes)$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss") && !word.endsWith("us")) return word.slice(0, -1);
  return word;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export type TextQuery = { patterns: RegExp[] };

// Splits free text into words, drops filler words, and builds one
// word-start pattern per word. Every word has to appear for a bill to match.
export function parseTextQuery(raw: string): TextQuery {
  const words = raw
    .toLowerCase()
    // Everyday words for things bills name differently: summaries say
    // "phones" or "wireless devices", rarely "cell phones".
    .replace(/\b(?:cell|cellular|smart|mobile)\s*phones?\b/g, "phone")
    .replace(/[“”"’'(),;:!?]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !STOPWORDS.has(w));
  // Only filler words ("the bill")? Fall back to searching what was typed.
  const terms = words.length ? words.map(stem) : [raw.trim().toLowerCase()].filter(Boolean);
  return { patterns: terms.map((t) => new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(t)}`, "i")) };
}

export function matchesAll(text: string, q: TextQuery): boolean {
  return q.patterns.length > 0 && q.patterns.every((p) => p.test(text));
}
