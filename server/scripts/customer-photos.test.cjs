// Customers' profile photos on the account page.
// Run: node --test scripts/customer-photos.test.cjs
const { test, after } = require('node:test');
const assert = require('node:assert/strict');

process.env.MONGODB_URI = '';
process.env.NOTIFICATIONS_ENABLED = '';
const express = require('express');
const customers = require('../lib/customers');

const app = express();
app.use(express.json());
app.use('/api', require('../routes/customerLinkRoutes'));
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}`;
after(() => server.close());

// The smallest real PNG: 1x1 pixel.
const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000' + '1f15c4890000000d49444154789c6300010000050001' + '0d0a2db40000000049454e44ae426082', 'hex');
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);

async function signedIn(email) {
  const record = await customers.accountForContact({ email });
  return (await customers.signInWithLink(customers.emailLinkToken(record))).token;
}

const upload = (token, body, type) =>
  fetch(`${base}/api/account/photo`, { method: 'POST', headers: { 'Content-Type': type, ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body });

test('a customer adds, replaces and removes their photo', async () => {
  const token = await signedIn('photo.person@example.invalid');

  const first = await upload(token, PNG, 'image/png');
  assert.equal(first.status, 200);
  const { customer } = await first.json();
  assert.match(customer.photoUrl, /^\/api\/account\/photos\/[a-f0-9]{32}$/);
  assert.equal(customer.photoId, undefined, 'the id is only shown as an address');

  const served = await fetch(`${base}${customer.photoUrl}`);
  assert.equal(served.status, 200);
  assert.equal(served.headers.get('content-type'), 'image/png');
  assert.match(served.headers.get('cache-control'), /immutable/);
  assert.deepEqual(Buffer.from(await served.arrayBuffer()), PNG);

  // A new photo gets a new address; the old one is gone.
  const second = await (await upload(token, JPEG, 'image/jpeg')).json();
  assert.notEqual(second.customer.photoUrl, customer.photoUrl);
  assert.equal((await fetch(`${base}${customer.photoUrl}`)).status, 404);

  const me = await (await fetch(`${base}/api/account/me`, { headers: { Authorization: `Bearer ${token}` } })).json();
  assert.equal(me.customer.photoUrl, second.customer.photoUrl);

  const removed = await (await fetch(`${base}/api/account/photo`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } })).json();
  assert.equal(removed.customer.photoUrl, '');
  assert.equal((await fetch(`${base}${second.customer.photoUrl}`)).status, 404);
});

test('only real photos, only when signed in', async () => {
  const token = await signedIn('photo.checks@example.invalid');
  assert.equal((await upload('', PNG, 'image/png')).status, 401);

  const fake = await upload(token, Buffer.from('<svg onload=alert(1)>'), 'image/png');
  assert.equal(fake.status, 400);
  assert.match((await fake.json()).error, /isn't a photo/);

  const wrongType = await fetch(`${base}/api/account/photo`, { method: 'POST', headers: { 'Content-Type': 'text/html', Authorization: `Bearer ${token}` }, body: '<b>hi</b>' });
  assert.equal(wrongType.status, 400);

  const huge = await upload(token, Buffer.concat([JPEG, Buffer.alloc(500 * 1024)]), 'image/jpeg');
  assert.equal(huge.status, 413);

  assert.equal((await fetch(`${base}/api/account/photos/not-an-id`)).status, 404);
  assert.equal((await fetch(`${base}/api/account/photos/${'a'.repeat(32)}`)).status, 404);
});
