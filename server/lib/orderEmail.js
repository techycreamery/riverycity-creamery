const fs = require('node:fs');
const path = require('node:path');
const { formatLocal } = require('./smsSchedule');
const { unsubscribeByEmail } = require('./emailFooter');

const template = fs.readFileSync(path.join(__dirname, '../email/order-confirmation.html'), 'utf8');
const images = path.join(__dirname, '../email/images');
const files = new Set(fs.readdirSync(images));
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cents = n => Math.round(Number(n || 0) * 100);
const money = n => (n < 0 ? '−' : '') + '$' + (Math.abs(n) / 100).toFixed(2);

function flavorPhoto(flavor) {
  const slug = String(flavor || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  return [slug + '-scoop.png', slug + '-container.png'].find(name => files.has(name));
}

function totals(order) {
  const rows = [];
  if (order.subtotal != null) rows.push(['Subtotal', cents(order.subtotal)]);
  if (order.deliveryFee) rows.push(['Delivery fee', cents(order.deliveryFee)]);
  for (const d of order.discounts || []) rows.push([d.label || 'Discount', -cents(d.amount)]);
  if (!order.discounts?.length && order.discountTotal) rows.push(['Discount', -cents(order.discountTotal)]);
  const paid = ['paid', 'succeeded'].includes(order.paymentStatus);
  if (!paid && order.amountPaid) rows.push(['Already paid', -cents(order.amountPaid)]);
  rows.push(paid ? ['Total paid', cents(order.total)] : ['Total due', Math.max(0, cents(order.total) - cents(order.amountPaid))]);
  return rows;
}

function renderOrderEmail(order, details, { unsubscribe = unsubscribeByEmail, preferences, test = false } = {}) {
  const attachments = new Map();
  function embed(filename) {
    const id = filename + '@steelbarrelcreamery.com';
    if (!attachments.has(id)) {
      attachments.set(id, {
        type: 'image/png', filename, disposition: 'inline', content_id: id,
        content: fs.readFileSync(path.join(images, filename)).toString('base64')
      });
    }
    return 'cid:' + id;
  }
  const logo = embed('creamery-logo.png');
  const rows = (order.items || []).map(item => {
    const name = !item.name || /^(prepacked|ice cream)$/i.test(item.name)
      ? item.flavor || item.name : [item.name, item.flavor].filter(Boolean).join(' · ');
    const photo = flavorPhoto(item.flavor || item.name);
    const container = photo?.endsWith('-container.png');
    const size = [item.size, 'Qty ' + item.quantity].filter(Boolean).join(' · ');
    const imageCell = photo ? `<td class="product-image-cell" width="98" style="width:98px;padding:17px 0;border-bottom:1px solid #e9e0d4;">
      <img class="${container ? 'container-image' : 'product-image'}" src="${embed(photo)}" alt="${escape(item.flavor || name)} ${container ? 'container' : 'scoop'}"
        width="${container ? 52 : 82}" style="width:${container ? 52 : 82}px;height:auto;background-color:#f0e5d5;border-radius:12px;" /></td>` : '';
    return `<tr>${imageCell}
      <td colspan="${photo ? 1 : 2}" style="padding:17px 8px 17px 0;border-bottom:1px solid #e9e0d4;">
        <div class="product-name" style="font-size:16px;line-height:23px;font-weight:bold;">${escape(name)}${escape(item.dietaryNote)}</div>
        <div style="padding-top:4px;font-size:13px;line-height:20px;color:#68747a;">${escape(size)}</div>
      </td>
      <td align="right" style="padding:17px 0;border-bottom:1px solid #e9e0d4;font-size:15px;white-space:nowrap;">${money(cents(item.price) * item.quantity)}</td>
    </tr>`;
  });
  const summary = totals(order);
  summary.forEach(([label, amount], index) => {
    const style = index === summary.length - 1 ? 'padding:14px 0 4px;font-size:19px;font-weight:bold;' : 'padding:12px 0 0;font-size:14px;color:#465f71;';
    rows.push(`<tr><td colspan="2" style="${style}">${escape(label)}</td><td align="right" style="${style}white-space:nowrap;">${money(amount)}</td></tr>`);
  });
  const placed = new Date(order.createdAt || Date.now());
  const delivery = order.fulfillmentMethod === 'delivery';
  const values = {
    logo, rows: rows.join('\n'), firstName: escape(order.customer?.firstName || 'there'),
    reference: escape(order.reference || String(order._id).slice(-6).toUpperCase()),
    placed: formatLocal(placed, { month: 'long', day: 'numeric', year: 'numeric' }),
    year: formatLocal(placed, { year: 'numeric' }),
    badge: test ? 'TEST COPY &nbsp;·&nbsp; ORDER CONFIRMED' : '✓ &nbsp; ORDER CONFIRMED',
    preheader: (test ? 'Test confirmation. ' : 'Thanks for your order! ') + 'Your ' + (delivery ? 'delivery' : 'pickup') + ' details and a little happiness are inside.',
    heading: escape(details.heading), when: escape(details.when).replace(/(\d+:\d+) (AM|PM) - (\d+:\d+) \2/g, '$1–$3 $2'),
    location: delivery ? escape(details.address) : 'Steel Barrel Creamery<br />Missoula, MT',
    note: delivery ? 'We’ll bring your order to you during this window.' : 'Bring your name or order number when you arrive.<br />We’ll take care of the sweet part.',
    preferences: preferences ? `<a style="color:#ffffff;text-decoration:underline;" href="${escape(preferences)}">Manage preferences</a> &nbsp;·&nbsp; ` : '',
    unsubscribe: escape(unsubscribe),
    notice: test ? '<p style="margin:12px 0 0;font-size:12px;line-height:18px;">Test copy only. No payment was taken and no customer was emailed.</p>' : ''
  };
  return { html: template.replace(/{{(\w+)}}/g, (_, key) => values[key]), attachments: [...attachments.values()] };
}

module.exports = { flavorPhoto, renderOrderEmail };
