// Twilio delivery reports for texts (the Messaging Service's Delivery Status Callback).
// Twilio posts each text's progress: queued → sent → delivered, or undelivered/failed
// with an error code. We keep the furthest state on the message, never going back
// (reports can arrive out of order), alongside its own send status.
const auth = require('./auth');
const store = require('./store');
const communicationStore = require('./communicationStore');

const STATUS_PATH = '/api/communications/twilio/status';

// The address Twilio posts to, and that its signature is checked against.
function statusUrl() {
  return process.env.TWILIO_STATUS_CALLBACK_URL || `${auth.siteBase()}${STATUS_PATH}`;
}

const RANK = { accepted: 1, queued: 1, scheduled: 1, sending: 2, sent: 3, delivered: 4, read: 5, undelivered: 4, failed: 4, canceled: 4 };

// Twilio error codes, in words staff can act on.
const REASONS = {
  21211: 'Not a valid phone number',
  21408: 'Texting that country is not enabled',
  21610: 'Customer replied STOP',
  21612: 'Number cannot receive this text',
  21614: 'Not a mobile number',
  30003: 'Phone off or out of service',
  30004: 'Blocked by the recipient',
  30005: 'Number does not exist',
  30006: 'Landline or cannot receive texts',
  30007: 'Blocked by the carrier as spam',
  30008: 'Carrier error',
  30032: 'Toll-free number not verified',
  30034: 'Sending number not registered for texting'
};

function reasonFor(code) {
  if (!code) return '';
  return REASONS[Number(code)] || `Error ${code}`;
}

// "Delivered", "Failed: Landline or cannot receive texts", or '' when there's no report.
function deliveryLabel(message) {
  const status = String(message.deliveryStatus || '');
  if (!status) return '';
  const reason = message.deliveryReason ? `: ${message.deliveryReason}` : '';
  return {
    delivered: 'Delivered',
    read: 'Delivered (read)',
    sent: 'Sent to carrier',
    sending: 'Sending',
    undelivered: `Not delivered${reason}`,
    failed: `Failed${reason}`,
    canceled: 'Canceled',
    // SendGrid email events.
    bounce: 'Bounced',
    dropped: 'Not delivered',
    deferred: 'Delayed',
    open: 'Opened',
    click: 'Opened',
    spamreport: 'Marked as spam'
  }[status] || status;
}

function newer(current, next) {
  return (RANK[next] || 0) >= (RANK[current] || 0);
}

// Applies one signature-checked report. Returns how many messages it updated.
async function applyReport(body = {}) {
  const sid = String(body.MessageSid || body.SmsSid || '');
  const status = String(body.MessageStatus || body.SmsStatus || '').toLowerCase();
  if (!/^(SM|MM)[0-9a-f]{32}$/i.test(sid) || !RANK[status]) return 0;
  const errorCode = String(body.ErrorCode || '').replace(/\D/g, '');
  const patch = {
    deliveryStatus: status,
    deliveryErrorCode: errorCode,
    deliveryReason: ['undelivered', 'failed'].includes(status) ? reasonFor(errorCode) || 'Carrier did not say why' : '',
    deliveryAt: new Date().toISOString()
  };
  let updated = 0;

  // Automatic texts (order confirmations, reminders, marketing).
  const auto = communicationStore.current().messages;
  for (const message of await auto.list({ providerId: sid }, 5).catch(() => [])) {
    if (!newer(message.deliveryStatus, status)) continue;
    await auto.update(message._id, { ...patch, deliveryAt: new Date() });
    updated += 1;
  }

  // Texts staff sent from the back office.
  const office = store.collection('messages');
  for (const message of await office.list({ providerId: sid })) {
    if (!newer(message.deliveryStatus, status)) continue;
    await office.update(message._id, patch);
    updated += 1;
  }
  return updated;
}

module.exports = { STATUS_PATH, statusUrl, applyReport, deliveryLabel, reasonFor };
