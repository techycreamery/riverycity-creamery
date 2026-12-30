// Which home page banner shows on which day. The pictures and words are in
// homeBanners.js; staff change both in the back office (Website → Banners).
//
// The year's banners follow one another: each shows from the day after the one
// before it ends, through its own last day. A banner can run more than once a year:
// each run has its own last day and takes its place in the same order. A run can be
// given a later first day; the everyday banner fills the gap. Added banners have
// their own dates and show instead of the year's banner on those days.

// weekday: 0 is Sunday. n: 1 is the first in the month, -1 the last.
function nthWeekday(year, month, weekday, n) {
  if (n < 0) {
    const last = new Date(year, month, 0);
    return new Date(year, month - 1, last.getDate() - ((last.getDay() - weekday + 7) % 7));
  }
  const first = new Date(year, month - 1, 1);
  return new Date(year, month - 1, 1 + ((weekday - first.getDay() + 7) % 7) + (n - 1) * 7);
}

// Easter Sunday (the standard Gregorian calculation).
function easter(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const e = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - d - (c % 4)) % 7;
  const f = d + e - 7 * Math.floor((a + 11 * d + 22 * e) / 451) + 114;
  return new Date(year, Math.floor(f / 31) - 1, (f % 31) + 1);
}

// Holidays that move each year.
export const HOLIDAYS = {
  easter: { label: 'Easter Sunday', on: easter },
  mothersDay: { label: 'Mother’s Day', on: (year) => nthWeekday(year, 5, 0, 2) },
  memorialDay: { label: 'Memorial Day', on: (year) => nthWeekday(year, 5, 1, -1) },
  fathersDay: { label: 'Father’s Day', on: (year) => nthWeekday(year, 6, 0, 3) },
  laborDay: { label: 'Labor Day', on: (year) => nthWeekday(year, 9, 1, 1) },
  thanksgiving: { label: 'Thanksgiving', on: (year) => nthWeekday(year, 11, 4, 4) }
};

// The year's banners and the last day of each: a date, or days before a holiday.
// One that runs more than once a year has `runs`, each with its last day.
export const YEAR = [
  { id: 'newYear', end: { month: 1, day: 11 } },
  { id: 'winter', runs: [{ end: { month: 1, day: 31 } }, { end: { month: 2, day: 28 } }] },
  { id: 'valentine', end: { month: 2, day: 14 } },
  { id: 'stPatricks', end: { month: 3, day: 17 } },
  { id: 'easter', end: { holiday: 'easter', before: 0 } },
  { id: 'spring', end: { holiday: 'mothersDay', before: 14 } },
  { id: 'mothersDay', end: { holiday: 'mothersDay', before: 0 } },
  { id: 'memorialDay', end: { holiday: 'memorialDay', before: 0 } },
  { id: 'fathersDay', end: { holiday: 'fathersDay', before: 0 } },
  { id: 'july4', end: { month: 7, day: 4 } },
  { id: 'summer', end: { holiday: 'laborDay', before: 14 } },
  { id: 'laborDay', end: { holiday: 'laborDay', before: 0 } },
  { id: 'pumpkinSpice', end: { month: 9, day: 30 } },
  { id: 'halloween', end: { month: 10, day: 31 } },
  { id: 'thanksgiving', end: { holiday: 'thanksgiving', before: 0 } },
  { id: 'holiday', end: { month: 12, day: 25 } }
];

export const EVERYDAY = 'standard';

const midnight = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const plusDays = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

export function dayIn(rule, year) {
  if (rule.holiday) return plusDays(HOLIDAYS[rule.holiday].on(year), -(rule.before || 0));
  return new Date(year, rule.month - 1, rule.day);
}

// When a banner runs, with staff's changes: [{ start, end }]. Changes saved before a
// banner could run more than once have one start and end instead.
export function yearRuns(id, change = {}) {
  const rule = YEAR.find((entry) => entry.id === id);
  const usual = rule.runs || [{ end: rule.end }];
  const runs = change.runs || (change.end || change.start ? [{ start: change.start, end: change.end || usual[0].end }] : usual);
  return runs.map((run) => ({ start: run.start || null, end: run.end }));
}

// An added banner's dates: [{ from, to }].
export const extraRuns = (extra) => extra.runs || [{ from: extra.from, to: extra.to }];

// Every run of the year's banners that are on: [{ id, run, start, end }].
function yearRules(saved = []) {
  return YEAR.flatMap(({ id }) => {
    const change = saved.find((banner) => banner.id === id);
    return change?.off ? [] : yearRuns(id, change).map((run, index) => ({ id, run: index, ...run }));
  });
}

// Every stretch a year's banner shows around `date`: [{ id, run, from, to }], in order.
function yearSpans(rules, date) {
  const year = date.getFullYear();
  const ends = [year - 1, year, year + 1, year + 2]
    .flatMap((y) => rules.map((rule) => ({ rule, to: dayIn(rule.end, y) })))
    .sort((a, b) => a.to - b.to);
  return ends
    .map(({ rule, to }, index) => {
      let from = index ? plusDays(ends[index - 1].to, 1) : to;
      if (rule.start) {
        let start = dayIn(rule.start, to.getFullYear());
        if (start > to) start = dayIn(rule.start, to.getFullYear() - 1);
        if (start > from) from = start;
      }
      return { id: rule.id, run: rule.run, from, to };
    })
    .filter((span) => span.from <= span.to);
}

const parse = (text) => {
  const [year, month, day] = String(text || '').split('-').map(Number);
  return year && month && day ? new Date(year, month - 1, day) : null;
};

function extraSpans(extra, date) {
  return extraRuns(extra).flatMap((dates, run) => {
    const from = parse(dates.from);
    const to = parse(dates.to);
    if (!from || !to || to < from) return [];
    if (!extra.repeat) return [{ id: extra.id, run, from, to }];
    const length = Math.round((to - from) / 86400000);
    return [-1, 0, 1].map((offset) => {
      const start = new Date(date.getFullYear() + offset, from.getMonth(), from.getDate());
      return { id: extra.id, run, from: start, to: plusDays(start, length) };
    });
  });
}

// The next time each of a banner's runs shows (or the time it's showing now), soonest
// first: [{ run, from, to }]. A run that never shows is left out.
// `saved` is what the server keeps: changes to the year's banners, and added ones.
export function nextShowings(id, saved = [], date = new Date()) {
  const today = midnight(date);
  const extra = saved.find((banner) => banner.id === id && banner.extra);
  if (extra?.off) return [];
  const spans = extra ? extraSpans(extra, today) : yearSpans(yearRules(saved), today).filter((span) => span.id === id);
  const seen = new Set();
  return spans
    .filter((span) => span.to >= today)
    .sort((a, b) => a.from - b.from)
    .filter((span) => !seen.has(span.run) && seen.add(span.run));
}

export const nextShowing = (id, saved, date) => nextShowings(id, saved, date)[0] || null;

// The banner for a day. When two added ones overlap, the one that ends first shows.
export function bannerIdOn(date = new Date(), saved = []) {
  const today = midnight(date);
  const covers = (span) => span.from <= today && span.to >= today;
  const extra = saved
    .filter((banner) => banner.extra && !banner.off)
    .flatMap((banner) => extraSpans(banner, today))
    .filter(covers)
    .sort((a, b) => a.to - b.to)[0];
  return (extra || yearSpans(yearRules(saved), today).find(covers))?.id || EVERYDAY;
}
