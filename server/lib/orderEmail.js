const fs = require('node:fs');
const path = require('node:path');
const { formatLocal } = require('./smsSchedule');
const { unsubscribeByEmail } = require('./emailFooter');

// Every customer email (order confirmation, payment link, scheduling link) shares
// one branded layout: email/brand-email.html. Brand fonts load where the mail app
// allows; Georgia, Arial and Courier stand in elsewhere.
const template = fs.readFileSync(path.join(__dirname, '../email/brand-email.html'), 'utf8');
const images = path.join(__dirname, '../email/images');
const files = new Set(fs.readdirSync(images));
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cents = n => Math.round(Number(n || 0) * 100);
const money = n => (n < 0 ? '−' : '') + '$' + (Math.abs(n) / 100).toFixed(2);
const MONO = "'DM Mono','Courier New',Courier,monospace";
const SERIF = "'Fraunces',Georgia,'Times New Roman',serif";
const TONES = { rose: '#f0a5b5', butter: '#f2c14e', sky: '#a8d4e6', mint: '#9ad4c0' };

function flavorPhoto(flavor) {
  const slug = String(flavor || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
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
  const kept = Math.max(0, cents(order.amountPaid) - cents(order.refundedAmount));
  if (!paid && kept) rows.push(['Already paid', -kept]);
  rows.push(paid ? ['Total paid', cents(order.total)] : ['Total due', Math.max(0, cents(order.total) - kept)]);
  return rows;
}
const amountDue = order => Math.max(0, cents(order.total) - Math.max(0, cents(order.amountPaid) - cents(order.refundedAmount)));

// Collects the inline (cid:) images an email uses.
function imageKit() {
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
  embed('creamery-logo.png');
  return { embed, attachments };
}

// "Your order is in!" with a color block behind the last word, like the site's headings.
function headline(text, tone = 'rose') {
  const words = escape(text).split(' ');
  const last = words.pop();
  const mark = `<span style="background-color:${TONES[tone] || TONES.rose};padding:0 8px;">${last}</span>`;
  return [...words, mark].join(' ');
}

function button(label, href) {
  return `<table role="presentation" style="margin:26px auto 0;"><tr>
    <td bgcolor="#073a50" style="background-color:#073a50;border:2px solid #073a50;box-shadow:5px 5px 0 #c97b47;">
      <a href="${escape(href)}" style="display:inline-block;padding:15px 30px;font-family:${MONO};font-size:14px;line-height:18px;letter-spacing:1.5px;color:#faf6ee;text-decoration:none;">${escape(label).toUpperCase()}</a>
    </td></tr></table>`;
}

function label(text) {
  return `<div style="font-family:${MONO};font-size:11px;line-height:16px;letter-spacing:1.6px;color:#4a6573;">${text}</div>`;
}

function metaSection(order) {
  const placed = new Date(order.createdAt || Date.now());
  return `<tr><td class="content-padding" style="padding:30px 40px 0;">
    <table role="presentation" width="100%" style="width:100%;"><tr>
      <td>${label('ORDER NUMBER')}<div style="padding-top:4px;font-size:15px;line-height:22px;font-weight:bold;">${escape(reference(order))}</div></td>
      <td align="right">${label('PLACED ON')}<div style="padding-top:4px;font-size:15px;line-height:22px;">${formatLocal(placed, { month: 'long', day: 'numeric', year: 'numeric' })}</div></td>
    </tr></table></td></tr>`;
}

function itemsSection(order, embed, title = 'The good stuff') {
  const rows = (order.items || []).map(item => {
    const name = !item.name || /^(prepacked|ice cream)$/i.test(item.name)
      ? item.flavor || item.name : [item.name, item.flavor].filter(Boolean).join(' · ');
    const photo = flavorPhoto(item.flavor || item.name);
    const container = photo?.endsWith('-container.png');
    const size = [item.size, 'Qty ' + item.quantity].filter(Boolean).join(' · ');
    const imageCell = photo ? `<td class="product-image-cell" width="98" style="width:98px;padding:16px 0;border-bottom:1px solid #d9d0c0;">
      <img class="${container ? 'container-image' : 'product-image'}" src="${embed(photo)}" alt="${escape(item.flavor || name)} ${container ? 'container' : 'scoop'}"
        width="${container ? 52 : 80}" style="width:${container ? 52 : 80}px;height:auto;background-color:#e3f1f7;border:2px solid #073a50;" /></td>` : '';
    return `<tr>${imageCell}
      <td colspan="${photo ? 1 : 2}" style="padding:16px 8px 16px 0;border-bottom:1px solid #d9d0c0;">
        <div class="product-name" style="font-size:16px;line-height:23px;font-weight:bold;">${escape(name)}${escape(item.dietaryNote)}</div>
        <div style="padding-top:4px;font-family:${MONO};font-size:12px;line-height:18px;letter-spacing:0.5px;color:#4a6573;">${escape(size)}</div>
      </td>
      <td align="right" style="padding:16px 0;border-bottom:1px solid #d9d0c0;font-size:15px;white-space:nowrap;">${money(cents(item.price) * item.quantity)}</td>
    </tr>`;
  });
  const summary = totals(order);
  summary.forEach(([text, amount], index) => {
    const last = index === summary.length - 1;
    const style = last ? `padding:14px 0 4px;font-family:${SERIF};font-size:21px;font-weight:800;` : 'padding:12px 0 0;font-size:14px;color:#4a6573;';
    rows.push(`<tr><td colspan="2" style="${style}">${escape(text)}</td><td align="right" style="${style}white-space:nowrap;">${money(amount)}</td></tr>`);
  });
  return `<tr><td class="content-padding" style="padding:8px 40px 0;">
    <h2 style="margin:26px 0 2px;font-family:${SERIF};font-size:26px;line-height:32px;font-weight:700;">${escape(title)}</h2>
    <table role="presentation" width="100%" style="width:100%;">${rows.join('\n')}</table></td></tr>`;
}

// The pickup or delivery box: navy outline with a copper offset, like the site's cards.
function detailsSection(order, details, note) {
  const delivery = order.fulfillmentMethod === 'delivery';
  const when = escape(details.when).replace(/(\d+:\d+) (AM|PM) - (\d+:\d+) \2/g, '$1–$3 $2');
  const location = delivery ? escape(details.address) : 'Steel Barrel Creamery<br />Missoula, MT';
  return `<tr><td class="content-padding" style="padding:30px 40px 0;">
    <table role="presentation" width="100%" style="width:100%;background-color:#e3f1f7;border:2px solid #073a50;box-shadow:6px 6px 0 #c97b47;">
      <tr><td style="padding:22px 24px;">
        <div data-order-detail="heading" style="font-family:${MONO};font-size:12px;line-height:18px;letter-spacing:1.4px;color:#2b4f63;">${escape(details.heading)}</div>
        <div data-order-detail="when" style="padding-top:8px;font-family:${SERIF};font-size:20px;line-height:27px;font-weight:700;">${when}</div>
        <p data-order-detail="location" style="margin:8px 0 0;font-size:14px;line-height:22px;">${location}</p>
        <p data-order-detail="note" style="margin:12px 0 0;font-size:13px;line-height:20px;color:#2b4f63;">${note}</p>
      </td></tr>
    </table></td></tr>`;
}

function linkNote(href) {
  return `<tr><td class="content-padding" align="center" style="padding:26px 40px 0;">
    <p style="margin:0;font-size:12px;line-height:19px;color:#4a6573;">Button not working? Copy this link into your browser:<br />
    <a href="${escape(href)}" style="color:#073a50;word-break:break-all;">${escape(href)}</a></p></td></tr>`;
}

const reference = order => order.reference || String(order._id).slice(-6).toUpperCase();

// A staff-written note as paragraphs, with the link itself left to the button.
function paragraphs(text, link) {
  const cleaned = String(text || '').split(link || '\u0000').join('').replace(/[ \t]+$/gm, '').trim();
  return cleaned.split(/\n{2,}/).map(p => `<p style="margin:0 0 12px;">${escape(p).replace(/\n/g, '<br />')}</p>`).join('');
}

function render(parts, kit, { unsubscribe = unsubscribeByEmail, preferences, test = false, year = new Date() }) {
  const values = {
    title: escape(parts.title), preheader: escape((test ? 'Test copy. ' : '') + parts.preheader),
    logo: kit.embed('creamery-logo.png'), heroBg: parts.heroBg || '#fbe3e8',
    badge: (test ? 'TEST COPY &nbsp;&middot;&nbsp; ' : '') + parts.badge,
    headline: headline(parts.headline, parts.tone), intro: parts.intro, button: parts.button || '',
    sections: parts.sections.join('\n'), year: formatLocal(new Date(year), { year: 'numeric' }),
    preferences: preferences ? `<a style="color:#faf6ee;text-decoration:underline;" href="${escape(preferences)}">Manage preferences</a> &nbsp;&middot;&nbsp; ` : '',
    unsubscribe: escape(unsubscribe),
    notice: test ? '<p style="margin:12px 0 0;font-size:12px;line-height:18px;">Test copy only. No payment was taken and no customer was emailed.</p>' : ''
  };
  return { html: template.replace(/{{(\w+)}}/g, (_, key) => values[key]), attachments: [...kit.attachments.values()] };
}

function renderOrderEmail(order, details, options = {}) {
  const kit = imageKit();
  const delivery = order.fulfillmentMethod === 'delivery';
  return render({
    title: 'Order confirmed · Steel Barrel Creamery',
    preheader: 'Thanks for your order! Your ' + (delivery ? 'delivery' : 'pickup') + ' details and a little happiness are inside.',
    badge: '&#10003; &nbsp;ORDER CONFIRMED', headline: options.headline || 'Your order is in!', tone: 'rose', heroBg: '#fbe3e8',
    // Wording from the message builder, when staff changed it.
    intro: options.introText ? paragraphs(options.introText)
      : `<p style="margin:0;">Hi ${escape(order.customer?.firstName || 'there')}, thanks for choosing Steel Barrel Creamery.<br />We can’t wait to sweeten your day.</p>`,
    sections: [metaSection(order), itemsSection(order, kit.embed),
      detailsSection(order, details, delivery ? 'We’ll bring your order to you during this window.' : 'Bring your name or order number when you arrive.<br />We’ll take care of the sweet part.')],
    button: options.manage ? button('Manage your order', options.manage) : undefined
  }, kit, { ...options, year: order.createdAt || Date.now() });
}

// "Order needs payment to confirm": sent with a payment link.
function renderPaymentEmail(order, details, { link, message, ...options } = {}) {
  const kit = imageKit();
  const due = money(amountDue(order));
  return render({
    title: 'Payment needed · Steel Barrel Creamery',
    preheader: `One sweet step left: pay ${due} to confirm order #${reference(order)}.`,
    badge: 'PAYMENT NEEDED TO CONFIRM', headline: 'One sweet step left', tone: 'butter', heroBg: '#fdf0cf',
    intro: message ? paragraphs(message, link)
      : `<p style="margin:0;">Hi ${escape(order.customer?.firstName || 'there')}, your order is ready to go. Pay securely below and we’ll confirm it right away.</p>`,
    button: button(`Pay ${due} securely`, link),
    sections: [metaSection(order), itemsSection(order, kit.embed, 'Your order'),
      detailsSection(order, details, 'Your order is confirmed as soon as payment goes through.'), linkNote(link)]
  }, kit, options);
}

// Scheduling or rescheduling: sent with a link to choose a pickup or delivery time.
function renderScheduleEmail(order, details, { link, message, ...options } = {}) {
  const kit = imageKit();
  const kind = order.fulfillmentMethod === 'delivery' ? 'delivery' : 'pickup';
  const hasTime = !/to be arranged|not set/i.test(details.when || '');
  return render({
    title: `Choose a ${kind} time · Steel Barrel Creamery`,
    preheader: `Pick the ${kind} time that works for you for order #${reference(order)}.`,
    badge: hasTime ? 'RESCHEDULE YOUR ORDER' : `CHOOSE A ${kind.toUpperCase()} TIME`,
    headline: `Pick a ${kind} time`, tone: 'sky', heroBg: '#e3f1f7',
    intro: message ? paragraphs(message, link)
      : `<p style="margin:0;">Hi ${escape(order.customer?.firstName || 'there')}, choose the ${kind} time that works best for you.</p>`,
    button: button('Choose a time', link),
    sections: [metaSection(order),
      detailsSection(order, { ...details, heading: hasTime ? `Currently scheduled ${kind}` : details.heading },
        'Choosing a new time replaces this one. We’ll send a confirmation once it’s set.'),
      linkNote(link)]
  }, kit, options);
}

// A message written in the message builder, in the branded layout: a headline,
// the text as paragraphs, an optional button, and (for order messages) the order.
function renderMessageEmail({ subject, headline: heading, text, button: action, order, details, badge } = {}, options = {}) {
  const kit = imageKit();
  const sections = [];
  if (order) {
    sections.push(metaSection(order), itemsSection(order, kit.embed, 'Your order'));
    if (details) sections.push(detailsSection(order, details, ''));
  }
  if (action?.link) sections.push(linkNote(action.link));
  return render({
    title: `${subject || 'Steel Barrel Creamery'} · Steel Barrel Creamery`,
    preheader: String(text || '').split(/\n/).find(Boolean)?.slice(0, 120) || '',
    badge: escape(String(badge || 'STEEL BARREL CREAMERY').toUpperCase()), headline: heading || subject || 'Hello from Steel Barrel', tone: 'rose', heroBg: '#fbe3e8',
    intro: paragraphs(text, action?.link),
    button: action?.link ? button(action.label || 'Open', action.link) : undefined,
    sections
  }, kit, options);
}

module.exports = { flavorPhoto, renderOrderEmail, renderPaymentEmail, renderScheduleEmail, renderMessageEmail, escape };
