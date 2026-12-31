// Google Maps for deliveries: where an address is, how far it is from the store,
// and the best order to drive a run of stops.
//
// Two Google keys, both pasted in the back office (Settings → Connections):
//   browser key  draws the map (Maps JavaScript API). Google sends it to every
//                browser, so it must be limited to our website's addresses.
//   server key   finds addresses and measures drives (Geocoding API, Routes API).
//                Encrypted at rest and never sent back to a browser.
// Without them, links that open Google Maps still work; distances don't.
//
// Google lets a found location be kept for up to 30 days, so map_places holds only
// a hash of the address and its location, and drops it after 29 days. Distances
// are only remembered in memory for a few minutes.
const crypto = require('crypto');
const store = require('./store');
const { encrypt, decrypt } = require('./connections');

const settingsStore = store.collection('map_settings');
const placeStore = store.collection('map_places');
const PLACE_DAYS = 29;
const DRIVE_CACHE_MINUTES = 10;
const MAX_STOPS = 25;
const METERS_PER_MILE = 1609.344;

const fail = (message, status = 400, code = '') => Object.assign(new Error(message), { status, statusCode: status, userFacing: true, code });
const clean = (value, max = 300) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

// ---- Talking to Google (tests swap in a fake) ----
const googleFetch = async ({ url, method = 'GET', headers = {}, body }) => {
  const response = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(12000) });
  return { status: response.status, body: await response.json().catch(() => ({})) };
};
let transport = googleFetch;
const drives = new Map();
function setTransport(fn) {
  transport = fn || googleFetch;
  drives.clear();
}

// Google's refusals, as steps the owner can follow.
function explain(api, status, message) {
  const text = String(message || '');
  if (/billing/i.test(text)) return fail('Google needs billing turned on for this project: Google Cloud → Billing → link a billing account.', 400, 'setup');
  if (/API key not valid|API key is invalid|provided API key|API_KEY_INVALID/i.test(text)) return fail("Google didn't accept the server key. Check it in Google Cloud → Credentials and paste it again in Settings → Connections.", 400, 'setup');
  if (/referer|referrer|IP address|not authorized to use this API|are blocked|API_KEY_SERVICE_BLOCKED/i.test(text)) {
    return fail(`The server key's restrictions block the ${api}. In Google Cloud → Credentials, set its Application restrictions to None and allow the Geocoding API and Routes API.`, 400, 'setup');
  }
  if (/has not been used|disabled|not activated|not enabled|SERVICE_DISABLED/i.test(text)) return fail(`Turn on the ${api} in Google Cloud (APIs & Services → Library), wait a minute, then try again.`, 400, 'setup');
  if (status === 429 || /quota|RESOURCE_EXHAUSTED|OVER_.*LIMIT/i.test(text)) return fail("Google's limit for map lookups was reached. Try again later, or raise it in Google Cloud.", 429, 'quota');
  console.error(`Google ${api} error:`, status, text.slice(0, 200));
  if (status === 403) return fail(`Google refused the ${api}. Check that it's turned on and that the server key allows it.`, 400, 'setup');
  return fail("Couldn't reach Google Maps just now. Try again in a minute.", 502, 'unreachable');
}

async function send(api, request) {
  try {
    return await transport(request);
  } catch (error) {
    // Never log the request: its address holds the key.
    console.error(`Google ${api} unreachable:`, error.name || 'Error');
    throw fail("Couldn't reach Google Maps just now. Try again in a minute.", 502, 'unreachable');
  }
}

async function routesCall(key, path, body, fields) {
  const { status, body: data } = await send('Routes API', {
    url: `https://routes.googleapis.com/${path}`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': fields },
    body
  });
  const problem = Array.isArray(data) ? data.find((entry) => entry?.error)?.error : data?.error;
  if (status >= 400 || problem) throw explain('Routes API', problem?.code || status, `${problem?.message || ''} ${JSON.stringify(problem?.details || '')}`);
  return data;
}

// ---- Keys ----
const rawSettings = async () => (await settingsStore.get('settings')) || {};

async function settings() {
  const saved = await rawSettings();
  return {
    browserKey: saved.browserKey || '',
    hasServerKey: Boolean(saved.serverKey),
    serverKeyHint: saved.serverKey ? `•••• ${decrypt(saved.serverKey).slice(-4)}` : '',
    updatedAt: saved.updatedAt || '',
    updatedBy: saved.updatedBy || ''
  };
}

function cleanKey(value, label) {
  const key = String(value || '').trim();
  if (key && !/^[\w.-]{20,200}$/.test(key)) throw fail(`That ${label} doesn't look right. Copy the whole key from Google Cloud → Credentials.`);
  return key;
}

// Blank or missing keeps the saved key. The server key is tried on both services first.
async function saveSettings(input = {}, by = 'Staff') {
  const browserKey = cleanKey(input.browserKey, 'browser key');
  const serverKey = cleanKey(input.serverKey, 'server key');
  if (!browserKey && !serverKey) throw fail('Paste a key first.');
  const saved = await rawSettings();
  const nextServer = serverKey || (saved.serverKey ? decrypt(saved.serverKey) : '');
  const nextBrowser = browserKey || saved.browserKey || '';
  if (nextServer && nextServer === nextBrowser) throw fail('Use two different keys. The browser key can be seen by anyone who opens the map, so the server key has to be its own.');
  if (serverKey) {
    const here = await findAddress(serverKey, 'Missoula, MT 59801');
    if (!here) throw fail("Google didn't answer the test lookup. Try again in a minute.", 502);
    await matrix(serverKey, here, [{ lat: here.lat + 0.01, lng: here.lng }]);
  }
  const doc = { updatedAt: new Date().toISOString(), updatedBy: by };
  if (browserKey) doc.browserKey = browserKey;
  if (serverKey) doc.serverKey = encrypt(serverKey);
  if (await settingsStore.get('settings')) await settingsStore.update('settings', doc);
  else await settingsStore.insert({ _id: 'settings', browserKey: '', serverKey: '', ...doc });
  drives.clear();
  return settings();
}

async function removeSettings(by = 'Staff') {
  if (await settingsStore.get('settings')) await settingsStore.update('settings', { browserKey: '', serverKey: '', updatedAt: new Date().toISOString(), updatedBy: by });
  drives.clear();
  return settings();
}

async function serverKey() {
  const saved = await rawSettings();
  if (!saved.serverKey) throw fail('Distances and routes need a Google Maps key. An owner can add one in Settings → Connections.', 409, 'no-key');
  const key = decrypt(saved.serverKey);
  if (!key) throw fail("The saved Google Maps key can't be read (the server's secret changed). Paste it again in Settings → Connections.", 409, 'setup');
  return key;
}

// ---- Addresses ----
const storeCity = (storeDoc) => [storeDoc?.address?.city, storeDoc?.address?.state].filter(Boolean).join(', ');

function storeAddress(storeDoc) {
  const address = storeDoc?.address || {};
  if (!clean(address.street)) return '';
  return [clean(address.street), clean(address.city), [address.state, address.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
}

function needStoreAddress(storeDoc) {
  const line = storeAddress(storeDoc);
  if (!line) throw fail(`Add ${storeDoc?.name || 'the store'}'s street address in Settings → Stores & territories to see distances and routes.`, 409, 'store-address');
  return line;
}

// What checkout saved ("12 Main St, Apt 4") plus its ZIP; with no ZIP, the store's city.
function orderAddress(order, storeDoc) {
  const street = clean(order?.customer?.address);
  if (!street) return '';
  const zip = (String(order.deliveryZip || order.customer?.zip || '').match(/\d{5}/) || [''])[0];
  if (zip) {
    if (new RegExp(`\\b${zip}\\b`).test(street)) return street;
    return `${street}, ${zip}`;
  }
  const city = storeDoc?.address?.city;
  if (/\b\d{5}(-\d{4})?$/.test(street) || (city && street.toLowerCase().includes(city.toLowerCase()))) return street;
  return [street, storeCity(storeDoc)].filter(Boolean).join(', ');
}

// ---- Links that need no key ----
const mapsUrl = (address) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
// (Links for a whole run are made in the back office: client/src/lib/mapLinks.js.)
function directionsUrl(origin, destination) {
  return `https://www.google.com/maps/dir/?api=1${origin ? `&origin=${encodeURIComponent(origin)}` : ''}&destination=${encodeURIComponent(destination)}&travelmode=driving`;
}

// ---- Finding an address ----
async function findAddress(key, address) {
  const query = new URLSearchParams({ address, components: 'country:US', key });
  const { status, body } = await send('Geocoding API', { url: `https://maps.googleapis.com/maps/api/geocode/json?${query}` });
  if (body?.status === 'ZERO_RESULTS') return null;
  if (status >= 400 || body?.status !== 'OK') throw explain('Geocoding API', body?.status === 'OVER_QUERY_LIMIT' ? 429 : body?.status === 'REQUEST_DENIED' ? 403 : status, `${body?.status || ''} ${body?.error_message || ''}`);
  const best = body.results?.[0];
  const point = best?.geometry?.location;
  if (!point) return null;
  // A whole street, ZIP or town isn't a house: say it's only roughly there.
  const exact = !best.partial_match && best.geometry.location_type !== 'APPROXIMATE' && best.geometry.location_type !== 'GEOMETRIC_CENTER';
  return { lat: Number(point.lat), lng: Number(point.lng), approximate: !exact };
}

const placeId = (address) => crypto.createHash('sha256').update(address.toLowerCase()).digest('hex').slice(0, 40);
const expired = (doc) => Date.now() - new Date(doc.foundAt).getTime() > PLACE_DAYS * 86400000;

async function locate(key, address) {
  const id = placeId(address);
  const known = await placeStore.get(id);
  if (known && !expired(known)) return { lat: known.lat, lng: known.lng, approximate: known.approximate };
  const found = await findAddress(key, address);
  for (const doc of await placeStore.list()) if (expired(doc)) await placeStore.remove(doc._id);
  if (!found) return null;
  // Two screens can look up the same address at once.
  if (await placeStore.get(id)) await placeStore.update(id, { ...found, foundAt: new Date().toISOString() });
  else await placeStore.insert({ _id: id, ...found, foundAt: new Date().toISOString() });
  return found;
}

// ---- Drives ----
const waypoint = (point) => ({ location: { latLng: { latitude: point.lat, longitude: point.lng } } });
const seconds = (value) => Math.round(Number(String(value || '0').replace(/s$/, '')) || 0);
const miles = (meters) => Math.round((Number(meters || 0) / METERS_PER_MILE) * 10) / 10;
const minutes = (value) => Math.max(1, Math.round(value / 60));
const drive = (meters, duration) => ({ miles: miles(meters), minutes: minutes(seconds(duration)) });

// How far each point is from the start: [{ miles, minutes } | null].
async function matrix(key, from, points) {
  const rows = await routesCall(key, 'distanceMatrix/v2:computeRouteMatrix', {
    origins: [{ waypoint: waypoint(from) }],
    destinations: points.map((point) => ({ waypoint: waypoint(point) })),
    travelMode: 'DRIVE'
  }, 'originIndex,destinationIndex,status,condition,distanceMeters,duration');
  const out = points.map(() => null);
  for (const row of Array.isArray(rows) ? rows : []) {
    if (row.status?.code || row.condition !== 'ROUTE_EXISTS') continue;
    out[row.destinationIndex || 0] = drive(row.distanceMeters, row.duration);
  }
  return out;
}

const cacheKey = (from, to) => `${from.lat},${from.lng}>${to.lat},${to.lng}`;
async function drivesFrom(key, from, points) {
  for (const [id, entry] of drives) if (Date.now() - entry.at > DRIVE_CACHE_MINUTES * 60000) drives.delete(id);
  const missing = points.filter((point) => !drives.has(cacheKey(from, point)));
  if (missing.length) {
    const results = await matrix(key, from, missing);
    missing.forEach((point, index) => drives.set(cacheKey(from, point), { at: Date.now(), drive: results[index] }));
  }
  return points.map((point) => drives.get(cacheKey(from, point))?.drive || null);
}

// Where addresses are and how far from the store. A missing key or store address is
// reported as `problem` (the page still lists everything), never thrown.
async function measure(storeDoc, addresses) {
  const blank = addresses.map(() => ({ location: null, approximate: false, miles: null, minutes: null, notFound: false }));
  let results = blank;
  try {
    const key = await serverKey();
    const places = await Promise.all(addresses.map((address) => (address ? locate(key, address) : null)));
    results = places.map((place, index) => ({ ...blank[index], location: place ? { lat: place.lat, lng: place.lng } : null, approximate: Boolean(place?.approximate), notFound: Boolean(addresses[index]) && !place }));
    const home = await locate(key, needStoreAddress(storeDoc));
    if (!home) throw fail(`Google couldn't find ${storeDoc.name}'s address. Check it in Settings → Stores & territories.`, 409, 'store-address');
    const found = results.filter((entry) => entry.location);
    if (found.length) {
      const away = await drivesFrom(key, home, found.map((entry) => entry.location));
      found.forEach((entry, index) => Object.assign(entry, away[index] || {}));
    }
    return { results, home: { lat: home.lat, lng: home.lng }, problem: null };
  } catch (error) {
    if (!error.userFacing) throw error;
    return { results, home: null, problem: { code: error.code, message: error.message } };
  }
}

// Everything a map card shows for one address.
async function describe(storeDoc, address) {
  const line = clean(address);
  if (!line) throw fail('There is no address to show.');
  const { results, home, problem } = await measure(storeDoc, [line]);
  const { browserKey } = await rawSettings();
  return { address: line, ...results[0], home, storeName: storeDoc?.name || '', problem, browserKey: browserKey || '', mapsUrl: mapsUrl(line), directionsUrl: directionsUrl(storeAddress(storeDoc), line) };
}

// A run: store → stops → store. stops: [{ id, reference, address }].
// optimize lets Google pick the order; otherwise the order given is kept.
async function route(storeDoc, stops, { optimize = true } = {}) {
  if (!stops.length) throw fail('Pick at least one delivery.');
  if (stops.length > MAX_STOPS) throw fail(`A route can have up to ${MAX_STOPS} stops. Untick some and make a second route.`);
  const blank = stops.find((stop) => !stop.address);
  if (blank) throw fail(`Order #${blank.reference} has no address.`);
  const key = await serverKey();
  const homeLine = needStoreAddress(storeDoc);
  const home = await locate(key, homeLine);
  if (!home) throw fail(`Google couldn't find ${storeDoc.name}'s address. Check it in Settings → Stores & territories.`, 409, 'store-address');
  const places = await Promise.all(stops.map((stop) => locate(key, stop.address)));
  const lost = stops.filter((stop, index) => !places[index]);
  if (lost.length) throw fail(`Google couldn't find the address for order ${lost.map((stop) => `#${stop.reference}`).join(', ')}. Untick it, or check the address with the customer.`);

  const wantsOrder = optimize && stops.length > 1;
  const data = await routesCall(key, 'directions/v2:computeRoutes', {
    origin: waypoint(home),
    destination: waypoint(home),
    intermediates: places.map(waypoint),
    travelMode: 'DRIVE',
    ...(wantsOrder ? { optimizeWaypointOrder: true } : {})
  }, `routes.distanceMeters,routes.duration,routes.legs.distanceMeters,routes.legs.duration,routes.polyline.encodedPolyline${wantsOrder ? ',routes.optimizedIntermediateWaypointIndex' : ''}`);
  const best = data.routes?.[0];
  if (!best) throw fail("Google couldn't find a driving route between those stops.");
  const given = stops.map((stop, index) => index);
  const suggested = (best.optimizedIntermediateWaypointIndex || []).map(Number);
  const valid = suggested.length === stops.length && given.every((index) => suggested.includes(index));
  const order = wantsOrder && valid ? suggested : given;
  const legs = (best.legs || []).map((leg) => drive(leg.distanceMeters, leg.duration));
  return {
    optimized: wantsOrder && valid,
    stops: order.map((index, position) => ({ id: stops[index].id, location: { lat: places[index].lat, lng: places[index].lng }, approximate: places[index].approximate, leg: legs[position] || null })),
    back: legs[stops.length] || null,
    home: { lat: home.lat, lng: home.lng },
    total: drive(best.distanceMeters, best.duration),
    polyline: best.polyline?.encodedPolyline || ''
  };
}

module.exports = { settings, saveSettings, removeSettings, storeAddress, orderAddress, mapsUrl, directionsUrl, measure, describe, route, setTransport, MAX_STOPS };
