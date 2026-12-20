// Permissions, editable roles, per-person extras and staff photos.
// Run: node --test scripts/permissions.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-perm-'));
process.env.MONGODB_URI = '';
process.env.ADMIN_EMAIL = 'owner@test.local';
const permissions = require('../lib/permissions');
const staffUsers = require('../lib/staffUsers');
const staffPhotos = require('../lib/staffPhotos');
const { can, rolesChanged } = require('../lib/adminAuth');

// Runs a route guard against a signed-in user and says what it answered.
async function guard(user, ...keys) {
  const token = (await staffUsers.users.get(user._id)) ? require('../lib/auth').sign({ sub: user._id, email: user.email, role: user.role, kind: 'staff', issuedAt: Date.now(), expiresAt: Date.now() + 60000 }, process.env.ADMIN_TOKEN_SECRET || 'river-city-admin-secret') : '';
  const req = { headers: { authorization: `Bearer ${token}` }, get: () => '' };
  let status = 200;
  const res = { status: (code) => { status = code; return { json: () => {} }; } };
  await can(...keys)(req, res, () => {});
  return { status, admin: req.admin };
}

test('built-in roles keep today\'s access', async () => {
  const roles = await permissions.list();
  const of = (id) => roles.find((role) => role._id === id).permissions;
  assert.deepEqual(of('owner'), permissions.ALL);
  assert.ok(of('manager').includes('orders.refund') && of('manager').includes('catalog.edit'));
  assert.ok(!of('manager').includes('users.manage') && !of('manager').includes('connections.manage'));
  assert.ok(of('staff').includes('orders.manage') && of('staff').includes('catalog.stock'));
  assert.ok(!of('staff').includes('orders.refund') && !of('staff').includes('catalog.edit') && !of('staff').includes('customers.manage'));
});

test('routes allow and refuse by permission; extras add on top of a role', async () => {
  const { user: staff } = await staffUsers.invite({ email: 'sam@test.local', name: 'Sam', role: 'staff' }, { role: 'owner' });
  assert.equal((await guard(staff, 'orders.manage')).status, 200);
  assert.equal((await guard(staff, 'orders.refund')).status, 403);
  assert.equal((await guard(staff)).status, 200);
  await staffUsers.updateUser(staff._id, { extraPermissions: ['orders.refund', 'made.up'] }, { _id: 'x', role: 'owner' });
  rolesChanged();
  const after = await guard(staff, 'orders.refund');
  assert.equal(after.status, 200);
  assert.ok(!after.admin.permissions.includes('made.up'));
  assert.equal(after.admin.roleName, 'Staff');
});

test('custom roles: create, change, refuse duplicates; owner role locked', async () => {
  const lead = await permissions.create({ name: 'Kitchen lead', permissions: ['catalog.view', 'catalog.edit', 'nope'] });
  assert.deepEqual(lead.permissions, ['catalog.view', 'catalog.edit']);
  await assert.rejects(permissions.create({ name: 'kitchen LEAD' }), /already a role/);
  await assert.rejects(permissions.update('owner', { permissions: [] }), /can’t be changed/);
  const manager = await permissions.update('manager', { permissions: ['orders.view'] });
  assert.deepEqual(manager.permissions, ['orders.view']);
  await assert.rejects(permissions.remove('staff'), /can’t be deleted/);

  const { user } = await staffUsers.invite({ email: 'kim@test.local', name: 'Kim', role: lead._id }, { role: 'owner' });
  rolesChanged();
  assert.equal((await guard(user, 'catalog.edit')).status, 200);
  assert.equal((await guard(user, 'orders.view')).status, 403);
  await permissions.update(lead._id, { permissions: ['orders.view'] });
  rolesChanged();
  assert.equal((await guard(user, 'catalog.edit')).status, 403);
  // A deleted role gives nothing.
  await permissions.remove(lead._id);
  rolesChanged();
  assert.equal((await guard(user, 'orders.view')).status, 403);
});

test('only owners make or change owners', async () => {
  await assert.rejects(staffUsers.invite({ email: 'o2@test.local', name: 'O', role: 'owner' }, { role: 'manager' }), /Only an owner/);
  const { user: owner } = await staffUsers.invite({ email: 'o3@test.local', name: 'O3', role: 'owner' }, { role: 'owner' });
  await assert.rejects(staffUsers.updateUser(owner._id, { active: false }, { _id: 'm', role: 'manager' }), /Only an owner/);
  await assert.rejects(staffUsers.invite({ email: 'z@test.local', name: 'Z', role: 'ghost' }, { role: 'owner' }), /Choose a role/);
});

test('staff photos: saved, replaced, served, removed', async () => {
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);
  await assert.rejects(staffPhotos.save('u1', Buffer.from('hello world'), 'image/jpeg'), /isn't a photo/);
  await assert.rejects(staffPhotos.save('u1', jpeg, 'text/plain'), /JPG, PNG or WebP/);
  const first = await staffPhotos.save('u1', jpeg, 'image/jpeg');
  const second = await staffPhotos.save('u1', jpeg, 'image/jpeg');
  assert.notEqual(first, second);
  assert.equal(await staffPhotos.get(first.split('/').pop()), null);
  assert.equal((await staffPhotos.get(second.split('/').pop())).mime, 'image/jpeg');
  assert.equal((await staffPhotos.urlsByUser()).u1, second);
  await staffPhotos.remove('u1');
  assert.equal((await staffPhotos.urlsByUser()).u1, undefined);
  assert.equal(await staffPhotos.get('../../etc/passwd'), null);
});
