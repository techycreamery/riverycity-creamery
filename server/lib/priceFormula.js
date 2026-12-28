// The pricing formula language. Small and safe: it can only do arithmetic,
// comparisons and if/then/else on the values it is given. It can't reach the
// database, the server or JavaScript, so anyone allowed to edit formulas can't
// break or read anything else.
//
//   if tags has "Sorbet" then roundTo(cost * 3, 0.25)
//   else if size = "Pint" then 7.95
//   else if ounces >= 64 then endIn(cost * 3.2, 0.95)
//   else max(cost * 3.5, price)
//
// margin(cost, 70) is the price that keeps 70% of it; markup(cost, 200) is
// cost plus 200%. categoryCost is the average cost of this size across the
// products in the same product category (a base cost for the whole category).
// store, city, state, territory and groups say where the price is for.
//
// Values: numbers, "text", true/false and lists. Operators: + - * / %,
// = != < <= > >=, and, or, not, `has` (a list contains a value) and `in`
// (a value is in a list). # starts a comment. Names are case-insensitive.

const MAX_LENGTH = 4000;
const MAX_DEPTH = 60;
const MAX_STEPS = 20000;

class FormulaError extends Error {
  constructor(message, line, column) {
    super(line ? `Line ${line}: ${message}` : message);
    this.name = 'FormulaError';
    this.line = line || null;
    this.column = column || null;
    this.userFacing = true;
    this.status = 400;
  }
}

const KEYWORDS = new Set(['if', 'then', 'else', 'and', 'or', 'not', 'true', 'false', 'has', 'in']);

function tokenize(source) {
  const tokens = [];
  let i = 0;
  let line = 1;
  let lineStart = 0;
  const at = () => ({ line, column: i - lineStart + 1 });
  while (i < source.length) {
    const ch = source[i];
    if (ch === '\n') {
      line += 1;
      i += 1;
      lineStart = i;
      continue;
    }
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === '#') {
      while (i < source.length && source[i] !== '\n') i += 1;
      continue;
    }
    const pos = at();
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(source[i + 1] || ''))) {
      const match = /^(\d+\.?\d*|\.\d+)/.exec(source.slice(i));
      if (match) {
        tokens.push({ type: 'number', value: Number(match[0]), ...pos });
        i += match[0].length;
        continue;
      }
    }
    if (ch === '"' || ch === '\'' || ch === '“' || ch === '‘') {
      const close = ch === '“' ? '”' : ch === '‘' ? '’' : ch;
      let j = i + 1;
      while (j < source.length && source[j] !== close && source[j] !== '\n') j += 1;
      if (source[j] !== close) throw new FormulaError('This text is missing its closing quote.', pos.line, pos.column);
      tokens.push({ type: 'string', value: source.slice(i + 1, j), from: i, to: j + 1, ...pos });
      i = j + 1;
      continue;
    }
    const word = /^[A-Za-z_][A-Za-z0-9_]*/.exec(source.slice(i));
    if (word) {
      const lower = word[0].toLowerCase();
      tokens.push(KEYWORDS.has(lower) ? { type: 'keyword', value: lower, ...pos } : { type: 'name', value: lower, text: word[0], ...pos });
      i += word[0].length;
      continue;
    }
    const two = source.slice(i, i + 2);
    if (['<=', '>=', '!=', '==', '<>'].includes(two)) {
      tokens.push({ type: 'op', value: two === '==' ? '=' : two === '<>' ? '!=' : two, ...pos });
      i += 2;
      continue;
    }
    if ('+-*/%=<>(),[]'.includes(ch)) {
      tokens.push({ type: 'op', value: ch, ...pos });
      i += 1;
      continue;
    }
    throw new FormulaError(`"${ch}" can't be used here.`, pos.line, pos.column);
  }
  tokens.push({ type: 'end', value: '', ...at() });
  return tokens;
}

// Recursive-descent parser. Precedence, loosest first:
// if/then/else, or, and, not, comparisons (incl. has / in), + -, * / %, unary -, call/value.
function parse(source) {
  const text = String(source ?? '');
  if (!text.trim()) throw new FormulaError('Write a formula, e.g. cost * 3.');
  if (text.length > MAX_LENGTH) throw new FormulaError(`Formulas can be up to ${MAX_LENGTH} characters.`);
  const tokens = tokenize(text);
  let pos = 0;
  let depth = 0;
  const peek = () => tokens[pos];
  const next = () => tokens[pos++];
  const is = (type, value) => peek().type === type && (value === undefined || peek().value === value);
  const fail = (message, token = peek()) => {
    throw new FormulaError(message, token.line, token.column);
  };
  const expect = (type, value, message) => {
    if (!is(type, value)) fail(message || `Expected "${value}" here.`);
    return next();
  };
  const describe = (token) => (token.type === 'end' ? 'the end of the formula' : `"${token.text || token.value}"`);
  const deeper = (fn) => {
    depth += 1;
    if (depth > MAX_DEPTH) fail('This formula is nested too deeply.');
    try {
      return fn();
    } finally {
      depth -= 1;
    }
  };

  function expression() {
    return deeper(() => {
      if (is('keyword', 'if')) {
        const start = next();
        const test = expression();
        expect('keyword', 'then', `Expected "then" after the if condition, found ${describe(peek())}.`);
        const yes = expression();
        expect('keyword', 'else', `Every "if" needs an "else" (what the price is otherwise), found ${describe(peek())}.`);
        const no = expression();
        return { kind: 'if', test, yes, no, line: start.line };
      }
      return orExpr();
    });
  }
  function orExpr() {
    let left = andExpr();
    while (is('keyword', 'or')) {
      const token = next();
      left = { kind: 'logic', op: 'or', left, right: andExpr(), line: token.line };
    }
    return left;
  }
  function andExpr() {
    let left = notExpr();
    while (is('keyword', 'and')) {
      const token = next();
      left = { kind: 'logic', op: 'and', left, right: notExpr(), line: token.line };
    }
    return left;
  }
  function notExpr() {
    if (is('keyword', 'not')) {
      const token = next();
      return deeper(() => ({ kind: 'not', value: notExpr(), line: token.line }));
    }
    return comparison();
  }
  function comparison() {
    let left = additive();
    while (['=', '!=', '<', '<=', '>', '>='].includes(peek().value) && peek().type === 'op' || is('keyword', 'has') || is('keyword', 'in') || (is('keyword', 'not') && tokens[pos + 1]?.type === 'keyword' && ['in', 'has'].includes(tokens[pos + 1].value))) {
      let negate = false;
      if (is('keyword', 'not')) {
        next();
        negate = true;
      }
      const token = next();
      const node = { kind: 'compare', op: token.value, left, right: additive(), line: token.line };
      left = negate ? { kind: 'not', value: node, line: token.line } : node;
    }
    return left;
  }
  function additive() {
    let left = multiplicative();
    while (is('op', '+') || is('op', '-')) {
      const token = next();
      left = { kind: 'math', op: token.value, left, right: multiplicative(), line: token.line };
    }
    return left;
  }
  function multiplicative() {
    let left = unary();
    while (is('op', '*') || is('op', '/') || is('op', '%')) {
      const token = next();
      left = { kind: 'math', op: token.value, left, right: unary(), line: token.line };
    }
    return left;
  }
  function unary() {
    if (is('op', '-')) {
      const token = next();
      return deeper(() => ({ kind: 'negate', value: unary(), line: token.line }));
    }
    if (is('op', '+')) {
      next();
      return unary();
    }
    return primary();
  }
  function primary() {
    const token = peek();
    if (token.type === 'number' || token.type === 'string') {
      next();
      return { kind: 'value', value: token.value, line: token.line, from: token.from, to: token.to };
    }
    if (is('keyword', 'true') || is('keyword', 'false')) {
      next();
      return { kind: 'value', value: token.value === 'true', line: token.line };
    }
    if (is('op', '(')) {
      next();
      const inner = expression();
      expect('op', ')', `Missing ")" — found ${describe(peek())}.`);
      return inner;
    }
    if (is('op', '[')) {
      next();
      const items = [];
      if (!is('op', ']')) {
        do items.push(expression());
        while (is('op', ',') && next());
      }
      expect('op', ']', `Missing "]" — found ${describe(peek())}.`);
      return { kind: 'list', items, line: token.line };
    }
    if (token.type === 'name') {
      next();
      if (is('op', '(')) {
        next();
        const args = [];
        if (!is('op', ')')) {
          do args.push(expression());
          while (is('op', ',') && next());
        }
        expect('op', ')', `Missing ")" after ${token.text}( … — found ${describe(peek())}.`);
        if (!FUNCTIONS[token.value]) fail(`There's no function called ${token.text}. Try: ${Object.keys(FUNCTIONS).map((name) => FUNCTION_NAMES[name]).join(', ')}.`, token);
        return { kind: 'call', name: token.value, text: token.text, args, line: token.line };
      }
      return { kind: 'name', name: token.value, text: token.text, line: token.line, column: token.column };
    }
    if (token.type === 'end') fail('The formula ends too soon.');
    fail(`${describe(token)} can't go here.`);
  }

  const tree = expression();
  if (!is('end')) fail(`${describe(peek())} can't go here. (Is an operator or "else" missing?)`);
  return tree;
}

const round2 = (value) => Math.round(value * 100) / 100;
const number = (value, what, line) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new FormulaError(`${what} needs a number.`, line);
  return value;
};
const step = (value, line) => {
  const n = number(value, 'The rounding step', line);
  if (!(n > 0)) throw new FormulaError('Round to a step above 0, like 0.25.', line);
  return n;
};
const snap = (value) => Math.round(value * 1e6) / 1e6;

// Functions a formula can call. Each gets its (already worked out) arguments.
const FUNCTIONS = {
  roundto: ([value, by = 0.01], line) => snap(Math.round(number(value, 'roundTo', line) / step(by, line)) * step(by, line)),
  roundup: ([value, by = 0.01], line) => snap(Math.ceil(snap(number(value, 'roundUp', line) / step(by, line))) * step(by, line)),
  rounddown: ([value, by = 0.01], line) => snap(Math.floor(snap(number(value, 'roundDown', line) / step(by, line))) * step(by, line)),
  // Up to the next price ending in these cents: endIn(7.12, 0.95) = 7.95; endIn(7.96, 0.95) = 8.95.
  endin: ([value, cents], line) => {
    const v = number(value, 'endIn', line);
    const c = number(cents, 'endIn', line);
    if (!(c >= 0 && c < 1)) throw new FormulaError('endIn needs cents between 0 and 0.99, like 0.95.', line);
    const candidate = Math.floor(v) + c;
    return round2(candidate + 1e-9 >= v ? candidate : candidate + 1);
  },
  min: (args, line) => {
    if (!args.length) throw new FormulaError('min needs at least one value.', line);
    return Math.min(...args.map((value) => number(value, 'min', line)));
  },
  max: (args, line) => {
    if (!args.length) throw new FormulaError('max needs at least one value.', line);
    return Math.max(...args.map((value) => number(value, 'max', line)));
  },
  abs: ([value], line) => Math.abs(number(value, 'abs', line)),
  floor: ([value], line) => Math.floor(number(value, 'floor', line)),
  ceil: ([value], line) => Math.ceil(number(value, 'ceil', line)),
  // between(x, low, high): x kept within low..high.
  between: ([value, low, high], line) => Math.min(Math.max(number(value, 'between', line), number(low, 'between', line)), number(high, 'between', line)),
  // lookup(size, ["Pint", 7.95, "Quart", 11.95], otherwise)
  lookup: ([key, table, otherwise], line) => {
    if (!Array.isArray(table)) throw new FormulaError('lookup needs a list of pairs, like ["Pint", 7.95, "Quart", 11.95].', line);
    for (let index = 0; index + 1 < table.length; index += 2) if (same(table[index], key)) return table[index + 1];
    if (otherwise === undefined) throw new FormulaError(`lookup has no entry for ${JSON.stringify(key)} and no "otherwise" value.`, line);
    return otherwise;
  },
  // The price that keeps this much of it as margin: margin(cost, 70) = cost / 0.30.
  margin: ([value, percent], line) => {
    const cost = number(value, 'margin', line);
    const pct = number(percent, 'margin', line);
    if (!(pct >= 0 && pct < 100)) throw new FormulaError('margin needs a % from 0 up to (not including) 100, like margin(cost, 70).', line);
    return cost / (1 - pct / 100);
  },
  // Cost plus this % on top: markup(cost, 200) = cost × 3.
  markup: ([value, percent], line) => {
    const cost = number(value, 'markup', line);
    const pct = number(percent, 'markup', line);
    if (!(pct >= -100)) throw new FormulaError('markup needs a % like markup(cost, 200).', line);
    return cost * (1 + pct / 100);
  },
  lower: ([value]) => String(value ?? '').toLowerCase(),
  contains: ([text, part]) => String(text ?? '').toLowerCase().includes(String(part ?? '').toLowerCase())
};
const FUNCTION_NAMES = { roundto: 'roundTo', roundup: 'roundUp', rounddown: 'roundDown', endin: 'endIn', min: 'min', max: 'max', abs: 'abs', floor: 'floor', ceil: 'ceil', between: 'between', lookup: 'lookup', margin: 'margin', markup: 'markup', lower: 'lower', contains: 'contains' };

// Text compares without caring about upper/lower case.
function same(a, b) {
  if (typeof a === 'string' && typeof b === 'string') return a.trim().toLowerCase() === b.trim().toLowerCase();
  return a === b;
}

function evaluate(tree, variables) {
  let steps = 0;
  const vars = new Map(Object.entries(variables).map(([key, value]) => [key.toLowerCase(), value]));
  const trace = [];
  function run(node) {
    steps += 1;
    if (steps > MAX_STEPS) throw new FormulaError('This formula takes too many steps.');
    switch (node.kind) {
      case 'value':
        return node.value;
      case 'list':
        return node.items.map(run);
      case 'name': {
        if (!vars.has(node.name)) throw new FormulaError(`Unknown name "${node.text}". You can use: ${[...vars.keys()].join(', ')}.`, node.line, node.column);
        const value = vars.get(node.name);
        if (value === null || value === undefined) {
          if (node.name === 'categorycost') throw new FormulaError(`${node.text} isn't known: no product in this one's category has a cost for this size.`, node.line, node.column);
          throw new FormulaError(`${node.text} isn't known for this item (e.g. no recipe cost).`, node.line, node.column);
        }
        return value;
      }
      case 'if': {
        const test = run(node.test);
        if (typeof test !== 'boolean') throw new FormulaError('An "if" needs a yes/no condition, like cost > 2.', node.line);
        trace.push({ line: node.line, branch: test ? 'then' : 'else' });
        return run(test ? node.yes : node.no);
      }
      case 'logic': {
        const left = run(node.left);
        if (typeof left !== 'boolean') throw new FormulaError(`"${node.op}" joins yes/no conditions.`, node.line);
        if (node.op === 'and' && !left) return false;
        if (node.op === 'or' && left) return true;
        const right = run(node.right);
        if (typeof right !== 'boolean') throw new FormulaError(`"${node.op}" joins yes/no conditions.`, node.line);
        return right;
      }
      case 'not': {
        const value = run(node.value);
        if (typeof value !== 'boolean') throw new FormulaError('"not" needs a yes/no condition.', node.line);
        return !value;
      }
      case 'negate':
        return -number(run(node.value), 'A minus sign', node.line);
      case 'compare': {
        const left = run(node.left);
        const right = run(node.right);
        if (node.op === 'has') {
          if (!Array.isArray(left)) throw new FormulaError('"has" checks a list, like tags has "Sorbet".', node.line);
          return left.some((entry) => same(entry, right));
        }
        if (node.op === 'in') {
          if (!Array.isArray(right)) throw new FormulaError('"in" checks a list, like size in ["Pint", "Quart"].', node.line);
          return right.some((entry) => same(entry, left));
        }
        if (node.op === '=') return same(left, right);
        if (node.op === '!=') return !same(left, right);
        number(left, `"${node.op}"`, node.line);
        number(right, `"${node.op}"`, node.line);
        if (node.op === '<') return left < right;
        if (node.op === '<=') return left <= right;
        if (node.op === '>') return left > right;
        return left >= right;
      }
      case 'math': {
        const left = number(run(node.left), `"${node.op}"`, node.line);
        const right = number(run(node.right), `"${node.op}"`, node.line);
        if ((node.op === '/' || node.op === '%') && right === 0) throw new FormulaError("Can't divide by 0.", node.line);
        if (node.op === '+') return left + right;
        if (node.op === '-') return left - right;
        if (node.op === '*') return left * right;
        if (node.op === '/') return left / right;
        return left % right;
      }
      case 'call':
        return FUNCTIONS[node.name](node.args.map(run), node.line);
      default:
        throw new FormulaError('Something in this formula isn’t understood.');
    }
  }
  const value = run(tree);
  return { value, trace };
}

// Works out a price, to the cent. Returns { price, trace } or throws FormulaError.
function priceFrom(source, variables) {
  const { value, trace } = valueFrom(source, variables);
  return { price: round2(value), trace };
}

// The same, not rounded: for a step in the middle of working a price out.
function valueFrom(source, variables) {
  const tree = typeof source === 'string' ? parse(source) : source;
  const { value, trace } = evaluate(tree, variables);
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new FormulaError('The formula has to come out as a price (a number).');
  if (value < 0) throw new FormulaError(`The formula came out below $0 (${value.toFixed(2)}).`);
  return { value, trace };
}

// Every node of a parsed formula.
function walk(node, visit) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const entry of node) walk(entry, visit);
    return;
  }
  if (node.kind) visit(node);
  for (const child of Object.values(node)) if (child && typeof child === 'object') walk(child, visit);
}

// The stores and territories a formula names: store = "Butte", territory in [...],
// groups has "West", lookup(store, ["Butte", 1.05], 1). from/to is where the quoted
// name sits in the text.
const PLACE_NAMES = ['store', 'territory', 'groups'];
function placesIn(tree) {
  const found = [];
  const add = (name, node) => {
    if (node?.kind === 'value' && typeof node.value === 'string') found.push({ kind: name.name === 'store' ? 'store' : 'territory', text: node.value, from: node.from, to: node.to });
  };
  const isPlace = (node) => node?.kind === 'name' && PLACE_NAMES.includes(node.name);
  walk(tree, (node) => {
    if (node.kind === 'compare') {
      if (isPlace(node.left)) for (const entry of node.right.kind === 'list' ? node.right.items : [node.right]) add(node.left, entry);
      else if (isPlace(node.right)) add(node.right, node.left);
    } else if (node.kind === 'call' && node.name === 'lookup' && isPlace(node.args[0]) && node.args[1]?.kind === 'list') {
      node.args[1].items.forEach((entry, index) => index % 2 === 0 && add(node.args[0], entry));
    }
  });
  return found;
}

// A name as quoted text (there are no escapes, so pick quotes it doesn't contain).
function quote(name) {
  const text = String(name).replace(/\s+/g, ' ');
  if (!text.includes('"')) return `"${text}"`;
  if (!text.includes("'")) return `'${text}'`;
  return `“${text.replace(/”/g, '')}”`;
}

// The formula with a store or territory's old name changed to its new one.
function renamePlace(source, kind, from, to) {
  let text = String(source);
  const hits = placesIn(parse(text)).filter((entry) => entry.kind === kind && same(entry.text, from)).sort((a, b) => b.from - a.from);
  for (const hit of hits) text = text.slice(0, hit.from) + quote(to) + text.slice(hit.to);
  return text;
}

// Checks a formula's wording without working anything out. Returns '' or the problem.
// names: the names it may use, when given.
function check(source, names) {
  try {
    const tree = parse(source);
    if (names) {
      walk(tree, (node) => {
        if (node.kind === 'name' && !names.some((name) => name.toLowerCase() === node.name)) throw new FormulaError(`Unknown name "${node.text}". You can use: ${names.join(', ')}.`, node.line, node.column);
      });
    }
    return '';
  } catch (error) {
    if (error instanceof FormulaError) return error.message;
    throw error;
  }
}

module.exports = { parse, priceFrom, valueFrom, check, placesIn, renamePlace, quote, FormulaError, FUNCTION_NAMES };
