const express = require('express');
const { TAKE_HOME_SIZE_LIST } = require('../lib/pricing');

const router = express.Router();

// The take-home sizes and prices, in display order, straight from the server's
// price list, so the website never shows a size or price the server won't charge.
router.get('/sizes', (req, res) => {
  res.set('Cache-Control', 'no-cache');
  res.json({
    takeHome: TAKE_HOME_SIZE_LIST.map((size) => ({
      name: size.name,
      price: size.cents / 100,
      ...(size.short ? { short: size.short } : {})
    }))
  });
});

// Everything the customer app needs to show the menu: flavors, sizes, products,
// builder choices with prices, and today's quick filters (lib/menu.js).
router.get('/catalog', async (req, res) => {
  try {
    const layout = await require('../lib/orderLayout').liveLayout();
    res.set('Cache-Control', 'no-cache');
    res.json(require('../lib/menu').catalog(layout));
  } catch (error) {
    console.error('Menu catalog error:', error.message);
    res.status(500).json({ error: 'The menu could not be loaded. Try again.' });
  }
});

module.exports = router;
