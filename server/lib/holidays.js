// Major holidays with no deliveries. Change the list here.
function nthWeekday(year, month, weekday, n) {
  // month 1-12, weekday 0 (Sun) - 6 (Sat); n = 1..5, or -1 for the last one.
  if (n > 0) {
    const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
    return 1 + ((weekday - first + 7) % 7) + (n - 1) * 7;
  }
  const lastDate = new Date(Date.UTC(year, month, 0));
  return lastDate.getUTCDate() - ((lastDate.getUTCDay() - weekday + 7) % 7);
}

function easter(year) {
  // Anonymous Gregorian algorithm.
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return { month, day };
}

function holidaysFor(year) {
  const easterDay = easter(year);
  return [
    { name: 'Easter', month: easterDay.month, day: easterDay.day },
    { name: 'Memorial Day', month: 5, day: nthWeekday(year, 5, 1, -1) },
    { name: 'Independence Day', month: 7, day: 4 },
    { name: 'Labor Day', month: 9, day: nthWeekday(year, 9, 1, 1) },
    { name: 'Thanksgiving', month: 11, day: nthWeekday(year, 11, 4, 4) },
    { name: 'Christmas Eve', month: 12, day: 24 },
    { name: 'Christmas Day', month: 12, day: 25 }
  ];
}

// The holiday's name for a local calendar day ({ year, month, day }), or null.
function holidayOn({ year, month, day }) {
  return holidaysFor(year).find((holiday) => holiday.month === month && holiday.day === day)?.name || null;
}

module.exports = { holidayOn, holidaysFor };
