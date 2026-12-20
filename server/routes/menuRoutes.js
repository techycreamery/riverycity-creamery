const express = require('express');
const { TAKE_HOME_SIZE_LIST } = require('../lib/pricing');

const router = express.Router();

// The take-home sizes and prices, in display order, straight from the server's
// price list, so the website never shows a size or price the server won't charge.
// byFlavor: flavors with their own sizes and prices (back office Products).
// ?store=<id>: at that store's prices and availability (the website sends the
// customer's pickup store); otherwise the home store's.
router.get('/sizes', async (req, res) => {
  const flavorPrices = require('../lib/flavorPrices');
  await flavorPrices.ready();
  const storeId = flavorPrices.knownStore(req.query.store);
  res.set('Cache-Control', 'no-cache');
  res.json({
    takeHome: TAKE_HOME_SIZE_LIST.map((size) => ({
      name: size.name,
      price: size.cents / 100,
      ...(size.short ? { short: size.short } : {})
    })),
    byFlavor: flavorPrices.allFlavorSizes(storeId),
    // Flavors with a product: { online, available, reason, photos, photoStyle }.
    status: flavorPrices.allFlavorStatus(storeId)
  });
});

// Everything the customer app needs to show the menu: flavors, sizes, products,
// builder choices with prices, and today's quick filters (lib/menu.js).
router.get('/catalog', async (req, res) => {
  try {
    const layout = await require('../lib/orderLayout').liveLayout();
    const flavorPrices = require('../lib/flavorPrices');
    await flavorPrices.ready();
    res.set('Cache-Control', 'no-cache');
    res.json(flavorPrices.withStore(flavorPrices.knownStore(req.query.store), () => require('../lib/menu').catalog(layout)));
  } catch (error) {
    console.error('Menu catalog error:', error.message);
    res.status(500).json({ error: 'The menu could not be loaded. Try again.' });
  }
});

// The order page's "Sort by": products ranked most popular (ordered most in the
// last 90 days, then all time) and top rated (rated by enough customers, then
// most ordered). Only the order of product keys is shared, never counts.
// Ties keep the order page's own order.
router.get('/rankings', async (req, res) => {
  try {
    const { sortKeys } = require('../lib/orderSort');
    const layout = await require('../lib/orderLayout').liveLayout();
    const keys = layout?.all || require('../lib/menu').orderProducts().map((product) => product.key);
    const stats = await require('../lib/orderStats').getStats();
    const byAllTime = sortKeys(keys, { sort: 'mostOrdered', window: 0 }, stats);
    res.set('Cache-Control', 'public, max-age=300');
    res.json({
      popular: sortKeys(byAllTime, { sort: 'mostOrdered', window: 90 }, stats),
      topRated: sortKeys(keys, { sort: 'rating' }, stats)
    });
  } catch (error) {
    console.error('Menu rankings error:', error.message);
    res.status(500).json({ error: 'Sorting is unavailable right now.' });
  }
});

module.exports = router;
