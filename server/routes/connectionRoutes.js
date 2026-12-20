// Connections (mounted at /api/admin, owners only), plus the page QuickBooks
// sends people back to after signing in (/api/quickbooks/callback).
const express = require('express');
const auth = require('../lib/auth');
const connections = require('../lib/connections');
const { emailConfigured, emailSender } = require('../lib/communications');
const quickbooks = require('../lib/quickbooks');
const orders = require('../lib/orders');
const { can, actorName } = require('../lib/adminAuth');

const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (error) {
    if (!error.status) console.error('Connections error:', error.message);
    res.status(error.status || 500).json({ error: error.status ? error.message : 'Something went wrong. Try again.' });
  }
};

const admin = express.Router();

admin.get('/connections', can('connections.manage'), handle(async (req, res) => {
  res.json({
    connections: (await connections.list()).filter((entry) => entry.type === 'custom'),
    quickbooks: await quickbooks.status(),
    events: connections.EVENTS,
    authTypes: connections.AUTH_TYPES,
    builtIn: {
      stripe: { connected: Boolean(process.env.STRIPE_SECRET_KEY), mode: String(process.env.STRIPE_SECRET_KEY || '').startsWith('sk_live') ? 'live' : 'test', webhook: Boolean(process.env.STRIPE_WEBHOOK_SECRET) },
      sendgrid: { connected: emailConfigured('orders'), from: emailSender('orders') },
      twilio: { connected: Boolean(process.env.TWILIO_ACCOUNT_SID && (process.env.TWILIO_AUTH_TOKEN || process.env.TWILIO_API_KEY_SECRET)) },
      sending: process.env.NOTIFICATIONS_ENABLED === 'true',
      database: require('mongoose').connection.readyState === 1
    }
  });
}));

// Everything the site runs on, and what still needs setting up.
// Site Setup → Dependencies: the last library check (server/reports/dependencies.json,
// written by scripts/check-dependencies.cjs) and what this server is actually running.
admin.get('/site-setup/dependencies', can('site.setup'), handle(async (req, res) => {
  const fs = require('fs');
  const path = require('path');
  let report = null;
  try {
    report = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'reports', 'dependencies.json'), 'utf8'));
  } catch {
    report = null;
  }
  const pkg = require('../package.json');
  const running = Object.keys(pkg.dependencies || {}).map((name) => {
    let version = '';
    try {
      version = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'node_modules', name, 'package.json'), 'utf8')).version;
    } catch {
      version = '';
    }
    return { name, version };
  });
  res.json({ report, live: { node: process.version, packages: running } });
}));

admin.get('/site-setup', can('site.setup'), handle(async (req, res) => {
  res.json(await require('../lib/siteSetup').overview());
}));
admin.post('/site-setup/check-database', can('site.setup'), handle(async (req, res) => {
  res.json(await require('../lib/siteSetup').checkDatabase());
}));

admin.post('/connections', can('connections.manage'), handle(async (req, res) => {
  res.status(201).json({ connection: await connections.create(req.body || {}, actorName(req)) });
}));
admin.patch('/connections/:id', can('connections.manage'), handle(async (req, res) => {
  res.json({ connection: await connections.update(req.params.id, req.body || {}) });
}));
admin.delete('/connections/:id', can('connections.manage'), handle(async (req, res) => {
  await connections.remove(req.params.id);
  res.json({ ok: true });
}));
admin.post('/connections/:id/test', can('connections.manage'), handle(async (req, res) => {
  res.json({ result: await connections.test(req.params.id) });
}));
admin.post('/connections/:id/send-test-event', can('connections.manage'), handle(async (req, res) => {
  const connection = await connections.connections.get(req.params.id);
  if (!connection || connection.type !== 'custom') throw connections.userError('Connection not found.', 404);
  if (!connection.eventPath && !connection.events?.length) throw connections.userError('Choose which events to send first.');
  const sample = { _id: 'test-order-000000', status: 'Paid', paymentStatus: 'paid', total: 7.95, amountPaid: 7.95, fulfillmentMethod: 'pickup', customer: { firstName: 'Test', lastName: 'Customer', email: 'test@example.invalid', phone: '' }, items: [{ name: 'Prepacked', flavor: 'Chocolate', size: 'Pint', quantity: 1, price: 7.95 }], createdAt: new Date().toISOString() };
  res.json({ result: await connections.deliver(connection, connection.events?.[0] || 'order.paid', { order: sample }) });
}));

// ---- QuickBooks ----
admin.post('/connections/quickbooks/connect', can('connections.manage'), handle(async (req, res) => {
  res.json({ url: await quickbooks.startConnect(auth.siteBase(req), actorName(req)) });
}));
admin.post('/connections/quickbooks/disconnect', can('connections.manage'), handle(async (req, res) => {
  await quickbooks.disconnect();
  res.json({ quickbooks: await quickbooks.status() });
}));
admin.post('/connections/quickbooks/sync', can('connections.manage'), handle(async (req, res) => {
  const result = await quickbooks.syncAll();
  res.json({ result, quickbooks: await quickbooks.status() });
}));
admin.patch('/connections/quickbooks', can('connections.manage'), handle(async (req, res) => {
  res.json({ quickbooks: await quickbooks.settings(req.body || {}) });
}));
admin.post('/orders/:id/quickbooks', can('orders.refund'), handle(async (req, res) => {
  const found = await require('../lib/orders').get(req.params.id);
  if (found && !require('../lib/adminAuth').inScope(req, found)) throw Object.assign(new Error("That order isn't in the store you're looking at."), { status: 404 });
  const order = await orders.get(req.params.id);
  if (!order) throw connections.userError('Order not found.', 404);
  if (!connections.isPaid(order)) throw connections.userError('Only paid orders go to QuickBooks.');
  await quickbooks.syncOrder(order);
  res.json({ order: await orders.get(req.params.id) });
}));

// ---- Back from Intuit's sign-in page ----
const publicRoutes = express.Router();
publicRoutes.get('/quickbooks/callback', async (req, res) => {
  const site = (await quickbooks.returnSite().catch(() => '')) || auth.siteBase(req);
  const back = (result) => res.redirect(`${site}/admin?quickbooks=${result}#Connections`);
  if (req.query.error) return back('cancelled');
  try {
    await quickbooks.finishConnect({ code: req.query.code, state: req.query.state, realmId: req.query.realmId });
    back('connected');
  } catch (error) {
    console.error('QuickBooks connect failed:', error.message);
    back('failed');
  }
});

module.exports = { admin, publicRoutes };
