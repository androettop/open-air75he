/**
 * What the demo keyboard's sensors show in `getField`: a magnet circling over the keys (the
 * magnetic field view), or the synthesizer's demo song since `since` (performance.now() ms).
 * Kept apart from the demo device so the synthesizer can set it without loading the demo.
 */
export const fieldScene: { song: { since: number } | null } = { song: null }
