// Render the same HTML and embedded photos as SendGrid, without a send or
// any real preference token.
// node server/scripts/order-confirmation-preview.cjs [pickup|delivery|payment|schedule]
const { orderConfirmation, linkEmail } = require('../lib/communications');

function inline({ html, attachments }) {
  const data = new Map(attachments.map(a => [a.content_id, 'data:' + a.type + ';base64,' + a.content]));
  return html.replace(/src="cid:([^"]+)"/g, (_, id) => 'src="' + data.get(id) + '"');
}
function previewHtml(order) { return inline(orderConfirmation(order, { test: true })); }

function demoOrder(fulfillmentMethod, paid = true) {
  return {
    reference: 'RCC-DEMO', createdAt: '2026-12-09T18:00:00Z', fulfillmentMethod,
    pickupTime: 'December 10 at 4:00 PM',
    deliveryWindow: 'December 10, 4:00–6:00 PM',
    customer: { firstName: 'Alex', address: '123 Example Lane, Missoula, MT' },
    items: ['Chocolate Chip', 'Matcha'].map(flavor => ({ name: 'Prepacked', flavor, size: 'Pint', quantity: 1, price: 7.95 })),
    subtotal: 15.90, total: 15.90, paymentStatus: paid ? 'succeeded' : 'unpaid'
  };
}

function renderPreview(mode = 'pickup') {
  if (mode === 'payment') {
    const link = 'https://steelbarrelcreamery.com/pay/demo-token';
    return inline(linkEmail('payment-link', demoOrder('pickup', false), link,
      `Hi Alex, thanks for your Steel Barrel Creamery order (#RCC-DEMO: 2 pints). The total is $15.90. You can pay securely here: ${link}`, { test: true }));
  }
  if (mode === 'schedule') {
    const link = 'https://steelbarrelcreamery.com/schedule/demo-token';
    return inline(linkEmail('schedule-link', demoOrder('pickup'), link,
      `Hi Alex, you can choose or change the pickup time for your Steel Barrel Creamery order #RCC-DEMO here: ${link}`, { test: true }));
  }
  if (!['pickup', 'delivery'].includes(mode)) throw new Error('Choose pickup, delivery, payment or schedule.');
  return previewHtml(demoOrder(mode));
}

if (require.main === module) process.stdout.write(renderPreview(process.argv[2]));
module.exports = { renderPreview, previewHtml };
