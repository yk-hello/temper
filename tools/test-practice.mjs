import assert from 'node:assert/strict'
import { practiceStartIndex, validPracticeAmount } from '../web/src/lib/practice.ts'

const day = Date.UTC(2026, 0, 15)
const minute = 60_000
const bars = (offsets) => offsets.map((offset) => ({ t: day + offset * minute }))
assert.equal(practiceStartIndex(bars([]), day), -1)
assert.equal(practiceStartIndex(bars([-2, -1]), day), -1)
assert.equal(practiceStartIndex(bars([-1, 1440]), day), -1)
assert.equal(practiceStartIndex(bars([-1, 0, 1]), day), 1)
assert.equal(practiceStartIndex(bars([4, 5, 6]), day), 0)
assert.equal(practiceStartIndex(bars([1439]), day), 0)
assert.equal(validPracticeAmount(1000), true)
for (const amount of [Infinity, 0, -1, NaN]) assert.equal(validPracticeAmount(amount), false)
console.log('Practice date and amount checks passed')
