// Render the same HTML and embedded photos as SendGrid, without a send or
// any real preference token. node server/scripts/order-confirmation-preview.cjs [pickup|delivery]
const { orderConfirmation } = require('../lib/communications');

function previewHtml(order) {
  const { html, attachments } = orderConfirmation(order, { test: true });
  const data = new Map(attachments.map(a => [a.content_id, 'data:' + a.type + ';base64,' + a.content]));
  return html.replace(/src="cid:([^"]+)"/g, (_, id) => 'src="' + data.get(id) + '"');
}

function renderPreview(fulfillmentMethod = 'pickup') {
  if (!['pickup', 'delivery'].includes(fulfillmentMethod)) throw new Error('Choose pickup or delivery.');
  return previewHtml({
    reference: 'RCC-DEMO', createdAt: '2026-12-09T18:00:00Z', fulfillmentMethod,
    pickupTime: 'December 10 at 4:00 PM',
    deliveryWindow: 'December 10, 4:00–6:00 PM',
    customer: { firstName: 'Alex', address: '123 Example Lane, Missoula, MT' },
    items: ['Chocolate Chip', 'Matcha'].map(flavor => ({ name: 'Prepacked', flavor, size: 'Pint', quantity: 1, price: 7.95 })),
    subtotal: 15.90, total: 15.90, paymentStatus: 'succeeded'
  });
}

if (require.main === module) process.stdout.write(renderPreview(process.argv[2]));
module.exports = { renderPreview, previewHtml };
