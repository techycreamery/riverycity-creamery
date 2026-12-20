// Connections to outside services: any web API (with a key or token kept here,
// encrypted) that can be tested and sent events such as "order paid", and
// QuickBooks Online (see ./quickbooks.js).
//
// Secrets are encrypted at rest with CONNECTIONS_SECRET_KEY (or ADMIN_TOKEN_SECRET)
// and are never sent back to the browser: the back office only sees "saved".
const crypto = require('crypto');
const dns = require('dns').promises;
const net = require('net');
const store = require('./store');

const connections = store.collection('connections');

const EVENTS = {
  'order.created': 'An order is placed',
  'order.paid': 'An order is paid',
  'order.status': 'An order changes status',
  'stock.low': 'An item runs low',
  'stock.out': 'An item runs out',
  'chat.created': 'A customer starts a support chat'
};
const AUTH_TYPES = ['none', 'bearer', 'header', 'basic', 'query'];

// ---- Encryption for saved keys and tokens ----
function key() {
  const secret = process.env.CONNECTIONS_SECRET_KEY || process.env.ADMIN_TOKEN_SECRET || 'river-city-admin-secret';
  return crypto.createHash('sha256').update(`connections:${secret}`).digest();
}
function encrypt(text) {
  if (!text) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), data.toString('base64')].join(':');
}
function decrypt(value) {
  if (!value) return '';
  const [version, iv, tag, data] = String(value).split(':');
  if (version !== 'v1') return '';
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

const userError = (message, status = 400) => Object.assign(new Error(message), { status });

// ---- Only real, public https addresses (no localhost or private network) ----
function privateAddress(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const lower = ip.toLowerCase();
  return lower === '::1' || lower === '::' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80') || lower.startsWith('::ffff:') && privateAddress(lower.slice(7));
}
async function checkUrl(value) {
  let url;
  try {
    url = new URL(String(value || '').trim());
  } catch {
    throw userError('Enter the full web address, starting with https://');
  }
  if (url.protocol !== 'https:') throw userError('Use an https:// address.');
  if (url.username || url.password) throw userError('Put the login in the key fields, not the address.');
  if (process.env.CONNECTIONS_ALLOW_PRIVATE !== 'true') {
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) throw userError('That address is on a private network.');
    const addresses = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true }).catch(() => [])).map((entry) => entry.address);
    if (!addresses.length) throw userError(`Couldn't find ${host}. Check the address.`);
    if (addresses.some(privateAddress)) throw userError('That address is on a private network.');
  }
  return url;
}

// ---- Saving ----
function publicView(connection) {
  if (!connection) return null;
  const { secret, secretUser, tokens, oauthState, ...rest } = connection;
  return {
    ...rest,
    hasSecret: Boolean(secret),
    secretHint: secret ? `•••• ${decrypt(secret).slice(-4)}` : '',
    connected: connection.type === 'quickbooks' ? Boolean(tokens && connection.realmId) : undefined
  };
}

async function cleanCustom(input, existing = {}) {
  const name = String(input.name ?? existing.name ?? '').trim().slice(0, 80);
  if (!name) throw userError('Give the connection a name.');
  const baseUrl = String(input.baseUrl ?? existing.baseUrl ?? '').trim().replace(/\/+$/, '');
  if (!baseUrl) throw userError('Enter the API address.');
  await checkUrl(baseUrl);
  const authType = input.authType ?? existing.authType ?? 'none';
  if (!AUTH_TYPES.includes(authType)) throw userError('Choose how it signs in.');
  const headerName = String(input.headerName ?? existing.headerName ?? '').trim().slice(0, 80);
  if (['header', 'query'].includes(authType) && !/^[A-Za-z0-9_-]+$/.test(headerName)) {
    throw userError(authType === 'query' ? 'Enter the name of the key setting, e.g. api_key.' : 'Enter the header name, e.g. X-API-Key.');
  }
  const events = Array.isArray(input.events) ? input.events.filter((event) => EVENTS[event]) : existing.events || [];
  const eventPath = String(input.eventPath ?? existing.eventPath ?? '').trim().slice(0, 200);
  if (eventPath && !eventPath.startsWith('/')) throw userError('The path for events should start with /, e.g. /hooks/orders.');
  const testPath = String(input.testPath ?? existing.testPath ?? '').trim().slice(0, 200);
  if (testPath && !testPath.startsWith('/')) throw userError('The test path should start with /.');
  const out = {
    type: 'custom',
    name,
    description: String(input.description ?? existing.description ?? '').slice(0, 500),
    baseUrl,
    authType,
    headerName: ['header', 'query'].includes(authType) ? headerName : '',
    testPath,
    eventPath,
    events,
    active: input.active === undefined ? existing.active !== false : Boolean(input.active),
    docsUrl: String(input.docsUrl ?? existing.docsUrl ?? '').trim().slice(0, 300)
  };
  // A blank secret field keeps the saved one; "clearSecret" removes it.
  if (input.clearSecret || authType === 'none') {
    out.secret = '';
    out.secretUser = '';
  } else {
    if (input.secret) out.secret = encrypt(String(input.secret).trim());
    if (input.secretUser !== undefined && authType === 'basic') out.secretUser = encrypt(String(input.secretUser).trim());
  }
  if (authType !== 'none' && !(out.secret || existing.secret)) throw userError('Enter the API key or token.');
  return out;
}

async function list() {
  return (await connections.list()).map(publicView);
}
async function create(input, by) {
  const fields = await cleanCustom(input);
  return publicView(await connections.insert({ ...fields, createdBy: by, deliveries: [] }));
}
async function update(id, input) {
  const existing = await connections.get(id);
  if (!existing || existing.type !== 'custom') throw userError('Connection not found.', 404);
  return publicView(await connections.update(id, await cleanCustom(input, existing)));
}
async function remove(id) {
  const existing = await connections.get(id);
  if (!existing) throw userError('Connection not found.', 404);
  await connections.remove(id);
}

// ---- Calling a custom API ----
function authorize(connection, url, headers) {
  const secret = decrypt(connection.secret);
  if (connection.authType === 'bearer') headers.Authorization = `Bearer ${secret}`;
  if (connection.authType === 'header') headers[connection.headerName] = secret;
  if (connection.authType === 'query') url.searchParams.set(connection.headerName, secret);
  if (connection.authType === 'basic') headers.Authorization = `Basic ${Buffer.from(`${decrypt(connection.secretUser)}:${secret}`).toString('base64')}`;
}

async function call(connection, { method = 'GET', path = '', body } = {}) {
  const url = await checkUrl(`${connection.baseUrl}${path || ''}`);
  const headers = { Accept: 'application/json', 'User-Agent': 'SteelBarrelCreamery/1.0' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  authorize(connection, url, headers);
  const started = Date.now();
  const response = await fetch(url, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual',
    signal: AbortSignal.timeout(10000)
  });
  const text = (await response.text().catch(() => '')).slice(0, 2000);
  return { ok: response.ok, status: response.status, ms: Date.now() - started, preview: text.slice(0, 500) };
}

async function test(id) {
  const connection = await connections.get(id);
  if (!connection || connection.type !== 'custom') throw userError('Connection not found.', 404);
  let result;
  try {
    const response = await call(connection, { path: connection.testPath });
    result = {
      at: new Date().toISOString(),
      ok: response.ok,
      status: response.status,
      message: response.ok ? `Connected (${response.status}, ${response.ms} ms)` : response.status === 401 || response.status === 403 ? `Signed-in check failed (${response.status}). Check the key.` : `The API answered ${response.status}.`,
      preview: response.preview
    };
  } catch (error) {
    result = { at: new Date().toISOString(), ok: false, message: error.status ? error.message : `Couldn't reach it: ${error.message}` };
  }
  await connections.update(id, { lastTest: result });
  return result;
}

// ---- Sending events ----
function orderSummary(order) {
  if (!order) return null;
  return {
    id: String(order._id),
    reference: String(order._id).slice(-6).toUpperCase(),
    status: order.status,
    paymentStatus: order.paymentStatus,
    total: Number(order.total || 0),
    amountPaid: Number(order.amountPaid || 0),
    fulfillmentMethod: order.fulfillmentMethod,
    pickupTime: order.pickupTime || null,
    deliveryWindow: order.deliveryWindow || null,
    customer: order.customer ? { firstName: order.customer.firstName, lastName: order.customer.lastName, email: order.customer.email, phone: order.customer.phone } : null,
    items: (order.items || []).map((item) => ({ name: item.name, flavor: item.flavor || null, size: item.size || null, quantity: item.quantity, price: Number(item.price || 0) })),
    createdAt: order.createdAt
  };
}

function eventBody(event, context) {
  const data = {};
  if (context.order) data.order = orderSummary(context.order);
  if (context.item) data.item = { id: String(context.item._id), name: context.item.name, onHand: context.item.onHand ?? null, unit: context.item.stockUnit || context.item.unit || null };
  if (context.chat) data.chat = { id: String(context.chat._id || ''), name: context.chat.name || null };
  return { event, label: EVENTS[event] || event, sentAt: new Date().toISOString(), source: 'Steel Barrel Creamery', data };
}

async function deliver(connection, event, context) {
  let entry;
  try {
    const response = await call(connection, { method: 'POST', path: connection.eventPath, body: eventBody(event, context) });
    entry = { at: new Date().toISOString(), event, ok: response.ok, status: response.status };
  } catch (error) {
    entry = { at: new Date().toISOString(), event, ok: false, error: error.message.slice(0, 200) };
  }
  const fresh = await connections.get(connection._id);
  if (fresh) await connections.update(connection._id, { deliveries: [entry, ...(fresh.deliveries || [])].slice(0, 25) });
  return entry;
}

const isPaid = (order) => Boolean(order) && ['paid', 'succeeded'].includes(order.paymentStatus);

// Called whenever something happens. Never throws or slows the caller down.
function dispatch(event, context = {}) {
  // An order that's paid the moment it's placed (card checkout, "paid now") also counts as paid.
  const events = [event];
  if (event === 'order.created' && isPaid(context.order)) events.push('order.paid');
  setImmediate(async () => {
    try {
      const all = await connections.list();
      for (const name of events) {
        for (const connection of all) {
          if (connection.type === 'custom' && connection.active !== false && (connection.events || []).includes(name)) {
            await deliver(connection, name, context);
          }
        }
      }
      if (events.includes('order.paid') && context.order) {
        await require('./quickbooks').autoSync(context.order).catch((error) => console.error('QuickBooks sync failed:', error.message));
      }
    } catch (error) {
      console.error(`Connections for ${event} failed:`, error.message);
    }
  });
}

module.exports = { isPaid, connections, EVENTS, AUTH_TYPES, encrypt, decrypt, checkUrl, publicView, list, create, update, remove, test, call, dispatch, deliver, eventBody, userError };
