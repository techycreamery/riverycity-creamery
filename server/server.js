const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
require('dotenv').config();

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb', verify: (req, res, buffer) => { req.rawBody = buffer; } }));
// Express 5 leaves req.body undefined when a request has no JSON body; the routes expect {}.
app.use((req, res, next) => { if (req.body === undefined) req.body = {}; next(); });
app.use('/api/communications', require('./routes/communicationRoutes'));

const deliveryWindowsRoutes = require('./routes/deliveryWindowsRoutes');
const orderRoutes = require('./routes/orderRoutes');
const orderSupportRoutes = require('./routes/orderSupportRoutes');
const adminRoutes = require('./routes/adminRoutes');
const staffRoutes = require('./routes/staffRoutes');
const paymentRoutes = require('./routes/paymentRoutes');
app.use('/api/delivery-windows', deliveryWindowsRoutes);
app.use('/api/menu', require('./routes/menuRoutes'));
const orderLayoutRoutes = require('./routes/orderLayoutRoutes');
app.use('/api/admin', orderLayoutRoutes.admin);
app.use('/api', orderLayoutRoutes.publicRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/order-support', orderSupportRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/admin', require('./routes/officeRoutes'));
// Back-office users' profile photos (random ids, so safe to serve without a login).
app.get('/api/staff-photos/:id', async (req, res) => {
  try {
    const photo = await require('./lib/staffPhotos').get(req.params.id);
    if (!photo) return res.status(404).end();
    res.set({ 'Content-Type': photo.mime, 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' });
    return res.send(photo.buffer);
  } catch {
    return res.status(500).end();
  }
});
app.use('/api/admin', require('./routes/teamRoutes'));
app.use('/api/admin', require('./routes/pricingRoutes'));
const subscriptionRoutes = require('./routes/subscriptionRoutes');
app.use('/api/admin', subscriptionRoutes.admin);
app.use('/api', subscriptionRoutes.publicRoutes);
const connectionRoutes = require('./routes/connectionRoutes');
app.use('/api/admin', connectionRoutes.admin);
app.use('/api', connectionRoutes.publicRoutes);
const socialRoutes = require('./routes/socialRoutes');
const storeRoutes = require('./routes/storeRoutes');
app.use('/api/admin', storeRoutes.admin);
app.use('/api', storeRoutes.publicRoutes);
app.use('/api/admin', socialRoutes.admin);
app.use('/api', socialRoutes.publicRoutes);
// Uploaded photos and videos. Random file names; long cache since a file never changes.
// Photos live in the database (lib/media.js); older uploads and videos on disk.
app.use('/api/media', express.static(require('./lib/media').MEDIA_DIR, { maxAge: '30d', immutable: true, index: false }));
app.get('/api/media/:file', async (req, res) => {
  try {
    const found = await require('./lib/media').read(req.params.file);
    if (!found) return res.status(404).end();
    res.set('Cache-Control', 'public, max-age=2592000, immutable');
    res.type(found.mime).send(found.buffer);
  } catch (error) {
    console.error('Media error:', error.message);
    res.status(500).end();
  }
});
app.use('/api', require('./routes/customerLinkRoutes'));
app.use('/api/staff', staffRoutes);

app.get('/', (req, res) => {
  res.send('Steel Barrel Creamery API is running.');
});

const PORT = process.env.PORT || 5001;
const startServer = () => {
  require('./lib/communications').startWorker();
  require('./lib/orderPayments').startPaymentChecks();
  require('./lib/supplierOrders').startAutoSend();
  if (mongoose.connection.readyState !== 1) {
    // Without MongoDB, make sure every party-night order is in the saved orders file.
    const added = require('./lib/inMemoryOrders').importOrders(require('./lib/partyOrderLog').readAll());
    if (added) console.log(`Loaded ${added} party orders into the order list.`);
  }
  require('./lib/flavorPrices').reload();
  app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
};

if (!process.env.MONGODB_URI) {
  console.warn('MONGODB_URI is not set. Starting with in-memory order storage.');
  startServer();
} else {
  mongoose.connect(process.env.MONGODB_URI)
    .then(() => {
      startServer();
      require('./lib/orderLookup').backfillOrderReferences()
        .then((count) => { if (count) console.log(`Added references to ${count} existing orders.`); })
        .catch(() => console.error('Order reference backfill failed; lookups by reference may miss older orders.'));
      // Everyone who has ordered gets an account behind the scenes (safe to repeat).
      require('./lib/orders').list()
        .then((list) => require('./lib/customers').syncFromOrders(list))
        .then((count) => { if (count) console.log(`Made accounts for ${count} customers from their orders.`); })
        .catch((error) => console.error('Customer account backfill failed:', error.message));
    })
    .catch(err => console.error('MongoDB connection failed:', err));
}
