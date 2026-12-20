// Website traffic and A/B tests: the site's side (config and events, no sign-in)
// and the back office's side (Reports → Traffic and Reports → A/B tests).
const express = require('express');
const analytics = require('../lib/siteAnalytics');
const googleData = require('../lib/googleAnalyticsData');
const { can, companyView, actorName } = require('../lib/adminAuth');

const handle = (fn) => (req, res) => fn(req, res).catch((error) => {
  const status = error.status || error.statusCode || 500;
  if (status >= 500) console.error('Site analytics error:', error.message);
  res.status(status).json({ error: status >= 500 ? 'Something went wrong.' : error.message });
});

// ---- Public (mounted under /api) ----
const publicRoutes = express.Router();
publicRoutes.get('/site-config', handle(async (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.json(await analytics.publicConfig());
}));
// The site sends events with navigator.sendBeacon (text/plain), so read either.
publicRoutes.post('/t', express.text({ type: 'text/plain', limit: '4kb' }), handle(async (req, res) => {
  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      body = {};
    }
  }
  const result = await analytics.record(body || {}, { userAgent: req.get('user-agent') || '', ip: req.ip || '' });
  res.status(result.ok ? 204 : 400).end();
}));

// ---- Back office (mounted under /api/admin) ----
const admin = express.Router();
admin.get('/traffic/settings', can('reports.view'), companyView, handle(async (req, res) => {
  res.json({ settings: await analytics.getSettings() });
}));
admin.put('/traffic/settings', can('site.setup'), companyView, handle(async (req, res) => {
  res.json({ settings: await analytics.saveSettings(req.body || {}, actorName(req)) });
}));
admin.get('/reports/traffic', can('reports.view'), companyView, handle(async (req, res) => {
  res.json(await analytics.trafficReport({ from: req.query.from, to: req.query.to }));
}));
// Google Analytics' own numbers, read with a service account (Reports → Traffic).
admin.get('/reports/traffic/google', can('reports.view'), companyView, handle(async (req, res) => {
  res.json(await googleData.report({ from: req.query.from, to: req.query.to }));
}));
admin.get('/traffic/google', can('reports.view'), companyView, handle(async (req, res) => {
  res.json({ google: await googleData.status() });
}));
admin.put('/traffic/google', can('site.setup'), companyView, handle(async (req, res) => {
  res.json({ google: await googleData.connect(req.body || {}, actorName(req)) });
}));
admin.delete('/traffic/google', can('site.setup'), companyView, handle(async (req, res) => {
  res.json({ google: await googleData.disconnect() });
}));
admin.get('/experiments', can('reports.view'), companyView, handle(async (req, res) => {
  const list = await analytics.listExperiments();
  res.json({ experiments: list, slots: analytics.SLOTS, goals: analytics.GOALS });
}));
admin.get('/experiments/:id/results', can('reports.view'), companyView, handle(async (req, res) => {
  res.json(await analytics.results(req.params.id));
}));
admin.post('/experiments', can('experiments.manage'), companyView, handle(async (req, res) => {
  res.json({ experiment: await analytics.saveExperiment('', req.body || {}, actorName(req)) });
}));
admin.put('/experiments/:id', can('experiments.manage'), companyView, handle(async (req, res) => {
  res.json({ experiment: await analytics.saveExperiment(req.params.id, req.body || {}, actorName(req)) });
}));
admin.post('/experiments/:id/:action', can('experiments.manage'), companyView, handle(async (req, res) => {
  res.json({ experiment: await analytics.setStatus(req.params.id, req.params.action, actorName(req), req.body?.winner || '') });
}));
admin.delete('/experiments/:id', can('experiments.manage'), companyView, handle(async (req, res) => {
  res.json(await analytics.removeExperiment(req.params.id));
}));

module.exports = { publicRoutes, admin };
