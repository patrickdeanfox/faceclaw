/**
 * The moves of the creature on the main screen, for anyone who wants to ask
 * it for one (the app SDK's `sdk.even`, apps/evenhub/sdk/host.ts). Whoever
 * draws that creature registers itself here. Faceclaw does not, so on the
 * phone there is none.
 *
 * Pure (no NativeScript imports), so it runs under node tests.
 */
export type CompanionMoves = {
  /** The moves it can do, by name. */
  names(): readonly string[];
  /** Does one move. Resolves true when it was played to its end, false when it was not done (off, busy, not on screen). */
  perform(name: string): Promise<boolean>;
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
