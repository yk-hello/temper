const DAY_MS = 86_400_000

/** The first available bar on the selected UTC date, not a neighboring day. */
export function practiceStartIndex(bars: readonly { t: number }[], start: number): number {
  return bars.findIndex(({ t }) => t >= start && t < start + DAY_MS)
}

export function validPracticeAmount(amount: number): boolean {
  return Number.isFinite(amount) && amount > 0
}
