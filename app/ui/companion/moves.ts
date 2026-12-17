/**
 * The moves of the creature on the main screen, for anyone who wants to ask
 * it for one (the app SDK's `sdk.even`, apps/evenhub/sdk/host.ts). Whoever
 * draws that creature registers itself here. Faceclaw does not, so on the
 * phone there is none.
 *
 * Pure (no NativeScript imports), so it runs under node tests.
 */
/** A box on the app's own screen, in its canvas pixels, and what Even may do with it (sdk.even.bring, away, point, pat). */
export type CompanionBox = { x: number; y: number; w: number; h: number };
export type CompanionBoxKind = "bring" | "away" | "point" | "pat";

export type CompanionMoves = {
  /** The moves it can do, by name. */
  names(): readonly string[];
  /** Does one move. Resolves true when it was played to its end, false when it was not done (off, busy, not on screen). */
  perform(name: string): Promise<boolean>;
  /**
   * Does something with a box of the app: brings it in, takes it away, points at it or pats it. `by` is how (hang, pull, push, nibble, helpers), `edge` where
   * from or to (top, right). Resolves true when it was done to its end, false when it was not (the app shows or removes the box at once either way). Optional.
   */
  withBox?(kind: CompanionBoxKind, box: CompanionBox, by: string, edge: string): Promise<boolean>;
};

let current: CompanionMoves | null = null;

/** Register the creature that does the moves, or null when it goes away. */
export function setCompanionMoves(mover: CompanionMoves | null): void {
  current = mover;
}

/** The registered creature, or null when nobody registered. */
export function companionMoves(): CompanionMoves | null {
  return current;
}
