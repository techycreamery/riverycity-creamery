const test = require('node:test');
const assert = require('node:assert/strict');
const orderLayout = require('../lib/orderLayout');

test('a layout is cleaned: names trimmed, products de-duplicated, dates checked', () => {
  const layout = orderLayout.cleanLayout({
    filters: [
      { id: 'holiday', name: '  Holiday  ', products: ['party-box', 'take-home:Candy Cane', 'party-box'], showFrom: '11-15', showUntil: '12-31' },
      { name: 'Cakes', products: ['ice-cream-cake'] }
    ],
    all: ['take-home:Chocolate', 'ice-cream-cake'],
    known: ['take-home:Chocolate', 'ice-cream-cake', 'party-box']
  });
  assert.equal(layout.filters[0].name, 'Holiday');
  assert.equal(layout.filters[0].id, 'holiday');
  assert.deepEqual(layout.filters[0].products, ['party-box', 'take-home:Candy Cane']);
  assert.equal(layout.filters[0].showFrom, '11-15');
  assert.match(layout.filters[1].id, /^[a-f0-9]{12}$/);
  assert.equal(layout.filters[1].showFrom, undefined);
});

test('bad layouts are refused with a reason', () => {
  const refuse = (body, pattern) => assert.throws(() => orderLayout.cleanLayout(body), (error) => error.status === 400 && pattern.test(error.message));
  refuse({}, /list of filters/);
  refuse({ filters: [{ name: '' }] }, /needs a name/);
  refuse({ filters: [{ name: 'All' }] }, /always there/);
  refuse({ filters: [{ name: 'Cakes' }, { name: 'cakes' }] }, /two filters/);
  refuse({ filters: [{ name: 'Holiday', showFrom: '11-15' }] }, /both a start and an end/);
  refuse({ filters: [{ name: 'Holiday', showFrom: '13-01', showUntil: '12-31' }] }, /month and day/);
  refuse({ filters: [{ name: 'Cakes', products: 'ice-cream-cake' }] }, /must be a list/);
  refuse({ filters: [{ name: 'x'.repeat(41) }] }, /too long/);
});

test('managers save, the website reads, and reset goes back to built-in', async () => {
  const express = require('express');
  const staffUsers = require('../lib/staffUsers');
  const routes = require('../routes/orderLayoutRoutes');
  const app = express();
  app.use(express.json());
  app.use('/api/admin', routes.admin);
  app.use('/api', routes.publicRoutes);
  const server = app.listen(0);
  const realFromToken = staffUsers.fromToken;
  staffUsers.fromToken = async (token) => (token === 'manager' ? { _id: 'm1', role: 'manager', name: 'Mia' } : token === 'staff' ? { _id: 's1', role: 'staff' } : null);
  try {
    const base = `http://127.0.0.1:${server.address().port}/api`;
    const call = (path, { method = 'GET', body, token } = {}) =>
      fetch(base + path, {
        method,
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: body ? JSON.stringify(body) : undefined
      }).then(async (response) => ({ status: response.status, body: await response.json() }));

    assert.deepEqual((await call('/menu/order-layout')).body, { layout: null });
    const body = { filters: [{ name: 'Cakes', products: ['ice-cream-cake'] }], all: ['ice-cream-cake'], known: ['ice-cream-cake'] };
    assert.equal((await call('/admin/order-layout', { method: 'PUT', body })).status, 401);
    assert.equal((await call('/admin/order-layout', { method: 'PUT', body, token: 'staff' })).status, 403);
    const saved = await call('/admin/order-layout', { method: 'PUT', body, token: 'manager' });
    assert.equal(saved.status, 200);
    assert.equal(saved.body.layout.filters[0].name, 'Cakes');

    const site = (await call('/menu/order-layout')).body.layout;
    assert.deepEqual(site.filters.map((filter) => filter.name), ['Cakes']);
    // The feed comes filled in: saved order first, then today's other products.
    assert.equal(site.all[0], 'ice-cream-cake');
    assert.ok(site.all.includes('take-home:Chocolate'));
    assert.ok(site.known.includes('take-home:Chocolate'));
    assert.equal(site.updatedBy, undefined);

    const refused = await call('/admin/order-layout', { method: 'PUT', body: { filters: [{ name: 'All' }] }, token: 'manager' });
    assert.equal(refused.status, 400);

    assert.equal((await call('/admin/order-layout', { method: 'DELETE', token: 'manager' })).status, 200);
    assert.deepEqual((await call('/menu/order-layout')).body, { layout: null });
  } finally {
    staffUsers.fromToken = realFromToken;
    server.close();
  }
});
