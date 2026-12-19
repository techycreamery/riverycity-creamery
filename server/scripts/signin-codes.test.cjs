// Sign-in codes for the phone app: emailed or texted, typed into the app.
// Run: node --test scripts/signin-codes.test.cjs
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

const verify = (body) =>
  fetch(`${base}/api/account/code/verify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

test('an emailed code signs them in once', async () => {
  const record = await customers.accountForContact({ email: 'Code.Person@example.invalid' });
  const code = await customers.newSignInCode(record, { via: 'email' });
  assert.match(code, /^\d{6}$/);

  const response = await verify({ email: 'code.person@example.invalid', code });
  assert.equal(response.status, 200);
  const session = await response.json();
  assert.ok(session.token);
  assert.equal(session.customer.email, 'code.person@example.invalid');
  assert.equal(session.customer.signInCode, undefined, 'the code is never sent back');

  const me = await fetch(`${base}/api/account/me`, { headers: { Authorization: `Bearer ${session.token}` } });
  assert.equal(me.status, 200);

  // Used up.
  assert.equal((await verify({ email: 'code.person@example.invalid', code })).status, 401);
});

test('a texted code proves the phone, so its orders show', async () => {
  const record = await customers.accountForContact({ phone: '(406) 555-0199' });
  const code = await customers.newSignInCode(record, { via: 'sms' });
  const session = await (await verify({ phone: '406-555-0199', code })).json();
  assert.ok(session.token);
  assert.equal((await customers.customers.get(record._id)).verifiedPhone, '4065550199');
});

test('wrong codes: five tries, then a new code is needed', async () => {
  const record = await customers.accountForContact({ email: 'guesser@example.invalid' });
  const code = await customers.newSignInCode(record, { via: 'email' });
  const wrong = code === '000000' ? '111111' : '000000';
  for (let i = 0; i < 4; i += 1) {
    const response = await verify({ email: 'guesser@example.invalid', code: wrong });
    assert.equal(response.status, 401);
    assert.match((await response.json()).error, /wrong or has expired/);
  }
  const last = await verify({ email: 'guesser@example.invalid', code: wrong });
  assert.match((await last.json()).error, /Too many wrong tries/);
  // Even the right code no longer works.
  assert.equal((await verify({ email: 'guesser@example.invalid', code })).status, 401);
  // Asking again gives a fresh code that works.
  const fresh = await customers.newSignInCode(record, { via: 'email' });
  assert.equal((await verify({ email: 'guesser@example.invalid', code: fresh })).status, 200);
});

test('a code for one email does not open another account', async () => {
  const one = await customers.accountForContact({ email: 'one@example.invalid' });
  await customers.accountForContact({ email: 'two@example.invalid' });
  const code = await customers.newSignInCode(one, { via: 'email' });
  assert.equal((await verify({ email: 'two@example.invalid', code })).status, 401);
  // An email code can't be used as a phone code.
  assert.equal((await verify({ phone: '4065550100', code })).status, 401);
});

test('expired codes fail', async () => {
  const record = await customers.accountForContact({ email: 'late@example.invalid' });
  const code = await customers.newSignInCode(record, { via: 'email' });
  const saved = (await customers.customers.get(record._id)).signInCode;
  await customers.customers.update(record._id, { signInCode: { ...saved, expiresAt: Date.now() - 1000 } });
  assert.equal((await verify({ email: 'late@example.invalid', code })).status, 401);
});

test('asking for a code always answers the same', async () => {
  const response = await fetch(`${base}/api/account/link`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'someone@example.invalid', app: true }) });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
});
