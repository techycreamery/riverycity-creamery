const mongoose = require('mongoose');

// One thing a code takes off. A code can have several (for example free delivery
// plus 10% off the cart).
const benefitSchema = new mongoose.Schema(
  {
    // delivery: the delivery fee. order: the cart total. category: every item of a
    // type (see lib/discounts.js CATEGORIES). item: one product, optionally one flavor/size.
    target: { type: String, enum: ['delivery', 'order', 'category', 'item'], required: true },
    // percent: value is 0-100. amount: value is dollars (per unit for category/item).
    type: { type: String, enum: ['percent', 'amount'], required: true },
    value: { type: Number, required: true, min: 0 },
    category: { type: String, trim: true },
    productId: { type: String, trim: true },
    flavor: { type: String, trim: true },
    size: { type: String, trim: true }
  },
  { _id: false }
);

const discountCodeSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, trim: true, uppercase: true, unique: true },
    description: { type: String, trim: true, maxlength: 200 },
    active: { type: Boolean, default: true },
    startsAt: { type: Date },
    endsAt: { type: Date },
    // Total redemptions allowed across all customers; empty means unlimited.
    maxUses: { type: Number, min: 1 },
    timesUsed: { type: Number, default: 0 },
    // When set, only these emails can use the code.
    allowedEmails: { type: [String], default: [] },
    // ...or these phone numbers (10 digits).
    allowedPhones: { type: [String], default: [] },
    // Cart subtotal (dollars) needed before the code works.
    minSubtotal: { type: Number, min: 0 },
    benefits: {
      type: [benefitSchema],
      validate: [(list) => list.length > 0, 'A code needs at least one discount.']
    }
  },
  { timestamps: true }
);

module.exports = mongoose.models.DiscountCode || mongoose.model('DiscountCode', discountCodeSchema);
