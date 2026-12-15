// Twilio delivery reports: signed reports update a text's delivery status, unsigned
// ones are refused, and an older report never overwrites a newer one.
// Run: node --test scripts/sms-delivery.test.cjs
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const crypto = require('crypto');

process.env.MONGODB_URI = '';
process.env.NOTIFICATIONS_ENABLED = '';
process.env.TWILIO_AUTH_TOKEN = crypto.randomBytes(16).toString('hex');
process.env.TWILIO_ACCOUNT_SID = `AC${'1'.repeat(32)}`;
process.env.PUBLIC_SITE_URL = 'https://example.test';

const express = require('express');
const communicationStore = require('../lib/communicationStore');
communicationStore.useBackend('memory');
const smsDelivery = require('../lib/smsDelivery');
const officeMessages = require('../lib/store').collection('messages');

let server;
before(async () => {
  const app = express();
  app.use('/api/communications', require('../routes/communicationRoutes'));
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
});
after(() => server.close());

function sign(params, url = smsDelivery.statusUrl()) {
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join('');
  return crypto.createHmac('sha1', process.env.TWILIO_AUTH_TOKEN).update(data).digest('base64');
}
function report(params, signature = sign(params)) {
  const { port } = server.address();
  const body = new URLSearchParams(params).toString();
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: smsDelivery.STATUS_PATH, method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Twilio-Signature': signature } }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.end(body);
  });
}
const sid = () => `SM${crypto.randomBytes(16).toString('hex')}`;

test('the callback address is on the public site', () => {
  assert.equal(smsDelivery.statusUrl(), 'https://example.test/api/communications/twilio/status');
});

test('a signed report marks an automatic text delivered; older reports do not undo it', async () => {
  const id = sid();
  const queued = await communicationStore.current().messages.queue({ key: `t-${id}`, kind: 'sms', phone: '+14065550100' });
  await communicationStore.current().messages.update(queued._id, { status: 'accepted', providerId: id });
  const base = { AccountSid: process.env.TWILIO_ACCOUNT_SID, MessageSid: id };

  assert.equal(await report({ ...base, MessageStatus: 'delivered' }), 204);
  assert.equal(await report({ ...base, MessageStatus: 'sent' }), 204);
  const [saved] = await communicationStore.current().messages.list({ providerId: id });
  assert.equal(saved.deliveryStatus, 'delivered');
  assert.equal(saved.status, 'accepted');
  assert.equal(smsDelivery.deliveryLabel(saved), 'Delivered');
});

test('a failed staff text records the reason in plain words', async () => {
  const id = sid();
  const message = await officeMessages.insert({ channel: 'Text', to: { phone: '4065550101' }, body: 'Hi', status: 'Sent', providerId: id });
  assert.equal(await report({ AccountSid: process.env.TWILIO_ACCOUNT_SID, MessageSid: id, MessageStatus: 'undelivered', ErrorCode: '30006' }), 204);
  const saved = await officeMessages.get(message._id);
  assert.equal(saved.deliveryStatus, 'undelivered');
  assert.equal(smsDelivery.deliveryLabel(saved), 'Not delivered: Landline or cannot receive texts');
});

test('unsigned, wrongly signed and other-account reports are refused', async () => {
  const id = sid();
  const message = await officeMessages.insert({ channel: 'Text', body: 'Hi', status: 'Sent', providerId: id });
  const params = { AccountSid: process.env.TWILIO_ACCOUNT_SID, MessageSid: id, MessageStatus: 'failed' };
  assert.equal(await report(params, ''), 403);
  assert.equal(await report(params, sign(params, 'https://example.test/api/communications/twilio')), 403);
  const other = { ...params, AccountSid: `AC${'2'.repeat(32)}` };
  assert.equal(await report(other), 403);
  assert.equal((await officeMessages.get(message._id)).deliveryStatus, undefined);
});
