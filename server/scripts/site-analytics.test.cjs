// Website traffic (events in, the traffic report) and A/B tests (setup, the
// site's config, results). Run: node --test scripts/site-analytics.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-analytics-'));
process.env.MONGODB_URI = '';
process.env.PUBLIC_SITE_URL = 'https://steelbarrelcreamery.com';
const analytics = require('../lib/siteAnalytics');

const browser = { userAgent: 'Mozilla/5.0 (iPhone)', ip: '10.0.0.1' };
const visit = (n) => `visitor-${String(n).padStart(4, '0')}`;
const session = (n) => `session-${String(n).padStart(4, '0')}`;

test('where a visit came from', () => {
  assert.deepEqual(analytics.sourceOf({ referrer: 'https://www.google.com/search?q=ice' }), { source: 'google', medium: 'search', campaign: '' });
  assert.equal(analytics.sourceOf({ referrer: 'https://l.instagram.com/' }).source, 'instagram');
  assert.equal(analytics.sourceOf({ referrer: 'https://steelbarrelcreamery.com/order' }).source, 'direct');
  assert.equal(analytics.sourceOf({ utmSource: 'Newsletter', utmCampaign: 'June' }).source, 'newsletter');
  assert.equal(analytics.sourceOf({ referrer: 'https://missoulian.com/x' }).medium, 'referral');
});

test('events in: bots, bad ids and repeat purchases are skipped', async () => {
  assert.equal((await analytics.record({ type: 'view', visitor: visit(1), session: session(1) }, { userAgent: 'Googlebot/2.1' })).skipped, 'bot');
  assert.equal((await analytics.record({ type: 'view', visitor: 'x', session: session(1) }, browser)).ok, false);
  assert.equal((await analytics.record({ type: 'nope', visitor: visit(1), session: session(1) }, browser)).ok, false);
  await analytics.record({ type: 'view', visitor: visit(1), session: session(1), newSession: true, referrer: 'https://www.google.com/', path: '/' }, browser);
  await analytics.record({ type: 'view', visitor: visit(1), session: session(1), path: '/order?filter=Cakes' }, browser);
  await analytics.record({ type: 'cart', visitor: visit(1), session: session(1), item: 'Honeycomb Pint' }, browser);
  await analytics.record({ type: 'checkout', visitor: visit(1), session: session(1) }, browser);
  await analytics.record({ type: 'purchase', visitor: visit(1), session: session(1), orderId: 'order-1', value: 23.85 }, browser);
  assert.equal((await analytics.record({ type: 'purchase', visitor: visit(1), session: session(1), orderId: 'order-1', value: 23.85 }, browser)).skipped, 'duplicate');
  await analytics.record({ type: 'view', visitor: visit(2), session: session(2), newSession: true, path: '/' }, { ...browser, userAgent: 'Mozilla/5.0 (Macintosh)' });

  const report = await analytics.trafficReport({});
  assert.equal(report.totals.visitors, 2);
  assert.equal(report.totals.sessions, 2);
  assert.equal(report.totals.views, 3);
  assert.equal(report.totals.orders, 1);
  assert.equal(report.totals.revenue, 23.85);
  assert.equal(report.totals.conversion, 50);
  assert.equal(report.totals.bounce, 50);
  assert.deepEqual(report.funnel, { visitors: 2, cart: 1, checkout: 1, purchase: 1 });
  assert.deepEqual(report.sources.map((row) => [row.label, row.orders]).sort(), [['direct', 0], ['google', 1]]);
  assert.ok(report.pages.some((row) => row.label === '/order'));
  assert.deepEqual(report.devices.map((row) => row.label).sort(), ['Computer', 'Phone']);
});

test('people who have not allowed counting: views and orders count, visitors do not', async () => {
  const before = await analytics.trafficReport({});
  assert.equal((await analytics.record({ type: 'view', anon: true, path: '/about', x: { 'experiment-1': 'b' } }, browser)).ok, true);
  assert.equal((await analytics.record({ type: 'view', path: '/about' }, browser)).ok, false);
  assert.equal((await analytics.record({ type: 'exposure', anon: true, experiment: 'experiment-1' }, browser)).ok, false);
  await analytics.record({ type: 'purchase', anon: true, orderId: 'order-anon', value: 10 }, browser);
  // Allowed after the page was counted: a visitor now, but not a second page view.
  await analytics.record({ type: 'view', anon: true, path: '/about' }, browser);
  await analytics.record({ type: 'view', upgraded: true, visitor: visit(3), session: session(3), newSession: true, path: '/about' }, browser);
  const after = await analytics.trafficReport({});
  assert.equal(after.totals.views, before.totals.views + 2);
  assert.equal(after.totals.anonViews, 2);
  assert.equal(after.totals.visitors, before.totals.visitors + 1);
  assert.equal(after.totals.sessions, before.totals.sessions + 1);
  assert.equal(after.totals.orders, before.totals.orders + 1);
  assert.equal(after.funnel.purchase, before.funnel.purchase);
  assert.equal(after.pages.find((row) => row.label === '/about').views, 2);
});

test('settings: Google Analytics id is checked', async () => {
  await assert.rejects(analytics.saveSettings({ gaId: 'UA-123' }), /G-ABC123XYZ.*GTM-ABC1234/);
  assert.equal((await analytics.saveSettings({ gaId: 'g-abc123xyz' })).gaId, 'G-ABC123XYZ');
  assert.equal((await analytics.publicConfig()).gaId, 'G-ABC123XYZ');
  assert.equal((await analytics.saveSettings({ gaId: '<script async src="https://www.googletagmanager.com/gtm.js?id=GTM-PG3TEST"></script>' })).gaId, 'GTM-PG3TEST');
  assert.equal((await analytics.saveSettings({ gaId: ' gtm-abc1234 ' })).gaId, 'GTM-ABC1234');
  assert.equal((await analytics.saveSettings({ gaId: '' })).gaId, '');
  assert.equal((await analytics.saveSettings({ gaId: 'g-abc123xyz' })).gaId, 'G-ABC123XYZ');
});

test('A/B test: checks, one per slot, config, results and winner', async () => {
  await assert.rejects(analytics.saveExperiment('', { name: 'x', slot: 'home.headline', variants: [{}] }), /at least one other version/);
  await assert.rejects(analytics.saveExperiment('', { name: 'x', slot: 'home.headline', variants: [{}, { value: { value: '' } }] }), /Fill in/);
  await assert.rejects(analytics.saveExperiment('', { name: 'x', slot: 'site.offer', variants: [{}, { value: { text: 'Hi', code: 'no' } }] }), /3–32/);
  const created = await analytics.saveExperiment('', {
    name: 'Headline', slot: 'home.headline', goal: 'purchase',
    variants: [{ name: 'Original', weight: 50 }, { name: 'Fun', weight: 50, value: { value: 'Scoops for everyone' } }]
  });
  assert.equal(created.status, 'draft');
  assert.equal((await analytics.publicConfig()).experiments.length, 0);
  const running = await analytics.setStatus(created._id, 'start');
  assert.equal(running.status, 'running');
  const other = await analytics.saveExperiment('', { name: 'Again', slot: 'home.headline', variants: [{}, { value: { value: 'Other' } }] });
  await assert.rejects(analytics.setStatus(other._id, 'start'), /already testing/);
  const config = await analytics.publicConfig();
  assert.deepEqual(config.experiments[0].variants.map((variant) => variant.value), [null, 'Scoops for everyone']);
  await assert.rejects(analytics.saveExperiment(created._id, { ...created, variants: [...created.variants.map((variant, index) => ({ ...variant, value: index ? { value: variant.value } : null })), { value: { value: 'C' } }] }), /can’t be added/);

  // 10 visitors each; 1 of A's orders, 4 of B's. Orders before seeing the test don't count.
  for (let n = 100; n < 120; n += 1) {
    const variant = n < 110 ? 'a' : 'b';
    const x = { [created._id]: variant };
    await analytics.record({ type: 'exposure', experiment: created._id, x, visitor: visit(n), session: session(n), newSession: true }, { ...browser, ip: `ip-${n}` });
    const buys = variant === 'a' ? n === 100 : n < 114;
    if (buys) await analytics.record({ type: 'purchase', x, visitor: visit(n), session: session(n), orderId: `o-${n}`, value: 10 }, { ...browser, ip: `ip-${n}` });
  }
  const results = await analytics.results(created._id);
  assert.deepEqual(results.variants.map((row) => [row.visitors, row.converted, row.rate]), [[10, 1, 10], [10, 4, 40]]);
  assert.equal(results.variants[1].perVisitor, 4);
  assert.ok(results.variants[1].chance > 90);
  assert.equal(results.verdict, 'Not enough visitors yet.');

  await assert.rejects(analytics.removeExperiment(created._id), /End the test/);
  const ended = await analytics.setStatus(created._id, 'end', 'Kai', 'b');
  assert.equal(ended.winner, 'b');
  const after = await analytics.publicConfig();
  assert.equal(after.experiments.length, 0);
  assert.equal(after.winners['home.headline'], 'Scoops for everyone');
});

test('chance to beat: even split is a coin toss', () => {
  assert.equal(analytics.chanceToBeat({ visitors: 100, converted: 10 }, { visitors: 100, converted: 10 }), 50);
  assert.ok(analytics.chanceToBeat({ visitors: 1000, converted: 50 }, { visitors: 1000, converted: 100 }) >= 99);
});
