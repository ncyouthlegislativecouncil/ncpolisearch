import NextLink from "next/link";
import type { ComponentProps } from "react";

// Site-wide Link with background prefetching turned OFF.
//
// next/link normally downloads every page a visible link points to, in the
// background, so a click feels instant. Every one of those downloads is an
// ISR read on Vercel, and bots that run JavaScript trigger them too: one bill
// page with a vote breakdown could prefetch 100+ legislator profiles. That
// pushed us past the Hobby plan's ISR read and Fast Origin Transfer limits.
// Clicks still work exactly the same; the page just loads when clicked.
//
// Use this instead of next/link everywhere. Pass prefetch={true} only for a
// link where the instant click is worth the cost.
export default function Link(props: ComponentProps<typeof NextLink>) {
  return <NextLink prefetch={false} {...props} />;
}
