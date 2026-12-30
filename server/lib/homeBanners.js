// The home page's big banner through the year (back office: Website → Banners).
//
// The website has a built-in set, one for each part of the year (pictures and words
// in client/src/components/homeBanners.js, dates in bannerDates.js). This stores only
// what staff changed: words, picture, buttons, dates, or a banner turned off. Staff
// can also add extra banners with their own dates, shown instead of the year's banner
// on those days.
//
// One record per changed or added banner, under `data`:
//   content  { image, imageAlt, eyebrow, title, copy, primary, secondary }  changed fields only
//            image: 'builtin:<banner id>' or an uploaded picture's /api/media/ address
//            primary, secondary: { href, label }
//   off      true when it's turned off
//   runs     when it shows, if changed; one for each time in the year: { start?, end }
//            end: the last day, { month, day } or { holiday, before }
//            start: the first day, when it doesn't just follow the banner before it
//            (changes saved before runs existed have a single end and start instead)
// Added banners have name, runs ({ from, to }, 'YYYY-MM-DD') and repeat (every year).
const crypto = require('crypto');
const store = require('./store');

const banners = store.collection('home_banners');

// The website's own banners. 'standard' is the everyday one, shown when no other is.
const BUILT_IN = ['standard', 'newYear', 'winter', 'valentine', 'stPatricks', 'easter', 'spring', 'mothersDay', 'memorialDay', 'fathersDay', 'july4', 'summer', 'laborDay', 'pumpkinSpice', 'halloween', 'thanksgiving', 'holiday'];
const HOLIDAYS = ['easter', 'mothersDay', 'memorialDay', 'fathersDay', 'laborDay', 'thanksgiving'];
const MAX_EXTRA = 40;
const MAX_RUNS = 12;

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const words = (value, max, label) => {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (text.length > max) throw fail(`${label}: keep it under ${max} characters.`);
  return text;
};

function cleanImage(value) {
  const image = String(value || '').trim();
  const builtIn = image.match(/^builtin:(\w+)$/);
  if (builtIn && BUILT_IN.includes(builtIn[1])) return image;
  if (/^\/api\/media\/[a-f0-9]{32}\.(jpg|png|webp|gif)$/.test(image)) return image;
  throw fail('Choose a picture.');
}

function cleanLink(value) {
  const href = String(value || '').trim();
  if (href.length > 300 || /[\s"'<>\\]/.test(href) || !/^(\/(?!\/)|https:\/\/[^/])/.test(href)) throw fail('A button’s link is a page on the site (like /order) or a full https:// address.');
  return href;
}

function cleanButton(value = {}, label, required) {
  const text = words(value?.label, 40, label);
  if (!text) {
    if (required) throw fail(`${label}: give it some words.`);
    return { href: '', label: '' };
  }
  return { href: cleanLink(value.href), label: text };
}

function cleanContent(input = {}, all = false) {
  const has = (key) => all || input?.[key] !== undefined;
  const out = {};
  if (has('image')) out.image = cleanImage(input.image);
  if (has('imageAlt')) out.imageAlt = words(input.imageAlt, 200, 'Picture description');
  if (has('eyebrow')) out.eyebrow = words(input.eyebrow, 60, 'Small words');
  if (has('title')) {
    out.title = words(input.title, 90, 'Headline');
    if (!out.title) throw fail('Give the banner a headline.');
  }
  if (has('copy')) out.copy = words(input.copy, 300, 'Words under the headline');
  if (has('primary')) out.primary = cleanButton(input.primary, 'Main button', true);
  if (has('secondary')) out.secondary = cleanButton(input.secondary, 'Second link', false);
  return out;
}

const realDay = (year, month, day) => {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};

// A day of the year: a date, or so many days before a holiday that moves.
function cleanDay(value, label) {
  if (value?.holiday) {
    const before = Number(value.before || 0);
    if (!HOLIDAYS.includes(value.holiday)) throw fail(`${label}: choose a holiday.`);
    if (!Number.isInteger(before) || before < 0 || before > 60) throw fail(`${label}: days before a holiday can be 0 to 60.`);
    return { holiday: value.holiday, before };
  }
  const month = Number(value?.month);
  const day = Number(value?.day);
  if (!Number.isInteger(month) || !Number.isInteger(day) || !realDay(2024, month, day)) throw fail(`${label}: that isn’t a date.`);
  return { month, day };
}

function cleanDate(value, label) {
  const match = /^(20\d\d)-(\d\d)-(\d\d)$/.exec(String(value || ''));
  if (!match || !realDay(Number(match[1]), Number(match[2]), Number(match[3]))) throw fail(`${label}: choose a date.`);
  return match[0];
}

function cleanRuns(runs, clean) {
  if (!Array.isArray(runs) || !runs.length) throw fail('Choose when the banner shows, or turn it off.');
  if (runs.length > MAX_RUNS) throw fail(`A banner can show up to ${MAX_RUNS} times a year.`);
  return runs.map(clean);
}

function cleanBuiltIn(id, input = {}) {
  const data = {};
  const content = cleanContent(input.content || {});
  if (Object.keys(content).length) data.content = content;
  if (id === 'standard') return data;
  if (input.off) data.off = true;
  if (input.runs) {
    data.runs = cleanRuns(input.runs, (run) => ({ end: cleanDay(run?.end, 'Last day'), ...(run?.start ? { start: cleanDay(run.start, 'First day') } : {}) }));
    return data;
  }
  if (input.end) data.end = cleanDay(input.end, 'Last day');
  if (input.start) data.start = cleanDay(input.start, 'First day');
  return data;
}

const extraRuns = (extra) => extra.runs || [{ from: extra.from, to: extra.to }];

function cleanExtra(input = {}) {
  const name = words(input.name, 60, 'Name');
  if (!name) throw fail('Give the banner a name.');
  const runs = cleanRuns(extraRuns(input), (run) => {
    const from = cleanDate(run?.from, 'First day');
    const to = cleanDate(run?.to, 'Last day');
    if (to < from) throw fail('The last day is before the first day.');
    if (Date.parse(to) - Date.parse(from) > 364 * 86400000) throw fail('A banner can run up to a year.');
    return { from, to };
  });
  return { name, runs, repeat: Boolean(input.repeat), off: Boolean(input.off), content: cleanContent(input.content || {}, true) };
}

const view = (record) => ({ id: record._id, extra: Boolean(record.extra), ...record.data });

async function list() {
  return (await banners.list()).map((record) => ({ ...view(record), updatedAt: record.updatedAt, updatedBy: record.updatedBy || '' }));
}

// Saves one banner. A built-in with nothing changed has no record.
async function save(id, input, by = 'Staff') {
  if (BUILT_IN.includes(id)) {
    const data = cleanBuiltIn(id, input);
    if (!Object.keys(data).length) {
      await banners.remove(id);
      return null;
    }
    const record = (await banners.get(id)) ? await banners.update(id, { data, updatedBy: by }) : await banners.insert({ _id: id, data, updatedBy: by });
    return view(record);
  }
  const data = cleanExtra(input);
  if (!id) {
    if ((await banners.list()).filter((record) => record.extra).length >= MAX_EXTRA) throw fail(`Up to ${MAX_EXTRA} added banners. Remove an old one first.`);
    return view(await banners.insert({ _id: `extra-${crypto.randomBytes(6).toString('hex')}`, extra: true, data, updatedBy: by }));
  }
  const existing = await banners.get(id);
  if (!existing?.extra) throw fail('That banner was not found.', 404);
  return view(await banners.update(id, { data, updatedBy: by }));
}

// Puts a built-in banner back to the original, or removes an added one.
async function remove(id) {
  if (!(await banners.get(id))) {
    if (BUILT_IN.includes(id)) return;
    throw fail('That banner was not found.', 404);
  }
  await banners.remove(id);
}

// What the website needs (part of /api/site-config): changes and added banners,
// without added ones that are off or over for good.
async function forSite(now = new Date()) {
  const yesterday = new Date(now.getTime() - 36 * 3600000).toISOString().slice(0, 10);
  return (await banners.list()).map(view).filter((banner) => !banner.extra || (!banner.off && (banner.repeat || extraRuns(banner).some((run) => run.to >= yesterday))));
}

module.exports = { BUILT_IN, HOLIDAYS, list, save, remove, forSite };
