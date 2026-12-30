// The home page's banners: saving changes, putting them back, added banners, and
// what the website gets. Run: node --test scripts/home-banners.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-banners-'));
process.env.MONGODB_URI = '';
const homeBanners = require('../lib/homeBanners');
const analytics = require('../lib/siteAnalytics');

const refuse = (promise, pattern, status = 400) => assert.rejects(promise, (error) => error.status === status && pattern.test(error.message));
const extra = (changes = {}) => ({
  name: 'Homecoming', from: '2027-10-03', to: '2027-10-09', repeat: false,
  content: { image: 'builtin:summer', imageAlt: 'A sun', eyebrow: 'Homecoming', title: 'Go Griz', copy: 'Pints.', primary: { href: '/order', label: 'Order' }, secondary: { href: '', label: '' } },
  ...changes
});

test('the server knows the same banners as the website', () => {
  const source = fs.readFileSync(path.join(__dirname, '../../client/src/components/bannerDates.js'), 'utf8');
  const ids = [...source.match(/YEAR = \[([\s\S]*?)\n\];/)[1].matchAll(/id: '(\w+)'/g)].map((match) => match[1]);
  assert.deepEqual([...ids, 'standard'].sort(), [...homeBanners.BUILT_IN].sort());
  const holidays = [...source.match(/HOLIDAYS = \{([\s\S]*?)\n\};/)[1].matchAll(/^ {2}(\w+):/gm)].map((match) => match[1]);
  assert.deepEqual(holidays.sort(), [...homeBanners.HOLIDAYS].sort());
});

test('only what changed is kept, and putting it back removes the record', async () => {
  const saved = await homeBanners.save('easter', { content: { title: '  Hop   to it ' }, end: { holiday: 'easter', before: 0 }, start: { month: 3, day: 1 }, junk: 1 }, 'Test');
  assert.deepEqual(saved, { id: 'easter', extra: false, content: { title: 'Hop to it' }, end: { holiday: 'easter', before: 0 }, start: { month: 3, day: 1 } });
  assert.equal((await homeBanners.save('easter', { off: true })).content, undefined);
  assert.equal((await homeBanners.list()).length, 1);
  assert.equal(await homeBanners.save('easter', {}), null);
  assert.equal((await homeBanners.list()).length, 0);
  await homeBanners.remove('easter');
  assert.equal((await homeBanners.save('standard', { off: true, content: { copy: 'Hi' } })).off, undefined);
  await homeBanners.remove('standard');
});

test('a banner can run more than once a year', async () => {
  const runs = [{ end: { month: 1, day: 31 } }, { start: { month: 2, day: 20 }, end: { holiday: 'easter', before: 7 } }];
  assert.deepEqual((await homeBanners.save('winter', { runs: [{ ...runs[0], start: null }, runs[1]] })).runs, runs);
  await homeBanners.remove('winter');
  await refuse(homeBanners.save('winter', { runs: [] }), /when/);
  await refuse(homeBanners.save('winter', { runs: [{ start: { month: 1, day: 1 } }] }), /Last day/);
  await refuse(homeBanners.save('winter', { runs: Array(13).fill(runs[0]) }), /up to 12/);
  const dates = [{ from: '2027-10-03', to: '2027-10-04' }, { from: '2027-11-01', to: '2027-11-02' }];
  const saved = await homeBanners.save('', extra({ from: undefined, to: undefined, runs: dates }));
  assert.deepEqual(saved.runs, dates);
  assert.equal((await homeBanners.forSite(new Date('2027-10-20T20:00:00Z'))).length, 1);
  assert.equal((await homeBanners.forSite(new Date('2027-11-05T20:00:00Z'))).length, 0);
  await homeBanners.remove(saved.id);
});

test('bad banners are refused with a reason', async () => {
  await refuse(homeBanners.save('easter', { content: { title: ' ' } }), /headline/);
  await refuse(homeBanners.save('easter', { content: { image: 'https://elsewhere.com/x.jpg' } }), /picture/);
  await refuse(homeBanners.save('easter', { content: { image: 'builtin:nope' } }), /picture/);
  for (const href of ['javascript:alert(1)', '//evil.com', 'http://x.com', '/order"x', '']) await refuse(homeBanners.save('easter', { content: { primary: { href, label: 'Go' } } }), /link/);
  await refuse(homeBanners.save('easter', { end: { month: 2, day: 30 } }), /date/);
  await refuse(homeBanners.save('easter', { end: { holiday: 'arbor' } }), /holiday/);
  await refuse(homeBanners.save('easter', { end: { holiday: 'easter', before: 90 } }), /0 to 60/);
  await refuse(homeBanners.save('', extra({ to: '2027-10-01' })), /before the first/);
  await refuse(homeBanners.save('', extra({ from: '2027-02-31' })), /choose a date/);
  await refuse(homeBanners.save('', extra({ name: '' })), /name/);
  await refuse(homeBanners.save('extra-nope', extra()), /not found/, 404);
  await refuse(homeBanners.remove('extra-nope'), /not found/, 404);
});

test('added banners are saved, changed and removed; the website gets the ones still to come', async () => {
  const saved = await homeBanners.save('', extra(), 'Test');
  assert.match(saved.id, /^extra-[a-f0-9]{12}$/);
  await homeBanners.save(saved.id, extra({ name: 'Griz homecoming' }));
  assert.equal((await homeBanners.list())[0].name, 'Griz homecoming');
  assert.equal((await homeBanners.forSite(new Date('2027-10-09T20:00:00Z'))).length, 1);
  assert.equal((await homeBanners.forSite(new Date('2027-10-12T20:00:00Z'))).length, 0);
  await homeBanners.save(saved.id, extra({ repeat: true }));
  assert.equal((await homeBanners.forSite(new Date('2029-10-12T20:00:00Z'))).length, 1);
  assert.equal((await analytics.publicConfig()).banners[0].content.title, 'Go Griz');
  await homeBanners.save(saved.id, extra({ repeat: true, off: true }));
  assert.equal((await analytics.publicConfig()).banners.length, 0);
  await homeBanners.remove(saved.id);
  assert.equal((await homeBanners.list()).length, 0);
});
