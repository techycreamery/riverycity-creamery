// Amounts can be typed as fractions: "1/8", "1 1/2", "1.5" or "3".
export function parseAmount(text) {
  const value = String(text ?? '').trim().replace(/\s+/g, ' ');
  if (!value) return NaN;
  const mixed = value.match(/^(\d+)[ -](\d+)\/(\d+)$/);
  if (mixed) return Number(mixed[2]) && Number(mixed[3]) ? Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]) : NaN;
  const fraction = value.match(/^(\d+)\/(\d+)$/);
  if (fraction) return Number(fraction[2]) ? Number(fraction[1]) / Number(fraction[2]) : NaN;
  return /^\d*\.?\d+$|^\d+\.$/.test(value) ? Number(value) : NaN;
}

const FRACTIONS = [[1, 16], [1, 8], [3, 16], [1, 4], [1, 3], [3, 8], [1, 2], [5, 8], [2, 3], [3, 4], [7, 8]];
const SPOON_UNITS = new Set(['tsp', 'tbsp', 'cup', 'fl oz', 'pint', 'quart', 'half gallon', 'gallon', 'oz', 'lb', 'each', 'dozen']);

// Shows kitchen units as fractions (0.125 tsp -> "1/8"); grams and the like stay decimal.
export function formatAmount(value, unit) {
  const number = Number(value);
  if (value === '' || value == null || !Number.isFinite(number)) return value == null ? '' : String(value);
  if (!SPOON_UNITS.has(unit)) return String(number);
  const whole = Math.floor(number);
  const rest = number - whole;
  if (rest < 0.001) return String(whole);
  const match = FRACTIONS.find(([top, bottom]) => Math.abs(rest - top / bottom) < 0.002);
  if (!match) return String(number);
  return `${whole ? `${whole} ` : ''}${match[0]}/${match[1]}`;
}

// Turns what was typed into a number for saving; leaves it as typed if it isn't one,
// so the server can say what's wrong.
export function amountForSave(text) {
  const number = parseAmount(text);
  return Number.isFinite(number) ? number : text;
}
