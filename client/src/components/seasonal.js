// Holiday and seasonal picks for the shop page filters, plus the dates each homepage
// hero shows. Edit the lists to change what each filter shows; names must
// match the flavor names in flavorCatalog.js, and product ids the order menu.

// The Holiday filter shows from HOLIDAY_START to HOLIDAY_END each year (month/day, inclusive).
export const HOLIDAY_START = { month: 11, day: 15 };
export const HOLIDAY_END = { month: 12, day: 31 };

// Which homepage hero (Header.jsx) shows when, each year: [month, day], inclusive.
// A range may run past December 31. Any other day shows the standard hero.
export const HERO_DATES = [
  { hero: 'holiday', from: [11, 15], to: [12, 25] },
  { hero: 'newYear', from: [12, 26], to: [1, 11] },
  { hero: 'valentine', from: [1, 12], to: [2, 14] }
];

export function heroForDate(date = new Date()) {
  const today = (date.getMonth() + 1) * 100 + date.getDate();
  const match = HERO_DATES.find(({ from, to }) => {
    const start = from[0] * 100 + from[1];
    const end = to[0] * 100 + to[1];
    return start <= end ? today >= start && today <= end : today >= start || today <= end;
  });
  return match ? match.hero : 'standard';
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
