// Reads reports from Google Analytics (GA4 Data API) for Reports → Traffic.
//
// Connected with a Google Cloud service account: its JSON key is uploaded in the
// back office, encrypted at rest (like connection keys), and never sent back to
// the browser. The service account must be added as a Viewer on the GA property.
// Read-only: the scope is analytics.readonly.
const { JWT } = require('google-auth-library');
const store = require('./store');
const { encrypt, decrypt } = require('./connections');

const settingsStore = store.collection('site_analytics_settings');
const SCOPE = 'https://www.googleapis.com/auth/analytics.readonly';
const API = 'https://analyticsdata.googleapis.com/v1beta';
const CACHE_MINUTES = 10;

const fail = (message, status = 400) => Object.assign(new Error(message), { status, statusCode: status });
const validDay = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));

// Tests swap in a fake: (credentials, path, body) => response JSON.
let transport = async (credentials, path, body) => {
  const client = new JWT({ email: credentials.client_email, key: credentials.private_key, scopes: [SCOPE] });
  const response = await client.request({ url: `${API}/${path}`, method: 'POST', data: body });
  return response.data;
};
function setTransport(fn) {
  transport = fn;
  cache.clear();
}

async function rawSettings() {
  return (await settingsStore.get('settings')) || {};
}

// What the back office may see: never the key.
async function status() {
  const settings = await rawSettings();
  return {
    connected: Boolean(settings.gaPropertyId && settings.gaKey),
    propertyId: settings.gaPropertyId || '',
    clientEmail: settings.gaClientEmail || '',
    connectedAt: settings.gaConnectedAt || '',
    connectedBy: settings.gaConnectedBy || ''
  };
}

function cleanPropertyId(value) {
  const id = String(value || '').trim().replace(/^properties\//i, '');
  if (!/^\d{5,15}$/.test(id)) throw fail('The property ID is a number like 471234567 (Google Analytics → Admin → Property details). It is not the G-… measurement ID.');
  return id;
}

function parseKey(text) {
  let key;
  try {
    key = JSON.parse(String(text || ''));
  } catch {
    throw fail('That key file isn\'t valid JSON. Upload the .json file Google gave you when you created the service account key.');
  }
  if (key.type !== 'service_account' || !key.client_email || !key.private_key) {
    throw fail('That isn\'t a service account key. In Google Cloud, open the service account → Keys → Add key → JSON, and upload that file.');
  }
  return { client_email: String(key.client_email), private_key: String(key.private_key), project_id: String(key.project_id || '') };
}

// Turns Google's errors into steps the owner can follow.
function explain(error, credentials = {}) {
  const status = error?.response?.status || error?.status || error?.code;
  const message = String(error?.response?.data?.error?.message || error?.message || '');
  if (/has not been used|is disabled|SERVICE_DISABLED|accessNotConfigured/i.test(message)) {
    return fail(`Turn on the "Google Analytics Data API" in Google Cloud for project ${credentials.project_id || 'that the key belongs to'} (APIs & Services → Library), wait a minute, then try again.`);
  }
  if (status === 403 || /permission|PERMISSION_DENIED/i.test(message)) {
    return fail(`Google says this account can't read that property. In Google Analytics → Admin → Property access management, add ${credentials.client_email || 'the service account email'} as a Viewer, and check the property ID.`);
  }
  if (status === 404 || /not found/i.test(message)) return fail('Google couldn\'t find that property. Check the property ID (Admin → Property details).');
  if (/invalid_grant|invalid_client|account not found|Invalid JWT/i.test(message)) return fail('Google didn\'t accept that key. It may have been deleted; make a new JSON key for the service account and upload it.');
  if (status === 429 || /quota|RESOURCE_EXHAUSTED/i.test(message)) return fail('Google\'s limit for Analytics reports was reached. Try again in an hour.', 429);
  console.error('Google Analytics Data API error:', status || '', message.slice(0, 300));
  return fail('Couldn\'t reach Google Analytics just now. Try again in a minute.', 502);
}

async function call(credentials, path, body) {
  try {
    return await transport(credentials, path, body);
  } catch (error) {
    throw explain(error, credentials);
  }
}

async function connect({ propertyId, key } = {}, by = 'Staff') {
  const id = cleanPropertyId(propertyId);
  const credentials = parseKey(key);
  // Prove it works before saving: a one-row report for the last week.
  await call(credentials, `properties/${id}:runReport`, { dateRanges: [{ startDate: '7daysAgo', endDate: 'today' }], metrics: [{ name: 'activeUsers' }], limit: 1 });
  const doc = { gaPropertyId: id, gaKey: encrypt(JSON.stringify(credentials)), gaClientEmail: credentials.client_email, gaConnectedAt: new Date().toISOString(), gaConnectedBy: by };
  if (await settingsStore.get('settings')) await settingsStore.update('settings', doc);
  else await settingsStore.insert({ _id: 'settings', gaId: '', tracking: true, ...doc });
  cache.clear();
  return status();
}

async function disconnect() {
  if (await settingsStore.get('settings')) await settingsStore.update('settings', { gaPropertyId: '', gaKey: '', gaClientEmail: '', gaConnectedAt: '', gaConnectedBy: '' });
  cache.clear();
  return status();
}

async function credentialsOrNull() {
  const settings = await rawSettings();
  if (!settings.gaPropertyId || !settings.gaKey) return null;
  const text = decrypt(settings.gaKey);
  if (!text) throw fail('The saved Google key can\'t be read (the server\'s secret changed). Upload the key file again.', 409);
  return { propertyId: settings.gaPropertyId, credentials: JSON.parse(text) };
}

// ---- Report ----
const number = (value) => Number(value || 0);
const metricValues = (row) => (row?.metricValues || []).map((entry) => number(entry.value));
const dims = (row) => (row?.dimensionValues || []).map((entry) => entry.value);

function previousRange(from, to) {
  const start = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  const days = Math.round((end - start) / 86400000) + 1;
  const prevEnd = new Date(start.getTime() - 86400000);
  const prevStart = new Date(prevEnd.getTime() - (days - 1) * 86400000);
  const day = (date) => date.toISOString().slice(0, 10);
  return [day(prevStart), day(prevEnd)];
}

function topList(response, valueIndex = 0, limit = 10) {
  return (response?.rows || []).map((row) => ({ label: dims(row)[0] || '(not set)', value: metricValues(row)[valueIndex] }))
    .filter((row) => row.label !== '(not set)' || row.value)
    .slice(0, limit);
}

const cache = new Map();

async function report({ from, to } = {}) {
  const saved = await credentialsOrNull();
  if (!saved) return { connected: false };
  if (!validDay(from) || !validDay(to) || from > to) throw fail('Choose a start and end date.');
  const key = `${saved.propertyId}:${from}:${to}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MINUTES * 60000) return hit.data;

  const [prevFrom, prevTo] = previousRange(from, to);
  const range = [{ startDate: from, endDate: to }];
  const ordered = (metric) => [{ metric: { metricName: metric }, desc: true }];
  const totalsMetrics = ['activeUsers', 'newUsers', 'sessions', 'screenPageViews', 'engagementRate', 'averageSessionDuration'];
  const [batch, realtime] = await Promise.all([
    call(saved.credentials, `properties/${saved.propertyId}:batchRunReports`, {
      requests: [
        { dateRanges: [{ startDate: from, endDate: to, name: 'now' }, { startDate: prevFrom, endDate: prevTo, name: 'before' }], metrics: totalsMetrics.map((name) => ({ name })) },
        { dateRanges: range, dimensions: [{ name: 'date' }], metrics: [{ name: 'activeUsers' }, { name: 'screenPageViews' }], orderBys: [{ dimension: { dimensionName: 'date' } }], limit: 400 },
        { dateRanges: range, dimensions: [{ name: 'sessionSourceMedium' }], metrics: [{ name: 'sessions' }], orderBys: ordered('sessions'), limit: 10 },
        { dateRanges: range, dimensions: [{ name: 'pageTitle' }], metrics: [{ name: 'screenPageViews' }], orderBys: ordered('screenPageViews'), limit: 10 },
        { dateRanges: range, dimensions: [{ name: 'city' }], metrics: [{ name: 'activeUsers' }], orderBys: ordered('activeUsers'), limit: 10 }
      ]
    }),
    call(saved.credentials, `properties/${saved.propertyId}:runRealtimeReport`, { metrics: [{ name: 'activeUsers' }] }).catch(() => null)
  ]);
  const [totalsRes, daysRes, sourcesRes, pagesRes, citiesRes] = batch.reports || [];
  const [devicesRes] = (await call(saved.credentials, `properties/${saved.propertyId}:batchRunReports`, {
    requests: [{ dateRanges: range, dimensions: [{ name: 'deviceCategory' }], metrics: [{ name: 'activeUsers' }], orderBys: ordered('activeUsers'), limit: 5 }]
  })).reports || [];

  // With two date ranges Google adds a dateRange dimension to each row.
  const totalsFor = (name) => {
    const row = (totalsRes?.rows || []).find((entry) => dims(entry).includes(name));
    const values = metricValues(row);
    return Object.fromEntries(totalsMetrics.map((metric, index) => [metric, values[index] || 0]));
  };
  const now = totalsFor('now');
  const before = totalsFor('before');
  const shape = (values) => ({
    users: values.activeUsers,
    newUsers: values.newUsers,
    sessions: values.sessions,
    views: values.screenPageViews,
    engagedPercent: Math.round(values.engagementRate * 100),
    averageSeconds: Math.round(values.averageSessionDuration)
  });
  const byDay = new Map((daysRes?.rows || []).map((row) => {
    const [day] = dims(row);
    const [users, views] = metricValues(row);
    return [`${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`, { users, views }];
  }));
  const days = [];
  for (let day = new Date(`${from}T00:00:00Z`); day <= new Date(`${to}T00:00:00Z`); day = new Date(day.getTime() + 86400000)) {
    const start = day.toISOString().slice(0, 10);
    days.push({ start, visitors: byDay.get(start)?.users || 0, views: byDay.get(start)?.views || 0 });
  }
  const data = {
    connected: true,
    propertyId: saved.propertyId,
    totals: shape(now),
    previous: shape(before),
    activeNow: realtime ? number(realtime.rows?.[0]?.metricValues?.[0]?.value) : null,
    days,
    sources: topList(sourcesRes),
    pages: topList(pagesRes),
    cities: topList(citiesRes),
    devices: topList(devicesRes),
    fetchedAt: new Date().toISOString()
  };
  cache.set(key, { at: Date.now(), data });
  if (cache.size > 50) cache.delete(cache.keys().next().value);
  return data;
}

module.exports = { status, connect, disconnect, report, setTransport, cleanPropertyId, parseKey, previousRange };
