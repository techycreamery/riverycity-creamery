// Holiday and seasonal picks for the shop page filters, plus the holiday dates the
// homepage hero uses. Edit the lists to change what each filter shows; names must
// match the flavor names in flavorCatalog.js, and product ids the order menu.

// Shown from HOLIDAY_START to HOLIDAY_END each year (month/day, inclusive).
export const HOLIDAY_START = { month: 11, day: 15 };
export const HOLIDAY_END = { month: 12, day: 31 };

export function isHolidaySeason(date = new Date()) {
  const value = (date.getMonth() + 1) * 100 + date.getDate();
  return value >= HOLIDAY_START.month * 100 + HOLIDAY_START.day && value <= HOLIDAY_END.month * 100 + HOLIDAY_END.day;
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
  'Sweet Cream Vanilla',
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
