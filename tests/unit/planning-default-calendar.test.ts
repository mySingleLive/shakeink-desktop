import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEFAULT_CALENDAR, worldlineSchema } from '../../src/lib/planning/domain'
import { axisPrecision, timeUnit } from '../../src/lib/planning/timeline'

/* docs/639 CAL-01: the calendar a panel reads before the work has any worldline. Synthetic data only. */
test('CAL-01: DEFAULT_CALENDAR equals the schema default and the timeline helpers accept it', () => {
  assert.deepEqual(DEFAULT_CALENDAR, worldlineSchema.parse({ id: 'w', name: '主世界线' }).calendar)
  assert.equal(timeUnit(DEFAULT_CALENDAR), '小时')
  assert.doesNotThrow(() => axisPrecision(240, DEFAULT_CALENDAR))
})
