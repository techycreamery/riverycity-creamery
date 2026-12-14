// QuickBooks Online: connect with Intuit's sign-in, then send paid orders over as
// sales receipts (one line per item, plus delivery fee and discounts).
//
// Needs an app from developer.intuit.com with these in server/.env:
//   QUICKBOOKS_CLIENT_ID, QUICKBOOKS_CLIENT_SECRET,
//   QUICKBOOKS_ENVIRONMENT=sandbox|production,
//   QUICKBOOKS_REDIRECT_URI (optional; defaults to <site>/api/quickbooks/callback,
//   and must match a Redirect URI saved in the Intuit app).
const crypto = require('crypto');
const { connections, encrypt, decrypt, userError, isPaid } = require('./connections');
const orders = require('./orders');

const AUTHORIZE_URL = 'https://appcenter.intuit.com/connect/oauth2';
const TOKEN_URL = 'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer';
const REVOKE_URL = 'https://developer.api.intuit.com/v2/oauth2/tokens/revoke';
const SCOPE = 'com.intuit.quickbooks.accounting';
const MINOR_VERSION = 75;
const DEFAULT_ITEM_NAME = 'Steel Barrel Creamery sales';

const environment = () => (process.env.QUICKBOOKS_ENVIRONMENT === 'production' ? 'production' : 'sandbox');
const apiBase = () => (environment() === 'production' ? 'https://quickbooks.api.intuit.com' : 'https://sandbox-quickbooks.api.intuit.com');
const configured = () => Boolean(process.env.QUICKBOOKS_CLIENT_ID && process.env.QUICKBOOKS_CLIENT_SECRET);
const basicAuth = () => `Basic ${Buffer.from(`${process.env.QUICKBOOKS_CLIENT_ID}:${process.env.QUICKBOOKS_CLIENT_SECRET}`).toString('base64')}`;
const redirectUri = (siteBase) => process.env.QUICKBOOKS_REDIRECT_URI || `${siteBase}/api/quickbooks/callback`;

async function record() {
  return (await connections.list()).find((entry) => entry.type === 'quickbooks') || null;
}
async function save(changes) {
  const current = await record();
  return current ? connections.update(current._id, changes) : connections.insert({ type: 'quickbooks', name: 'QuickBooks Online', autoSync: true, log: [], ...changes });
}
async function addLog(entry) {
  const current = await record();
  if (current) await connections.update(current._id, { log: [{ at: new Date().toISOString(), ...entry }, ...(current.log || [])].slice(0, 40) });
}

// What the back office shows. Never includes tokens.
async function status() {
  const current = await record();
  const connected = Boolean(current?.tokens && current.realmId);
  const pending = connected ? (await unsyncedOrders(current)).length : 0;
  return {
    configured: configured(),
    environment: environment(),
    connected,
    companyName: current?.companyName || '',
    realmId: connected ? current.realmId : '',
    connectedAt: current?.connectedAt || null,
    connectedBy: current?.connectedBy || '',
    refreshExpiresAt: current?.refreshExpiresAt || null,
    autoSync: current ? current.autoSync !== false : true,
    syncSince: current?.syncSince || '',
    itemName: current?.itemName || DEFAULT_ITEM_NAME,
    lastSync: current?.lastSync || null,
    pending,
    log: current?.log || []
  };
}

// ---- Connecting ----
async function startConnect(siteBase, by) {
  if (!configured()) throw userError('Add QUICKBOOKS_CLIENT_ID and QUICKBOOKS_CLIENT_SECRET to the server settings first.');
  const state = crypto.randomBytes(24).toString('hex');
  await save({ oauthState: crypto.createHash('sha256').update(state).digest('hex'), oauthStateExpires: Date.now() + 15 * 60 * 1000, oauthBy: by, oauthRedirect: redirectUri(siteBase), oauthSite: siteBase });
  const url = new URL(AUTHORIZE_URL);
  url.search = new URLSearchParams({ client_id: process.env.QUICKBOOKS_CLIENT_ID, response_type: 'code', scope: SCOPE, redirect_uri: redirectUri(siteBase), state }).toString();
  return url.toString();
}

async function tokenRequest(params) {
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { Authorization: basicAuth(), Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
    signal: AbortSignal.timeout(15000)
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw userError(`QuickBooks sign-in failed (${body.error || response.status}).`, 502);
  return body;
}

function tokenFields(body) {
  const now = Date.now();
  return {
    tokens: encrypt(JSON.stringify({ access: body.access_token, refresh: body.refresh_token })),
    accessExpiresAt: new Date(now + (Number(body.expires_in) || 3600) * 1000 - 60000).toISOString(),
    refreshExpiresAt: new Date(now + (Number(body.x_refresh_token_expires_in) || 8726400) * 1000).toISOString()
  };
}

// Where to send people back to after Intuit's page (the site they started from).
async function returnSite() {
  return (await record())?.oauthSite || '';
}

async function finishConnect({ code, state, realmId }) {
  const current = await record();
  const hash = crypto.createHash('sha256').update(String(state || '')).digest('hex');
  if (!current?.oauthState || current.oauthState !== hash || Date.now() > current.oauthStateExpires) {
    throw userError('That QuickBooks sign-in link expired. Start again from Connections.');
  }
  if (!code || !/^\d+$/.test(String(realmId || ''))) throw userError('QuickBooks did not send back a company.');
  const body = await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: current.oauthRedirect });
  await connections.update(current._id, {
    ...tokenFields(body),
    realmId: String(realmId),
    environment: environment(),
    connectedAt: new Date().toISOString(),
    connectedBy: current.oauthBy || '',
    oauthState: '',
    oauthStateExpires: 0,
    syncSince: current.syncSince || new Date().toISOString().slice(0, 10)
  });
  try {
    const info = await api('GET', `/companyinfo/${realmId}`);
    await save({ companyName: info.CompanyInfo?.CompanyName || '' });
  } catch {
    // The name is only for display.
  }
  await addLog({ ok: true, text: 'Connected' });
}

async function disconnect() {
  const current = await record();
  if (!current) return;
  const tokens = current.tokens ? JSON.parse(decrypt(current.tokens) || '{}') : {};
  if (tokens.refresh && configured()) {
    await fetch(REVOKE_URL, {
      method: 'POST',
      headers: { Authorization: basicAuth(), Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: tokens.refresh }),
      signal: AbortSignal.timeout(15000)
    }).catch(() => null);
  }
  await connections.update(current._id, { tokens: '', realmId: '', companyName: '', accessExpiresAt: '', refreshExpiresAt: '', itemId: '' });
  await addLog({ ok: true, text: 'Disconnected' });
}

// ---- Calling QuickBooks ----
let refreshing = null;
async function accessToken() {
  const current = await record();
  if (!current?.tokens || !current.realmId) throw userError('QuickBooks is not connected.');
  const tokens = JSON.parse(decrypt(current.tokens) || '{}');
  if (tokens.access && new Date(current.accessExpiresAt).getTime() > Date.now()) return { token: tokens.access, realmId: current.realmId };
  // Only one refresh at a time; Intuit rotates the refresh token.
  refreshing = refreshing || tokenRequest({ grant_type: 'refresh_token', refresh_token: tokens.refresh }).then(async (body) => {
    await connections.update(current._id, tokenFields(body));
    return body.access_token;
  });
  try {
    return { token: await refreshing, realmId: current.realmId };
  } catch (error) {
    await addLog({ ok: false, text: 'Sign-in expired. Reconnect QuickBooks.' });
    throw userError('QuickBooks sign-in expired. Reconnect it in Connections.', 401);
  } finally {
    refreshing = null;
  }
}

async function api(method, path, body) {
  const { token, realmId } = await accessToken();
  const url = new URL(`${apiBase()}/v3/company/${realmId}${path}`);
  url.searchParams.set('minorversion', String(MINOR_VERSION));
  const response = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = data.Fault?.Error?.[0];
    throw userError(`QuickBooks: ${detail?.Detail || detail?.Message || `error ${response.status}`}`, 502);
  }
  return data;
}
const query = (text) => api('GET', `/query?query=${encodeURIComponent(text)}`);
const quote = (text) => String(text).replace(/\\/g, '\\\\').replace(/'/g, "\\'");

// The product/service every sale is recorded against. Made the first time if needed.
async function salesItem() {
  const current = await record();
  if (current.itemId) return { value: current.itemId, name: current.itemName };
  const name = current.itemName || DEFAULT_ITEM_NAME;
  const found = (await query(`select * from Item where Name = '${quote(name)}'`)).QueryResponse?.Item?.[0];
  let item = found;
  if (!item) {
    const income = (await query("select * from Account where AccountType = 'Income' and Active = true maxresults 1")).QueryResponse?.Account?.[0];
    if (!income) throw userError('QuickBooks has no income account to record sales in.');
    item = (await api('POST', '/item', { Name: name, Type: 'Service', IncomeAccountRef: { value: income.Id } })).Item;
  }
  await save({ itemId: item.Id, itemName: item.Name });
  return { value: item.Id, name: item.Name };
}

// Orders paid with Stripe's test card are practice, not real sales.
const testPayment = (order) => order.paymentTestMode === true && Boolean(order.paymentIntentId || order.checkoutSessionId);

const money = (value) => Math.round(Number(value || 0) * 100) / 100;

function itemDescription(item) {
  const label = /^prepacked$/i.test(item.name || '') && item.flavor ? [item.flavor, item.size].filter(Boolean).join(' ') : [item.name, item.flavor && `(${item.flavor})`, item.size].filter(Boolean).join(' ');
  return label.slice(0, 4000);
}

// The sales receipt for one paid order. Lines add up exactly to the order total.
function salesReceipt(order, itemRef) {
  const ref = orders.reference(order);
  const lines = (order.items || []).map((item) => {
    const quantity = Number(item.quantity) || 1;
    const unit = money(item.price);
    return {
      DetailType: 'SalesItemLineDetail',
      Amount: money(unit * quantity),
      Description: itemDescription(item),
      SalesItemLineDetail: { ItemRef: itemRef, Qty: quantity, UnitPrice: unit }
    };
  });
  if (Number(order.deliveryFee) > 0) {
    lines.push({ DetailType: 'SalesItemLineDetail', Amount: money(order.deliveryFee), Description: 'Delivery fee', SalesItemLineDetail: { ItemRef: itemRef, Qty: 1, UnitPrice: money(order.deliveryFee) } });
  }
  const gross = money(lines.reduce((sum, line) => sum + line.Amount, 0));
  const total = money(order.total);
  if (gross > total) {
    const names = (order.discounts || []).map((discount) => discount.label).filter(Boolean).join(', ');
    lines.push({ DetailType: 'DiscountLineDetail', Amount: money(gross - total), Description: names || 'Discount', DiscountLineDetail: { PercentBased: false } });
  } else if (total > gross) {
    lines.push({ DetailType: 'SalesItemLineDetail', Amount: money(total - gross), Description: 'Other charges', SalesItemLineDetail: { ItemRef: itemRef, Qty: 1, UnitPrice: money(total - gross) } });
  }
  const customer = order.customer || {};
  const who = [customer.firstName, customer.lastName].filter(Boolean).join(' ');
  return {
    DocNumber: `SB-${ref}`.slice(0, 21),
    TxnDate: String(order.paidAt || order.createdAt || new Date().toISOString()).slice(0, 10),
    PrivateNote: [`Steel Barrel order #${ref}`, who, customer.email, customer.phone, order.paymentMethod && `Paid by ${order.paymentMethod}`].filter(Boolean).join(' · ').slice(0, 4000),
    ...(customer.email ? { BillEmail: { Address: customer.email } } : {}),
    Line: lines
  };
}

async function unsyncedOrders(current) {
  const since = current?.syncSince || '';
  return (await orders.list()).filter(
    (order) =>
      isPaid(order) &&
      !order.quickbooks?.id &&
      !/cancel|refund/i.test(order.status || '') &&
      !testPayment(order) &&
      (!since || String(order.paidAt || order.createdAt || '').slice(0, 10) >= since)
  );
}

async function syncOrder(order) {
  const fresh = await orders.get(order._id);
  if (!fresh || fresh.quickbooks?.id) return { skipped: true };
  const itemRef = await salesItem();
  const receipt = (await api('POST', '/salesreceipt', salesReceipt(fresh, itemRef))).SalesReceipt;
  await orders.update(fresh._id, { quickbooks: { id: receipt.Id, docNumber: receipt.DocNumber, syncedAt: new Date().toISOString() } });
  await addLog({ ok: true, text: `Order #${orders.reference(fresh)} sent as sales receipt ${receipt.DocNumber || receipt.Id}`, orderId: String(fresh._id) });
  return { id: receipt.Id };
}

async function syncAll() {
  const current = await record();
  if (!current?.tokens) throw userError('QuickBooks is not connected.');
  const pending = await unsyncedOrders(current);
  let sent = 0;
  const failed = [];
  for (const order of pending) {
    try {
      if (!(await syncOrder(order)).skipped) sent += 1;
    } catch (error) {
      failed.push(`#${orders.reference(order)}: ${error.message}`);
      await addLog({ ok: false, text: `Order #${orders.reference(order)} not sent: ${error.message}`, orderId: String(order._id) });
      if (error.status === 401) break;
    }
  }
  await save({ lastSync: { at: new Date().toISOString(), sent, failed: failed.length } });
  return { sent, failed };
}

// Runs when an order is paid, if "send automatically" is on.
async function autoSync(order) {
  const current = await record();
  if (!current?.tokens || current.autoSync === false || testPayment(order)) return;
  if (current.syncSince && String(order.paidAt || order.createdAt || '').slice(0, 10) < current.syncSince) return;
  try {
    await syncOrder(order);
  } catch (error) {
    await addLog({ ok: false, text: `Order #${orders.reference(order)} not sent: ${error.message}`, orderId: String(order._id) });
  }
}

async function settings(input) {
  const changes = {};
  if (input.autoSync !== undefined) changes.autoSync = Boolean(input.autoSync);
  if (input.syncSince !== undefined) {
    if (input.syncSince && !/^\d{4}-\d{2}-\d{2}$/.test(input.syncSince)) throw userError('Choose a date.');
    changes.syncSince = input.syncSince || '';
  }
  if (input.itemName !== undefined) {
    const name = String(input.itemName).trim().slice(0, 100);
    if (!name) throw userError('Enter the product/service name sales are recorded under.');
    changes.itemName = name;
    changes.itemId = '';
  }
  await save(changes);
  return status();
}

module.exports = { status, returnSite, startConnect, finishConnect, disconnect, syncAll, syncOrder, autoSync, settings, salesReceipt, configured, DEFAULT_ITEM_NAME };
