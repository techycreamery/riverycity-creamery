import assert from 'node:assert/strict';
import { test } from 'node:test';
import { YEAR, bannerIdOn, dayIn, nextShowing, nextShowings, yearRuns } from '../src/components/bannerDates.js';

const on = (text, saved) => bannerIdOn(new Date(`${text}T12:00`), saved);
const day = (date) => `${date.getMonth() + 1}/${date.getDate()}/${date.getFullYear()}`;
const span = (id, saved, from) => {
  const found = nextShowing(id, saved, new Date(`${from}T12:00`));
  return found && [day(found.from), day(found.to)];
};

test('Easter and the year’s order', () => {
  const known = { 2027: '3/28', 2028: '4/16', 2029: '4/1', 2030: '4/21', 2035: '3/25', 2038: '4/25' };
  for (const [year, date] of Object.entries(known)) assert.equal(day(dayIn({ holiday: 'easter' }, Number(year))), `${date}/${year}`);
  const cases = { '2026-12-25': 'holiday', '2026-12-26': 'newYear', '2027-01-01': 'newYear', '2027-01-11': 'newYear', '2027-01-12': 'winter', '2027-01-31': 'winter', '2027-02-01': 'valentine', '2027-02-14': 'valentine', '2027-02-15': 'winter', '2027-02-28': 'winter', '2027-03-01': 'stPatricks', '2027-03-28': 'easter', '2027-03-29': 'spring', '2027-04-25': 'spring', '2027-04-26': 'mothersDay', '2027-05-09': 'mothersDay', '2027-05-31': 'memorialDay', '2027-07-04': 'july4', '2027-08-23': 'summer', '2027-08-24': 'laborDay', '2027-09-06': 'laborDay', '2027-09-07': 'pumpkinSpice', '2027-09-30': 'pumpkinSpice', '2027-10-01': 'halloween', '2027-11-25': 'thanksgiving', '2027-11-26': 'holiday' };
  for (const [date, id] of Object.entries(cases)) assert.equal(on(date), id, date);
});

test('no gaps, and every banner shows every year', () => {
  for (let year = 2026; year < 2050; year += 1) {
    const seen = new Set();
    for (let date = new Date(year, 0, 1, 23, 59); date.getFullYear() === year; date.setDate(date.getDate() + 1)) seen.add(bannerIdOn(date));
    // Easter's latest date (April 25, 2038) runs right up to Mother's Day's banner.
    const due = YEAR.map((rule) => rule.id).filter((id) => id !== 'spring' || year !== 2038);
    assert.deepEqual([...seen].sort(), due.sort(), String(year));
  }
});

test('changed dates: a later start leaves a gap, a new end moves the next one', () => {
  const later = [{ id: 'halloween', start: { month: 10, day: 10 } }];
  assert.equal(on('2027-10-09', later), 'standard');
  assert.equal(on('2027-10-10', later), 'halloween');
  assert.deepEqual(span('halloween', later, '2027-01-01'), ['10/10/2027', '10/31/2027']);
  const longer = [{ id: 'easter', end: { holiday: 'easter', before: 7 } }];
  assert.equal(on('2027-03-22', longer), 'spring');
  const winter = [{ id: 'newYear', start: { month: 12, day: 28 } }];
  assert.equal(on('2026-12-27', winter), 'standard');
  assert.equal(on('2027-01-05', winter), 'newYear');
  assert.deepEqual(span('newYear', [], '2027-01-05'), ['12/26/2026', '1/11/2027']);
});

test('a banner can run more than once a year', () => {
  const runs = (id, saved, from) => nextShowings(id, saved, new Date(`${from}T12:00`)).map((found) => [found.run, day(found.from), day(found.to)]);
  // As on the live site: New Year's ends January 4 (saved before runs existed).
  const live = [{ id: 'newYear', end: { month: 1, day: 4 } }];
  assert.deepEqual(yearRuns('newYear', live[0]), [{ start: null, end: { month: 1, day: 4 } }]);
  assert.deepEqual(runs('winter', live, '2026-12-30'), [[0, '1/5/2027', '1/31/2027'], [1, '2/15/2027', '2/28/2027']]);
  assert.deepEqual(runs('newYear', live, '2026-12-30'), [[0, '12/26/2026', '1/4/2027']]);
  assert.deepEqual(runs('winter', live, '2027-02-20'), [[1, '2/15/2027', '2/28/2027'], [0, '1/5/2028', '1/31/2028']]);
  // A third time, in with the holidays, and a time that never shows.
  const more = [{ id: 'winter', runs: [...yearRuns('winter'), { end: { month: 12, day: 5 } }, { start: { month: 12, day: 5 }, end: { month: 12, day: 5 } }] }];
  assert.equal(on('2027-12-05', more), 'winter');
  assert.equal(on('2027-12-06', more), 'holiday');
  assert.deepEqual(runs('winter', more, '2027-03-01').map(([run]) => run), [2, 0, 1]);
  assert.deepEqual(runs('winter', [{ id: 'winter', off: true }], '2027-01-01'), []);
  assert.equal(on('2027-02-20', [{ id: 'winter', off: true }]), 'stPatricks');
  const extra = { id: 'extra-2', extra: true, repeat: true, runs: [{ from: '2027-06-01', to: '2027-06-03' }, { from: '2027-08-01', to: '2027-08-02' }] };
  for (const [date, id] of Object.entries({ '2027-06-03': 'extra-2', '2027-06-04': 'fathersDay', '2027-08-02': 'extra-2', '2028-08-01': 'extra-2' })) assert.equal(on(date, [extra]), id, date);
});

test('a banner turned off gives its days to the next one', () => {
  const off = [{ id: 'memorialDay', off: true }];
  assert.equal(on('2027-05-10', off), 'fathersDay');
  assert.equal(nextShowing('memorialDay', off), null);
  assert.equal(on('2027-05-10', YEAR.map(({ id }) => ({ id, off: true }))), 'standard');
});

test('added banners show over the year’s on their dates', () => {
  const extra = { id: 'extra-1', extra: true, from: '2027-10-03', to: '2027-10-09', repeat: false };
  assert.equal(on('2027-10-02', [extra]), 'halloween');
  assert.equal(on('2027-10-03', [extra]), 'extra-1');
  assert.equal(on('2027-10-09', [extra]), 'extra-1');
  assert.equal(on('2027-10-10', [extra]), 'halloween');
  assert.equal(on('2028-10-05', [extra]), 'halloween');
  assert.equal(on('2028-10-05', [{ ...extra, repeat: true }]), 'extra-1');
  assert.equal(on('2027-10-05', [{ ...extra, off: true }]), 'halloween');
  assert.equal(on('2027-10-05', [{ ...extra, id: 'long', to: '2027-10-30' }, extra]), 'extra-1');
  const newYears = { ...extra, from: '2027-12-30', to: '2028-01-02', repeat: true };
  assert.equal(on('2029-01-01', [newYears]), 'extra-1');
});
