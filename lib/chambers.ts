// Seat counts and vote thresholds for the NC General Assembly. Safe to import
// from client components (no data loading here).
export const CHAMBER_RULES = {
  "nc-house": { seats: 120, majority: 61, threeFifths: 72, name: "NC House" },
  "nc-senate": { seats: 50, majority: 26, threeFifths: 30, name: "NC Senate" },
} as const;

export type ChamberKey = keyof typeof CHAMBER_RULES;
