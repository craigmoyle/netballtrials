/** A plan rebuilt from a later round locks every round before it, played or not. Say so before it goes live. */
export function lockedRoundsNote(playedThrough: number, lockedThrough: number): string {
  if (lockedThrough <= playedThrough) return '';
  const first = playedThrough + 1;
  const rounds = first === lockedThrough ? `Round ${first}` : `Rounds ${first}–${lockedThrough}`;
  return ` ${rounds} will be marked complete and can't be changed, so only do this once ${first === lockedThrough ? 'it has' : 'they have'} been played.`;
}
