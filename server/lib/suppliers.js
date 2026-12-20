// Suppliers: who we buy from, how to order from them, when they deliver, and the
// account details staff need (account number, website login).
//
// A website password is kept encrypted (AES-256-GCM, key from SUPPLIER_SECRET_KEY,
// else CONNECTIONS_SECRET_KEY / ADMIN_TOKEN_SECRET). It never leaves the server in
// a list or form: only people with "See supplier passwords" can reveal it, and
// every reveal is recorded (who, when). Typing a new one replaces it; leaving the
// box blank keeps it; "Remove" clears it.
const crypto = require('crypto');
const store = require('./store');

const suppliers = store.collection('suppliers');
const reveals = store.collection('supplier_password_views');

const ORDER_METHODS = ['email', 'website', 'phone', 'api'];
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const tz = () => process.env.BUSINESS_TIMEZONE || 'America/Denver';

const userError = (message, status = 400) => Object.assign(new Error(message), { status });

function key() {
  const secret = process.env.SUPPLIER_SECRET_KEY || process.env.CONNECTIONS_SECRET_KEY || process.env.ADMIN_TOKEN_SECRET || 'river-city-admin-secret';
  return crypto.createHash('sha256').update(`supplier-logins:${secret}`).digest();
}
function encrypt(text) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), data.toString('base64')].join(':');
}
function decrypt(value) {
  const [version, iv, tag, data] = String(value || '').split(':');
  if (version !== 'v1') return '';
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

const text = (value, max) => String(value ?? '').trim().slice(0, max);
const money = (value, label) => {
  if (value === '' || value == null) return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) throw userError(`${label} must be an amount from 0 up, or blank.`);
  return Math.round(number * 100) / 100;
};

// What the form sends -> what's saved. `existing` keeps the password unless a
// new one is typed (or it's removed). `by` is who changed it.
function clean(body = {}, existing = {}, by = 'Staff') {
  const fields = {
    name: text(body.name, 120),
    contact: text(body.contact, 120),
    phone: text(body.phone, 40),
    email: text(body.email, 160).toLowerCase(),
    website: text(body.website, 300),
    notes: String(body.notes || '').slice(0, 2000),
    accountNumber: text(body.accountNumber, 80),
    // How orders go to them, and where.
    orderMethod: ORDER_METHODS.includes(body.orderMethod) ? body.orderMethod : 'email',
    orderEmail: text(body.orderEmail, 160).toLowerCase(),
    orderUrl: text(body.orderUrl, 500),
    connectionId: text(body.connectionId, 64),
    apiPath: text(body.apiPath, 300),
    loginUser: text(body.loginUser, 160),
    // Delivery: weekdays (0 = Sunday), and the order cutoff: so many days before
    // delivery, by a time of day (shop time).
    deliveryDays: [...new Set((Array.isArray(body.deliveryDays) ? body.deliveryDays : []).map(Number).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))].sort(),
    cutoffDays: Math.max(0, Math.min(14, Math.round(Number(body.cutoffDays ?? 1) || 0))),
    cutoffTime: /^([01]\d|2[0-3]):[0-5]\d$/.test(String(body.cutoffTime || '')) ? body.cutoffTime : '12:00',
    minimumOrder: money(body.minimumOrder, 'Minimum order'),
    // Send the draft by itself (email or API only), so many minutes before the cutoff.
    autoSend: Boolean(body.autoSend) && ['email', 'api'].includes(ORDER_METHODS.includes(body.orderMethod) ? body.orderMethod : 'email'),
    autoSendMinutes: Math.max(0, Math.min(1440, Math.round(Number(body.autoSendMinutes ?? 60) || 0))),
    deliveryFee: money(body.deliveryFee, 'Delivery fee')
  };
  if (!fields.name) throw userError('Give the supplier a name.');
  for (const [label, value] of [['email address', fields.email], ['order email', fields.orderEmail]]) {
    if (value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) throw userError(`That ${label} does not look right.`);
  }
  for (const [label, value] of [['website', fields.website], ['order page', fields.orderUrl]]) {
    if (value && !/^(https?:\/\/)?[^\s/]+\.[^\s]+$/i.test(value)) throw userError(`That ${label} does not look like a web address.`);
  }
  if (fields.orderMethod === 'email' && !fields.orderEmail && !fields.email) throw userError('Add the email address orders go to (or choose another way to order).');
  if (fields.orderMethod === 'api' && !fields.connectionId) throw userError('Choose the API connection orders go through (set one up under Settings > Connections).');
  // The password.
  const password = typeof body.password === 'string' ? body.password : '';
  if (password.length > 200) throw userError('That password is too long.');
  if (body.removePassword) Object.assign(fields, { loginSecret: '', passwordSetAt: '', passwordSetBy: '' });
  else if (password) Object.assign(fields, { loginSecret: encrypt(password), passwordSetAt: new Date().toISOString(), passwordSetBy: by });
  else Object.assign(fields, { loginSecret: existing.loginSecret || '', passwordSetAt: existing.passwordSetAt || '', passwordSetBy: existing.passwordSetBy || '' });
  return fields;
}

// A supplier as the back office sees it: never the password, only whether one is saved.
function publicView(supplier) {
  const { loginSecret, ...rest } = supplier;
  return { ...rest, hasPassword: Boolean(loginSecret), next: nextDelivery(supplier) };
}

async function reveal(id, who) {
  const supplier = await suppliers.get(id);
  if (!supplier) throw userError('Supplier not found.', 404);
  const password = decrypt(supplier.loginSecret);
  if (!password) throw userError(supplier.loginSecret ? "That password can't be read (the server's key changed). Type it again." : 'No password is saved for this supplier.');
  await reveals.insert({ supplierId: id, supplierName: supplier.name, at: new Date().toISOString(), byId: who.id || '', by: who.name || who.email || 'Staff' });
  return password;
}

async function revealLog(id) {
  return (await reveals.list()).filter((entry) => entry.supplierId === id).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 20);
}

// --- Delivery days and cutoffs (all in shop time, as "YYYY-MM-DD" and "YYYY-MM-DDTHH:mm") ---
function shopNow(now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz(), year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}
const addDays = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
// "YYYY-MM-DDTHH:mm" moved by so many minutes (shop time stays shop time).
const addMinutes = (local, minutes) => new Date(Date.parse(`${local}:00Z`) + minutes * 60000).toISOString().slice(0, 16);
// When orders for that delivery date must be in.
const cutoffFor = (supplier, date) => `${addDays(date, -(supplier.cutoffDays ?? 1))}T${supplier.cutoffTime || '12:00'}`;
const weekday = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();

// The next delivery we can still order for: { date, cutoff, label } or null.
function nextDelivery(supplier, now = new Date()) {
  const days = supplier.deliveryDays || [];
  if (!days.length) return null;
  const current = shopNow(now);
  const today = current.slice(0, 10);
  for (let offset = 0; offset < 30; offset += 1) {
    const date = addDays(today, offset);
    if (!days.includes(weekday(date))) continue;
    const cutoff = cutoffFor(supplier, date);
    if (cutoff > current) return { date, cutoff, label: `${DAY_NAMES[weekday(date)]} ${date.slice(5).replace('-', '/')}` };
  }
  return null;
}

module.exports = { collection: suppliers, ORDER_METHODS, DAY_NAMES, clean, publicView, reveal, revealLog, nextDelivery, cutoffFor, addMinutes, shopNow, encrypt, decrypt, userError };
