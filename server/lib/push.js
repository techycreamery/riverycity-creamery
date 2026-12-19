const store = require('./store');
const auth = require('./auth');

// Push notifications to the phone app, through Expo's push service.
// A signed-in customer's phone registers its Expo push token; when one of their
// orders moves along (we're making it, it's ready, it's on its way, cancelled),
// each of their phones that wants order updates gets a notification. Tapping it
// opens that order in the app.
// Nothing is sent unless notifications are on (NOTIFICATIONS_ENABLED=true and a
// database); otherwise each message is only recorded as a dry run.
const devices = store.collection('push_devices');
const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const BRAND = 'Steel Barrel Creamery';

const isToken = (token) => /^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,}\]$/.test(String(token || ''));
const phoneDigits = (phone) => String(phone || '').replace(/\D/g, '').slice(-10);

// ---- Devices ----
// orderUpdates left out keeps what the phone had (on for a new phone).
async function register(customer, { token, platform, orderUpdates } = {}) {
  if (!isToken(token)) throw new Error("That isn't a push token from the app.");
  const now = new Date().toISOString();
  // One record per phone: signing in as someone else moves the phone to them.
  const existing = await devices.findOne({ token });
  const keep = existing && existing.customerId === String(customer._id) ? existing.orderUpdates !== false : true;
  const fields = { customerId: String(customer._id), platform: platform === 'android' ? 'android' : 'ios', orderUpdates: orderUpdates === undefined ? keep : orderUpdates !== false, updatedAt: now };
  if (existing) return devices.update(existing._id, fields);
  return devices.insert({ token, ...fields, createdAt: now });
}

// Signing out (or turning notifications off) takes the phone off their account.
async function unregister(customer, token) {
  const existing = await devices.findOne({ token: String(token || '') });
  if (existing && existing.customerId === String(customer._id)) await devices.remove(existing._id);
}

const forCustomer = async (customer, token) => {
  const found = await devices.findOne({ token: String(token || '') });
  return found && found.customerId === String(customer._id) ? found : null;
};

// The phones of whoever owns the order: the account with its email, and any
// account that proved the order's phone number is theirs.
async function devicesForOrder(order) {
  const customers = store.collection('customers');
  const email = auth.normalizeEmail(order?.customer?.email);
  const phone = phoneDigits(order?.customer?.phone);
  const owners = (await customers.list()).filter(
    (customer) => customer.active !== false && ((email && auth.normalizeEmail(customer.email) === email) || (phone.length === 10 && customer.verifiedPhone === phone))
  );
  if (!owners.length) return [];
  const ids = new Set(owners.map((customer) => String(customer._id)));
  return (await devices.list()).filter((device) => ids.has(device.customerId) && device.orderUpdates !== false);
}

// ---- What to say ----
const reference = (order) => String(order._id).slice(-6).toUpperCase();

function orderMessage(order, status) {
  const ref = `#${reference(order)}`;
  const where = order.storeName ? ` at ${order.storeName}` : '';
  switch (status) {
    case 'In Progress':
      return { title: "We're making your order", body: `Order ${ref} is being made now.` };
    case 'Ready':
      return order.fulfillmentMethod === 'delivery'
        ? { title: 'Your order is ready', body: `Order ${ref} is packed and heading out soon.` }
        : { title: 'Ready for pickup', body: `Order ${ref} is ready${where}. Come grab it while it's cold!` };
    case 'Out for Delivery':
      return { title: 'On its way', body: `Order ${ref} is out for delivery. Make some room in the freezer!` };
    case 'Cancelled':
      return { title: 'Order cancelled', body: `Order ${ref} was cancelled. Questions? Give us a call.` };
    default:
      return null;
  }
}

// ---- Sending ----
// Swapped out in tests.
let transport = async (messages) => {
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
  if (process.env.EXPO_ACCESS_TOKEN) headers.Authorization = `Bearer ${process.env.EXPO_ACCESS_TOKEN}`;
  const response = await fetch(EXPO_PUSH_URL, { method: 'POST', headers, body: JSON.stringify(messages) });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.errors?.[0]?.message || `Expo push failed (${response.status}).`);
  return payload.data || [];
};
const setTransport = (next) => {
  transport = next;
};

const live = () => require('./communications').enabled();
const sent = []; // The latest pushes (or dry runs), newest last; for checking.

async function send(list, { dryRun = !live() } = {}) {
  if (!list.length) return [];
  if (dryRun) {
    for (const message of list) sent.push({ ...message, status: 'dry-run', at: new Date().toISOString() });
    sent.splice(0, Math.max(0, sent.length - 200));
    return list.map(() => ({ status: 'dry-run' }));
  }
  const results = [];
  for (let start = 0; start < list.length; start += 100) {
    const chunk = list.slice(start, start + 100);
    const tickets = await transport(chunk);
    chunk.forEach((message, index) => {
      const ticket = tickets[index] || {};
      results.push(ticket);
      sent.push({ ...message, status: ticket.status || 'unknown', at: new Date().toISOString() });
    });
  }
  sent.splice(0, Math.max(0, sent.length - 200));
  // Phones that uninstalled the app: stop sending to them.
  for (let index = 0; index < results.length; index += 1) {
    if (results[index]?.details?.error === 'DeviceNotRegistered') {
      const gone = await devices.findOne({ token: list[index].to });
      if (gone) await devices.remove(gone._id);
    }
  }
  return results;
}

// Called when an order's status changes. Never throws: a push is a nice extra,
// and must not get in the way of saving the order.
async function orderStatusChanged(order) {
  try {
    const text = orderMessage(order, order.status);
    if (!text) return [];
    if (order.paymentTestMode && process.env.NOTIFICATIONS_ALLOW_TEST !== 'true') return [];
    const phones = await devicesForOrder(order);
    const orderId = String(order._id);
    return await send(
      phones.map((device) => ({ to: device.token, sound: 'default', title: text.title, body: text.body, data: { orderId, kind: 'order' }, channelId: 'orders' }))
    );
  } catch (error) {
    console.error(`Push for order ${reference(order)} didn't go out: ${error.message}`);
    return [];
  }
}

module.exports = { register, unregister, forCustomer, devicesForOrder, orderMessage, orderStatusChanged, send, setTransport, sent, isToken, devices, BRAND };
