// Holiday and seasonal picks for the shop page filters, plus the dates each homepage
// hero shows. Edit the lists to change what each filter shows; names must
// match the flavor names in flavorCatalog.js, and product ids the order menu.

// The Holiday filter shows from HOLIDAY_START to HOLIDAY_END each year (month/day, inclusive).
export const HOLIDAY_START = { month: 11, day: 15 };
export const HOLIDAY_END = { month: 12, day: 31 };

// Dates that move each year. Each takes the year and returns that day.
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

const on = (month, day) => (year) => new Date(year, month - 1, day);
const laborDay = (year) => nthWeekday(year, 9, 1, 1);

// Homepage heroes (Header.jsx) in the order they show each year, with the last day of
// each. The next one starts the day after, so there is never a gap.
export const HERO_DATES = [
  { hero: 'newYear', until: on(1, 11) },
  { hero: 'valentine', until: on(2, 14) },
  { hero: 'stPatricks', until: on(3, 17) },
  { hero: 'easter', until: easter },
  { hero: 'mothersDay', until: (year) => nthWeekday(year, 5, 0, 2) },
  { hero: 'memorialDay', until: (year) => nthWeekday(year, 5, 1, -1) },
  { hero: 'fathersDay', until: (year) => nthWeekday(year, 6, 0, 3) },
  { hero: 'july4', until: on(7, 4) },
  // Summer ends, and Labor Day starts, two weeks before Labor Day.
  { hero: 'summer', until: (year) => { const day = laborDay(year); return new Date(year, day.getMonth(), day.getDate() - 14); } },
  { hero: 'laborDay', until: laborDay },
  { hero: 'halloween', until: on(10, 31) },
  { hero: 'thanksgiving', until: (year) => nthWeekday(year, 11, 4, 4) },
  { hero: 'holiday', until: on(12, 25) },
  { hero: 'newYear', until: on(12, 31) }
];

export function heroForDate(date = new Date()) {
  const today = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  return HERO_DATES.find(({ until }) => today <= until(date.getFullYear())).hero;
}

export const HOLIDAY_FILTER = 'Holiday';
export const SEASONAL_FILTER = 'Seasonal';

// Holiday filter: gifts and gathering-sized orders, plus wintry flavors.
const holidayProductIds = ['ice-cream-cake', 'party-box', 'ice-cream-sandwiches'];
const holidayFlavors = [
  'Candy Cane',
  "Santa's Cookie",
  'Reindeer Tracks',
  'Chocolate Peppermint Bark',
  'Ginger Snap',
  'Egg Nog',
  'Vanilla Sweet Cream',
  'Chocolate',
  'Cookies and Cream'
];

// Seasonal filter: this season's rotating flavors.
const seasonalFlavors = ['Pumpkin Spice', 'Apple Pie', 'Maple Candied Bacon', 'Cardamom', 'Snickerdoodle', 'Ricotta Fig'];

// Extra filters a product belongs to, beside its own category.
export function getSeasonalTags(product) {
  const name = product.kind === 'take-home' ? product.name : null;
  const tags = [];
  if (holidayProductIds.includes(product.id) || (name && holidayFlavors.includes(name))) {
    tags.push(HOLIDAY_FILTER);
  }
  if (name && seasonalFlavors.includes(name)) {
    tags.push(SEASONAL_FILTER);
  }
  return tags;
}
