const mongoose = require('mongoose');

const orderItemSchema = new mongoose.Schema(
  {
    productId: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true },
    flavor: { type: String, trim: true },
    size: { type: String, trim: true },
    cakeBuild: {
      shape: { type: String, trim: true },
      topLayer: { type: String, trim: true },
      middle: { type: String, trim: true },
      additionalMiddleLayers: [{ type: String, trim: true }],
      bottomLayer: { type: String, trim: true },
      sauces: [{ type: String, trim: true }],
      message: { type: String, trim: true }
    },
    customizations: {
      type: mongoose.Schema.Types.Mixed
    },
    quantity: { type: Number, required: true, min: 1 },
    price: { type: Number, required: true, min: 0 }
  },
  { _id: false }
);

const customerSchema = new mongoose.Schema(
  {
    firstName: { type: String, required: true, trim: true },
    // Phone and in-person orders may not have every detail.
    lastName: { type: String, trim: true },
    fullName: { type: String, required: true, trim: true },
    email: { type: String, trim: true, lowercase: true },
    phone: { type: String, trim: true },
    address: { type: String, trim: true }
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema({
  customer: { type: customerSchema, required: true },
  fulfillmentMethod: {
    type: String,
    enum: ['pickup', 'delivery'],
    default: 'pickup'
  },
  pickupTime: { type: String, trim: true },
  // The store a pickup order is collected from (lib/stores.js).
  storeId: { type: String, trim: true },
  // The paired kiosk an order was placed on (lib/devices.js); source is then 'kiosk'.
  deviceId: { type: String, trim: true },
  storeName: { type: String, trim: true },
  deliveryWindow: { type: String, trim: true },
  notes: { type: String, trim: true, maxlength: 500 },
  items: {
    type: [orderItemSchema],
    validate: [(items) => items.length > 0, 'Order must include at least one item.']
  },
  subtotal: { type: Number, min: 0 },
  deliveryZip: { type: String, trim: true },
  deliveryFee: { type: Number, min: 0, default: 0 },
  discountCode: { type: String, trim: true },
  // Placed with a friend's referral code (lib/referrals.js): { code, benefit }.
  referral: { type: mongoose.Schema.Types.Mixed },
  discounts: { type: [{ _id: false, label: String, amount: Number }], default: [] },
  discountTotal: { type: Number, min: 0, default: 0 },
  total: { type: Number, required: true, min: 0 },
  // Short customer-facing reference (last 6 characters of the id), indexed so
  // lookups by reference don't scan every order. Set automatically on save.
  reference: { type: String, trim: true, index: true },
  communicationConsent: { type: mongoose.Schema.Types.Mixed },
  // When the customer ticked "I have read and agree to the Terms of Service and Privacy Policy".
  termsAcceptedAt: { type: Date },
  communicationsQueued: { type: Boolean, default: false },
  paymentTestMode: { type: Boolean, default: true },
  paymentProvider: {
    type: String,
    trim: true
  },
  paymentIntentId: {
    type: String,
    trim: true,
    sparse: true,
    index: true
  },
  paymentStatus: {
    type: String,
    trim: true
  },
  // Where the order came from: 'party-night', 'phone' or 'in-person' (taken in the back
  // office; takenBy is who entered it). Website orders leave it empty.
  takenBy: { type: String, trim: true },
  source: {
    type: String,
    trim: true
  },
  amountPaid: {
    type: Number,
    min: 0
  },
  // 'Apple Pay' or 'Google Pay' when the card came from a phone wallet.
  paymentWallet: { type: String, trim: true },
  paymentMethodBrand: {
    type: String,
    trim: true
  },
  paymentMethodLast4: {
    type: String,
    trim: true
  },
  status: {
    type: String,
    default: 'Pending'
  },
  // Back office: workflow history, staff notes, and one-time customer links.
  statusHistory: { type: [mongoose.Schema.Types.Mixed], default: [] },
  // When its items came off stock (lib/stock.js), and what was taken, to put back if cancelled.
  stockTakenAt: { type: Date },
  stockTaken: { type: [mongoose.Schema.Types.Mixed], default: undefined },
  adminNotes: { type: String, trim: true, maxlength: 4000 },
  tags: { type: [String], default: [] },
  // Refunds: each { at, amountCents, method, reason, by, stripeRefundId?, storeCreditId? }.
  refunds: { type: [mongoose.Schema.Types.Mixed], default: [] },
  refundedAmount: { type: Number, default: 0 },
  refundStatus: { type: String, trim: true },
  storeCreditUsed: { type: Number, default: 0 },
  paymentToken: { type: String, index: true, sparse: true },
  paymentLinkCreatedAt: { type: Date },
  checkoutSessionId: { type: String },
  // Checkout sessions already counted as paid (kept when an edit raises the price).
  paidSessions: { type: [String], default: [] },
  // Changes after the order was placed: each { at, by, channel, reason, before, after, money }.
  edits: { type: [mongoose.Schema.Types.Mixed], default: [] },
  paidAt: { type: Date },
  scheduleToken: { type: String, index: true, sparse: true },
  // Set once the order has been sent to QuickBooks as a sales receipt.
  quickbooks: { id: String, docNumber: String, syncedAt: String },
  scheduleLinkCreatedAt: { type: Date },
  createdAt: {
    type: Date,
    default: Date.now
  },
  updatedAt: {
    type: Date
  }
});

// Lookups by email (order lookup, support chat) and the staff queue (open orders,
// oldest first) use these instead of scanning every order.
orderSchema.index({ 'customer.email': 1, createdAt: -1 });
orderSchema.index({ status: 1, createdAt: 1 });

orderSchema.pre('save', function setReference() {
  if (!this.reference) {
    this.reference = String(this._id).slice(-6).toUpperCase();
  }
});

module.exports = mongoose.model('Order', orderSchema);
