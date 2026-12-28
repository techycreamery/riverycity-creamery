// Back office → Website → Banners: the home page's banner through the year.
// The website reads them from /api/site-config (lib/siteAnalytics.js).
const express = require('express');
const homeBanners = require('../lib/homeBanners');
const { can, actorName } = require('../lib/adminAuth');

const handle = (fn) => (req, res) => fn(req, res).catch((error) => {
  if (!error.status) console.error('Banner error:', error.message);
  res.status(error.status || 500).json({ error: error.status ? error.message : 'Something went wrong. Try again.' });
});

const router = express.Router();
router.get('/home-banners', can('website.manage'), handle(async (req, res) => {
  res.json({ banners: await homeBanners.list() });
}));
router.post('/home-banners', can('website.manage'), handle(async (req, res) => {
  const saved = await homeBanners.save('', req.body || {}, actorName(req));
  res.status(201).json({ saved, banners: await homeBanners.list() });
}));
router.put('/home-banners/:id', can('website.manage'), handle(async (req, res) => {
  const saved = await homeBanners.save(req.params.id, req.body || {}, actorName(req));
  res.json({ saved, banners: await homeBanners.list() });
}));
router.delete('/home-banners/:id', can('website.manage'), handle(async (req, res) => {
  await homeBanners.remove(req.params.id);
  res.json({ banners: await homeBanners.list() });
}));

module.exports = router;
