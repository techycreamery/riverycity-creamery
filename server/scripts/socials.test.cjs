// Socials: accounts (and the public footer list) and the post planner.
// Run: node --test scripts/socials.test.cjs
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-socials-'));
process.env.MONGODB_URI = '';
process.env.NOTIFICATIONS_ENABLED = '';
process.env.ADMIN_EMAIL = 'test-owner@example.invalid';
process.env.ADMIN_PASSWORD = `test-${crypto.randomBytes(8).toString('hex')}`;
process.env.ADMIN_TOKEN_SECRET = crypto.randomBytes(24).toString('hex');

const express = require('express');
let server;
let ownerToken;
function call(method, url, body, token = ownerToken) {
  const { port } = server.address();
  return new Promise((resolve, reject) => {
    const headers = { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
    const req = http.request({ host: '127.0.0.1', port, path: url, method, headers }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body: data ? JSON.parse(data) : null }));
    });
    req.on('error', reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

before(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/admin', require('../routes/adminRoutes'));
  app.use('/api/admin', require('../routes/officeRoutes'));
  app.use('/api/admin', require('../routes/teamRoutes'));
  const routes = require('../routes/socialRoutes');
  app.use('/api/admin', routes.admin);
  app.use('/api', routes.publicRoutes);
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  ownerToken = (await call('POST', '/api/admin/login', { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD }, null)).body.token;
});
after(() => server.close());

async function newTeamMember(name, email, role) {
  const invite = await call('POST', '/api/admin/users', { name, email, role });
  const token = new URL(invite.body.link).searchParams.get('token');
  const setup = await call('POST', `/api/admin/setup/${token}`, { password: `pw-${crypto.randomBytes(8).toString('hex')}` }, null);
  return { id: setup.body.admin.id, token: setup.body.token };
}

test('social accounts: checked addresses, footer list, managers only', async () => {
  assert.equal((await call('GET', '/api/admin/socials', null, null)).status, 401);
  const staff = await newTeamMember('Stu Staff', 'stu@example.invalid', 'staff');
  assert.equal((await call('GET', '/api/admin/socials', null, staff.token)).status, 403);

  const insta = await call('POST', '/api/admin/social-accounts', { platform: 'instagram', handle: '@rivercity_creamery', followers: 512, notes: 'Shared login in the safe' });
  assert.equal(insta.status, 201);
  assert.equal(insta.body.account.url, 'https://www.instagram.com/rivercity_creamery');
  assert.equal(insta.body.account.handle, 'rivercity_creamery');
  assert.equal((await call('POST', '/api/admin/social-accounts', { platform: 'facebook', url: 'https://evil.example.invalid/steelbarrel' })).status, 400);
  assert.equal((await call('POST', '/api/admin/social-accounts', { platform: 'facebook', url: 'http://facebook.com/x' })).status, 400);
  assert.equal((await call('POST', '/api/admin/social-accounts', { platform: 'tiktok', handle: 'bad handle!' })).status, 400);
  const hidden = await call('POST', '/api/admin/social-accounts', { platform: 'tiktok', handle: 'steelbarrel', showOnSite: false });
  assert.equal(hidden.body.account.url, 'https://www.tiktok.com/@steelbarrel');

  const footer = await call('GET', '/api/socials', null, null);
  assert.equal(footer.status, 200);
  assert.deepEqual(footer.body.accounts, [{ platform: 'instagram', label: 'Instagram', handle: 'rivercity_creamery', url: 'https://www.instagram.com/rivercity_creamery' }]);
  assert.equal(JSON.stringify(footer.body).includes('safe'), false, 'notes and followers stay private');
});

test('post planner: caption limits, Ready posts make a task, Posted closes it', async () => {
  const mia = await newTeamMember('Mia Social', 'mia-social@example.invalid', 'manager');
  assert.equal((await call('POST', '/api/admin/social-posts', { caption: '' })).status, 400);
  assert.equal((await call('POST', '/api/admin/social-posts', { caption: 'x'.repeat(300), platforms: ['x'] })).status, 400);
  assert.equal((await call('POST', '/api/admin/social-posts', { title: 'Ready with nowhere to go', status: 'Ready' })).status, 400);

  const idea = await call('POST', '/api/admin/social-posts', { caption: 'Candy Cane is back!\nCome get a pint.' });
  assert.equal(idea.status, 201);
  assert.equal(idea.body.post.title, 'Candy Cane is back!');
  assert.equal(idea.body.post.taskId || '', '');

  const plannedAt = '2026-12-18T17:30:00-07:00';
  const ready = await call('PATCH', `/api/admin/social-posts/${idea.body.post._id}`, { platforms: ['instagram', 'facebook'], status: 'Ready', plannedAt, assigneeId: mia.id, hashtags: '#missoula' });
  assert.equal(ready.status, 200);
  const taskId = ready.body.post.taskId;
  assert.ok(taskId, 'a task for whoever posts it');
  const tasks = (await call('GET', '/api/admin/tasks', null, mia.token)).body.tasks;
  const task = tasks.find((entry) => entry._id === taskId);
  assert.match(task.title, /Post to Instagram, Facebook: Candy Cane is back!/);
  assert.equal(task.dueDate, '2026-12-18');
  assert.equal(task.assigneeId, mia.id);
  const bell = (await call('GET', '/api/admin/notifications', null, mia.token)).body.notifications;
  assert.ok(bell.some((entry) => entry.link?.tab === 'Socials'));

  // Saving again updates the same task rather than making another.
  const moved = await call('PATCH', `/api/admin/social-posts/${idea.body.post._id}`, { plannedAt: '2026-12-19T12:00:00-07:00' });
  assert.equal(moved.body.post.taskId, taskId);

  const posted = await call('PATCH', `/api/admin/social-posts/${idea.body.post._id}`, { status: 'Posted', postedLinks: { instagram: 'https://www.instagram.com/p/abc123' } });
  assert.equal(posted.status, 200);
  assert.ok(posted.body.post.postedAt);
  const after = (await call('GET', '/api/admin/tasks', null, mia.token)).body.tasks.find((entry) => entry._id === taskId);
  assert.equal(after.status, 'Complete');
  assert.equal((await call('PATCH', `/api/admin/social-posts/${idea.body.post._id}`, { postedLinks: { instagram: 'https://example.invalid/p' } })).status, 400);
});
