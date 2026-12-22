const mongoose = require('mongoose');
const Preference = mongoose.model('CommunicationPreference', new mongoose.Schema({
  email: { type: String, unique: true, required: true }, phone: String,
  orderEmail: { type: Boolean, default: true }, orderSms: { type: Boolean, default: false },
  marketingEmail: { type: Boolean, default: false }, marketingSms: { type: Boolean, default: false },
  marketingPending: { type: Boolean, default: false },
  emailBlocked: { type: Boolean, default: false }, marketingBlocked: { type: Boolean, default: false },
  verifiedAt: Date,
  history: [{ at: Date, source: String, version: String, changes: mongoose.Schema.Types.Mixed }]
}, { timestamps: true }));
const Suppression = mongoose.model('SmsSuppression', new mongoose.Schema({
  phone: { type: String, unique: true }, blocked: Boolean,
  history: [{ at: Date, source: String, blocked: Boolean }]
}, { timestamps: true }));
const Message = mongoose.model('CommunicationMessage', new mongoose.Schema({
  key: { type: String, unique: true }, email: String, phone: String,
  kind: String, orderId: String, subject: String, text: String,
  // SMS log fields: category is 'transactional' or 'marketing'; body is the exact text
  // sent (or that would have been sent in a dry run); reason explains a suppression.
  category: String, campaignId: String, body: String, reason: String,
  // Automatic messages from the message builder: which one, and the order status it was for.
  automationId: String, wantStatus: String,
  // What triggered it, who for (rewards key) and the details it's worded from (refund amount, plan…).
  event: String, customerKey: String, data: mongoose.Schema.Types.Mixed,
  sendAfter: Date, expiresAt: Date, sentAt: Date,
  status: { type: String, default: 'queued' }, providerId: String,
  error: String, acceptedAt: Date, deliveryStatus: String,
  // Text delivery reports from Twilio's status callback.
  deliveryErrorCode: String, deliveryReason: String, deliveryAt: Date
}, { timestamps: true }).index({ status: 1, sendAfter: 1, createdAt: 1 }));
module.exports = { Preference, Suppression, Message };
