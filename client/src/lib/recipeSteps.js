// The working side of a recipe card: switching an amount's unit, what each step
// uses, and how much of each ingredient is left as steps are checked off.
import { parseAmount } from '../components/admin/amounts.js';

// Same units as server/lib/catalog.js (a test keeps them in step).
export const UNITS = {
  tsp: ['volume', 4.92892], tbsp: ['volume', 14.7868], 'fl oz': ['volume', 29.5735], cup: ['volume', 236.588],
  pint: ['volume', 473.176], quart: ['volume', 946.353], 'half gallon': ['volume', 1892.706], gallon: ['volume', 3785.41],
  ml: ['volume', 1], l: ['volume', 1000],
  oz: ['weight', 28.3495], lb: ['weight', 453.592], g: ['weight', 1], kg: ['weight', 1000],
  each: ['count', 1], dozen: ['count', 12]
};
export const dimensionOf = (unit) => UNITS[unit]?.[0] || '';

// value in `from`, as an amount in `to`. Between weight and volume it needs the
// item's conversion factor (gramsPerMl). Null when it can't be done.
export function convert(value, from, to, item) {
  const [a, b] = [UNITS[from], UNITS[to]];
  if (!a || !b || !Number.isFinite(value)) return null;
  if (a[0] === b[0]) return (value * a[1]) / b[1];
  const factor = Number(item?.gramsPerMl);
  if (!(factor > 0)) return null;
  if (a[0] === 'weight' && b[0] === 'volume') return (value * a[1]) / factor / b[1];
  if (a[0] === 'volume' && b[0] === 'weight') return (value * a[1] * factor) / b[1];
  return null;
}

// The unit that reads best for a volume: cups, then tablespoons, then teaspoons.
export function spoonUnit(value, from, item) {
  const ml = convert(value, from, 'ml', item);
  if (ml == null) return null;
  if (ml >= 59) return 'cup';
  return ml >= 14 ? 'tbsp' : 'tsp';
}

// Lines saved before they had ids get l1, l2... (as the server does).
export function withLineIds(lines = []) {
  const taken = new Set(lines.map((line) => line.id).filter(Boolean));
  return lines.map((line, index) => {
    if (line.id) return line;
    let n = index + 1;
    while (taken.has(`l${n}`)) n += 1;
    taken.add(`l${n}`);
    return { ...line, id: `l${n}` };
  });
}
export const newLineId = () => Math.random().toString(36).slice(2, 10);

// ---- What a step uses, read from its words when nobody has set it ----
// Words that describe rather than name an ingredient ("until golden brown").
const DESCRIBING = new Set(['extract', 'powder', 'pure', 'fresh', 'unsalted', 'salted', 'whole', 'heavy', 'dark', 'light', 'brown', 'white', 'black', 'ground', 'large', 'small', 'sweet', 'golden', 'granulated', 'powdered', 'chopped', 'crushed', 'dry', 'dried', 'raw', 'organic', 'base', 'mix', 'sauce', 'roasted', 'toasted', 'baking', 'baked', 'cold', 'warm', 'hot', 'and', 'the', 'with', 'for', 'all', 'purpose']);
const plain = (text) => ` ${String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9%./ ]+/g, ' ').replace(/\.(?!\d)/g, ' ').replace(/\s+/g, ' ').trim()} `;
const stem = (word) => (word.length > 3 ? word.replace(/ies$/, 'y').replace(/(?<=[^s])s$/, '') : word);
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const EVERYTHING = / (all (of )?(the )?ingredients|(all )?(the )?(other|remaining) ingredients|rest of the ingredients|(add|in|with) (all )?the rest(?! of)|everything else|(combine|add|mix|blend|whisk) everything) /;
const UNIT_WORDS = { gram: 'g', grams: 'g', teaspoon: 'tsp', teaspoons: 'tsp', tablespoon: 'tbsp', tablespoons: 'tbsp', cups: 'cup', ounce: 'oz', ounces: 'oz', pound: 'lb', pounds: 'lb', lbs: 'lb', pints: 'pint', quarts: 'quart', gallons: 'gallon' };

function phrasesFor(lines, nameOf) {
  const tokens = lines.map((line) => plain(nameOf(line).replace(/\([^)]*\)/g, '')).trim().split(' ').filter(Boolean));
  const counts = new Map();
  tokens.forEach((list) => new Set(list.map(stem)).forEach((word) => counts.set(word, (counts.get(word) || 0) + 1)));
  return tokens.map((list) => {
    const single = list.filter((word) => word.length >= 3 && /^[a-z]+$/.test(word) && !DESCRIBING.has(word) && counts.get(stem(word)) === 1);
    return [list.join(' '), ...single].filter(Boolean);
  });
}

// Where a phrase is named in a step: { amount, unit, rest } or null.
function mention(text, phrases) {
  for (const phrase of phrases) {
    const word = `${escape(stem(phrase))}(?:s|es)?`;
    // "Cream the butter" and "ice cream" aren't the cream.
    const guard = phrase === 'cream' ? [`(?<! ice) `, ` (?!the |together |until )`] : [' ', ' '];
    const found = new RegExp(`${guard[0]}${word}${guard[1]}`).exec(text);
    if (!found) continue;
    const before = text.slice(0, found.index + 1);
    const measured = /(\d+[ -]\d+\/\d+|\d+\/\d+|\d*\.\d+|\d+) ?(half gallon|fl oz|[a-z]+) (?:of )?(?:the )?(?:[a-z%0-9]+ ){0,2}$/.exec(before);
    const unit = measured ? UNIT_WORDS[measured[2]] || measured[2] : '';
    return {
      amount: UNITS[unit] ? parseAmount(measured[1]) : null,
      unit: UNITS[unit] ? unit : '',
      rest: / (rest of|remaining|remainder of) (?:the )?(?:[a-z%0-9]+ ){0,2}$/.test(before)
    };
  }
  return null;
}

// For each step, what it uses: [{ lineId, quantity, inferred }], quantity in the
// ingredient line's own unit (null: some of it, amount not known).
export function stepUses(lines, steps, itemOf) {
  const total = new Map(lines.map((line) => [line.id, parseAmount(line.quantity)]));
  const lineById = new Map(lines.map((line) => [line.id, line]));
  const out = steps.map(() => []);
  // Set by hand: measured amounts first, then a blank is whatever they leave.
  const measured = new Map();
  steps.forEach((step, index) => (step.uses || []).forEach((use) => {
    const line = lineById.get(use.lineId);
    if (!line) return;
    const blank = use.quantity === '' || use.quantity == null;
    const quantity = blank ? null : convert(parseAmount(use.quantity), use.unit, line.unit, itemOf(line));
    out[index].push({ lineId: line.id, quantity, rest: blank, inferred: false });
    if (quantity != null) measured.set(line.id, (measured.get(line.id) || 0) + quantity);
  }));
  const restBySomeone = new Set(out.flat().filter((use) => use.rest).map((use) => use.lineId));

  // Steps nobody has set: from their words, sharing what the set steps leave.
  const phrases = phrasesFor(lines, (line) => itemOf(line)?.name || '');
  const phraseOf = new Map(lines.map((line, index) => [line.id, phrases[index]]));
  const left = new Map(lines.map((line) => [line.id, Math.max(0, total.get(line.id) - (measured.get(line.id) || 0))]));
  const twice = new Set(lines.map((line) => line.itemId).filter((id, index, all) => id && all.indexOf(id) !== index));
  const texts = steps.map((step) => plain(step.text));
  texts.forEach((text, index) => {
    if (steps[index].uses?.length) return;
    const [main, except = ''] = text.split(/(?<= )(?:except|but not)(?= )/);
    const everything = EVERYTHING.test(main);
    for (const line of lines) {
      const remaining = left.get(line.id);
      const found = mention(main, phraseOf.get(line.id));
      if (!found && !(everything && !mention(` ${except} `.replace(/\s+/g, ' '), phraseOf.get(line.id)))) continue;
      if (remaining === 0) continue;
      const amount = found?.amount != null ? convert(found.amount, found.unit, line.unit, itemOf(line)) : null;
      // Listed on two lines (60 ml and 80 ml of milk): the amount says which one.
      if (twice.has(line.itemId) && !everything && !(amount != null && Math.abs(amount - remaining) <= remaining * 0.05)) continue;
      const later = texts.slice(index + 1).some((next) => mention(next, phraseOf.get(line.id)));
      // Another step was set to use all that's left, so only a clear amount counts here.
      if (restBySomeone.has(line.id) && !(amount != null && amount < remaining * 0.98)) continue;
      let quantity = remaining;
      if (amount != null && amount < remaining * 0.98) quantity = amount;
      // Marked divided, more of it still to come, and no amount we can read.
      else if (line.divided && found && !found.rest && later && amount == null) quantity = null;
      out[index].push({ lineId: line.id, quantity, inferred: true });
      if (quantity != null) left.set(line.id, remaining - quantity < remaining * 0.001 ? 0 : remaining - quantity);
    }
  });
  const restTaken = new Set();
  out.forEach((uses) => uses.forEach((use) => {
    if (!use.rest) return;
    use.quantity = restTaken.has(use.lineId) ? 0 : left.get(use.lineId);
    restTaken.add(use.lineId);
  }));
  return out;
}

// Each ingredient line now, given which steps are done:
// { [lineId]: { state: 'todo' | 'some' | 'done', left, steps } }; left is in the
// line's own unit, or null when a step's amount isn't known.
export function lineProgress(lines, uses, doneSteps) {
  const out = {};
  for (const line of lines) {
    const total = parseAmount(line.quantity);
    const using = uses.flatMap((list, index) => list.filter((use) => use.lineId === line.id).map((use) => ({ ...use, step: index })));
    const done = using.filter((use) => doneSteps.has(use.step));
    const unknown = done.some((use) => use.quantity == null);
    const used = done.reduce((sum, use) => sum + (use.quantity || 0), 0);
    const all = using.length > 0 && done.length === using.length && using.some((use) => use.quantity == null);
    const left = all ? 0 : unknown ? null : Math.max(0, total - used);
    const state = !done.length || (used === 0 && !unknown) ? 'todo' : left != null && left <= total * 0.001 ? 'done' : 'some';
    out[line.id] = { state, left: state === 'done' ? 0 : left, steps: using.map((use) => use.step) };
  }
  return out;
}

// Lines whose steps, set by hand, use more than the recipe has.
export function overused(lines, uses) {
  return lines.filter((line) => {
    const sum = uses.flat().filter((use) => use.lineId === line.id && !use.inferred).reduce((total, use) => total + (use.quantity || 0), 0);
    return sum > parseAmount(line.quantity) * 1.005;
  });
}
