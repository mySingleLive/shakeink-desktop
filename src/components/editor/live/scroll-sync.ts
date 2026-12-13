/**
 * docs/630 WYS-18 (design v15): split-view scroll sync by source position. The block at the leader's top edge and the
 * follower's block for the same source line form one unit (their line ranges' union), so a table (several source lines
 * on one side, one rendered block on the other) or collapsed blank lines still line up. The follower shows the same
 * relative offset inside that unit. Top and bottom stay together.
 */
export interface LineBlock { from: number; to: number }
export interface SyncInput {
  /** Leader scroll position in its document coordinates (scrollTop minus the document's top inset). */
  leaderTop: number
  leaderMax: number
  followerMax: number
  /** Source-line range of the leader block at a height. */
  leaderBlockAt(height: number): LineBlock
  /** Source-line range of the follower block holding a source line. */
  followerBlockAt(line: number): LineBlock
  /** [top, bottom] of the union of blocks covering source lines from..to, in each side's coordinates. */
  leaderSpan(from: number, to: number): [number, number]
  followerSpan(from: number, to: number): [number, number]
}

export function syncTarget(s: SyncInput): number {
  if (s.leaderTop <= 0) return 0
  if (s.leaderTop >= s.leaderMax - 1) return s.followerMax
  const a = s.leaderBlockAt(Math.max(0, s.leaderTop)), b = s.followerBlockAt(a.from)
  const from = Math.min(a.from, b.from), to = Math.max(a.to, b.to)
  const [t1, b1] = s.leaderSpan(from, to), [t2, b2] = s.followerSpan(from, to)
  const k = b1 > t1 ? Math.min(1, Math.max(0, (s.leaderTop - t1) / (b1 - t1))) : 0
  return Math.max(0, Math.min(s.followerMax, t2 + k * (b2 - t2)))
}

/** A scroll event on the follower that only echoes the position we set (no feedback loop). */
export const isEcho = (scrollTop: number, lastSet: number | undefined) => lastSet !== undefined && Math.abs(scrollTop - lastSet) < 2
