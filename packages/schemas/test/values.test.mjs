import assert from 'node:assert/strict';
import test from 'node:test';
import {
  hasOnlyKeys,
  isCalendarMonth,
  isIsoTimestamp,
  isRecord,
  nextMonthOf,
  previousMonthOf,
} from '../dist/index.js';

test('month helpers accept only month starts and cross year boundaries', () => {
  assert.equal(isCalendarMonth('2026-08-01'), true);
  for (const value of ['2026-08-02', '2026-13-01', '2026-08', '', null, 202608])
    assert.equal(isCalendarMonth(value), false);
  assert.equal(previousMonthOf('2026-01-01'), '2025-12-01');
  assert.equal(previousMonthOf('2026-03-01'), '2026-02-01');
  assert.equal(nextMonthOf('2026-12-01'), '2027-01-01');
  assert.equal(nextMonthOf('2026-01-01'), '2026-02-01');
});

test('validation helpers reject values of the wrong shape', () => {
  assert.equal(isIsoTimestamp('2026-08-01T00:00:00Z'), true);
  for (const value of ['2026-08-01', 'Tuesday', null])
    assert.equal(isIsoTimestamp(value), false);
  assert.equal(isRecord({}), true);
  for (const value of [null, [], 'text']) assert.equal(isRecord(value), false);
  assert.equal(hasOnlyKeys({ month: 1 }, ['month', 'limit']), true);
  assert.equal(hasOnlyKeys({ month: 1, sql: 2 }, ['month']), false);
});
