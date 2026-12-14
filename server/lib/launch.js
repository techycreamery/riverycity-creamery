// Launch dates and tonight's ice cream party. Times are Missoula time (MST, UTC-7).
//
// Party night: orders are saved without a card (paid later by payment link). Delivery
// orders are taken and delivered from DELIVERY_STARTS_AT. Entering PARTY_NIGHT.code takes
// PARTY_NIGHT.percentOff off the order and removes the delivery fee.
// Change the times and code here to reuse it.
const PARTY_NIGHT = {
  startsAt: '2026-12-12T00:00:00-07:00',
  endsAt: '2026-12-13T05:00:00-07:00',
  code: 'XMAST',
  percentOff: 25,
  label: 'XMAST: 25% off',
  deliveryLabel: 'XMAST: free delivery'
};

// The first delivery day. Before it, delivery orders are refused, except on party night,
// when they are taken for delivery from this day on.
const DELIVERY_STARTS_AT = '2026-12-18T00:00:00-07:00';
const DELIVERY_STARTS_LABEL = 'December 18';
// The first day customers can pick up orders at the shop.
const PICKUP_STARTS_AT = '2026-12-16T00:00:00-07:00';
const PICKUP_STARTS_LABEL = 'December 16';

// Tests can pin the clock with STEEL_BARREL_CLOCK (an ISO time). Never set it in production.
function now() {
  const pinned = process.env.STEEL_BARREL_CLOCK;
  return pinned ? new Date(pinned) : new Date();
}

function partyNightActive(at = now()) {
  return at >= new Date(PARTY_NIGHT.startsAt) && at < new Date(PARTY_NIGHT.endsAt);
}

function deliveryOpen(at = now()) {
  return at >= new Date(DELIVERY_STARTS_AT);
}

module.exports = {
  PARTY_NIGHT,
  DELIVERY_STARTS_AT,
  DELIVERY_STARTS_LABEL,
  PICKUP_STARTS_AT,
  PICKUP_STARTS_LABEL,
  now,
  partyNightActive,
  deliveryOpen
};
