// Reading Google Analytics into Reports → Traffic, with a fake Google.
// Run: node --test scripts/google-analytics-data.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-ga-data-'));
process.env.MONGODB_URI = '';
const google = require('../lib/googleAnalyticsData');
const analytics = require('../lib/siteAnalytics');

const KEY = JSON.stringify({ type: 'service_account', project_id: 'sb-test', client_email: 'reader@sb-test.iam.gserviceaccount.com', private_key: '-----BEGIN PRIVATE KEY-----\nTEST\n-----END PRIVATE KEY-----\n' });
const row = (dimensions, metrics) => ({ dimensionValues: dimensions.map((value) => ({ value })), metricValues: metrics.map((value) => ({ value: String(value) })) });
const calls = [];

function fakeGoogle(credentials, apiPath, body) {
  calls.push(apiPath);
  if (apiPath.endsWith(':runReport')) return { rows: [row([], [12])] };
  if (apiPath.endsWith(':runRealtimeReport')) return { rows: [row([], [3])] };
  if (body.requests.length === 1) return { reports: [{ rows: [row(['mobile'], [40]), row(['desktop'], [10])] }] };
  return {
    reports: [
      { rows: [row(['now'], [50, 30, 70, 200, 0.62, 95.4]), row(['before'], [40, 25, 55, 150, 0.5, 80])] },
      { rows: [row(['20261219'], [20, 90]), row(['20261220'], [30, 110])] },
      { rows: [row(['google / organic'], [30]), row(['(direct) / (none)'], [25])] },
      { rows: [row(['Order · Steel Barrel Creamery'], [120])] },
      { rows: [row(['Missoula'], [35]), row(['(not set)'], [0])] }
    ]
  };
}

test('property ID and key checks', () => {
  assert.equal(google.cleanPropertyId(' properties/471234567 '), '471234567');
  assert.throws(() => google.cleanPropertyId('G-PQ0LG7B7V7'), /not the G-/);
  assert.throws(() => google.parseKey('{nope'), /valid JSON/);
  assert.throws(() => google.parseKey('{"type":"authorized_user"}'), /service account key/);
  assert.equal(google.parseKey(KEY).client_email, 'reader@sb-test.iam.gserviceaccount.com');
  assert.deepEqual(google.previousRange('2026-12-14', '2026-12-20'), ['2026-12-07', '2026-12-13']);
});

test('not connected: the report says so', async () => {
  assert.deepEqual(await google.report({ from: '2026-12-19', to: '2026-12-20' }), { connected: false });
  assert.equal((await google.status()).connected, false);
});

test('Google refuses: the owner gets the step to fix it, and nothing is saved', async () => {
  google.setTransport(async () => { throw Object.assign(new Error('User does not have sufficient permissions for this property.'), { response: { status: 403 } }); });
  await assert.rejects(google.connect({ propertyId: '471234567', key: KEY }), /add reader@sb-test\.iam\.gserviceaccount\.com as a Viewer/);
  google.setTransport(async () => { throw Object.assign(new Error('Google Analytics Data API has not been used in project 123 before or it is disabled.'), { response: { status: 403 } }); });
  await assert.rejects(google.connect({ propertyId: '471234567', key: KEY }), /Google Analytics Data API.*sb-test/);
  assert.equal((await google.status()).connected, false);
});

test('connect, report, and the key never reaches the browser', async () => {
  google.setTransport(fakeGoogle);
  await analytics.saveSettings({ gaId: 'GTM-PG3TEST' });
  const status = await google.connect({ propertyId: '471234567', key: KEY }, 'Owner');
  assert.deepEqual([status.connected, status.propertyId, status.clientEmail, status.connectedBy], [true, '471234567', 'reader@sb-test.iam.gserviceaccount.com', 'Owner']);
  assert.ok(!JSON.stringify(status).includes('PRIVATE'));

  const settings = await analytics.getSettings();
  assert.equal(settings.gaId, 'GTM-PG3TEST');
  assert.equal(settings.googleConnected, true);
  assert.ok(!('gaKey' in settings));
  assert.ok(!JSON.stringify(await analytics.publicConfig()).includes('PRIVATE'));
  // Saving the tag ID again keeps the connection.
  await analytics.saveSettings({ gaId: 'GTM-PG3TEST' });
  assert.equal((await google.status()).connected, true);

  const data = await google.report({ from: '2026-12-19', to: '2026-12-20' });
  assert.deepEqual(data.totals, { users: 50, newUsers: 30, sessions: 70, views: 200, engagedPercent: 62, averageSeconds: 95 });
  assert.equal(data.previous.users, 40);
  assert.equal(data.activeNow, 3);
  assert.deepEqual(data.days, [{ start: '2026-12-19', visitors: 20, views: 90 }, { start: '2026-12-20', visitors: 30, views: 110 }]);
  assert.equal(data.sources[0].label, 'google / organic');
  assert.deepEqual(data.cities, [{ label: 'Missoula', value: 35 }]);
  assert.equal(data.devices[0].label, 'mobile');

  // Cached for a while: asking again doesn't call Google.
  const before = calls.length;
  await google.report({ from: '2026-12-19', to: '2026-12-20' });
  assert.equal(calls.length, before);
  await assert.rejects(google.report({ from: '2026-12-20', to: '2026-12-19' }), /start and end/);

  const off = await google.disconnect();
  assert.equal(off.connected, false);
  assert.deepEqual(await google.report({ from: '2026-12-19', to: '2026-12-20' }), { connected: false });
  assert.equal((await analytics.getSettings()).gaId, 'GTM-PG3TEST');
});
