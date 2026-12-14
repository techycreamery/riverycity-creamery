// Dry run of the SMS pipeline for one sample order, entirely in memory.
// Nothing is sent and no network call is made (fetch is disabled).
//   node scripts/sms-dry-run.cjs [delivery|pickup]
process.env.NOTIFICATIONS_ENABLED = 'false';
global.fetch = async () => { throw new Error('Dry run: network disabled.'); };

const store = require('../lib/communicationStore');
const communications = require('../lib/communications');
const inMemoryOrders = require('../lib/inMemoryOrders');
const { buildWindows } = require('../routes/deliveryWindowsRoutes');
const { timeZone, formatLocal } = require('../lib/smsSchedule');

async function main() {
  store.useBackend('memory');
  const method = process.argv[2] === 'pickup' ? 'pickup' : 'delivery';
  const window = buildWindows()[0];
  const pickup = new Date(Date.now() + 26 * 60 * 60 * 1000);
  pickup.setMinutes(0, 0, 0);
  const pad = (n) => String(n).padStart(2, '0');
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: timeZone(), hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(pickup).map(({ type, value }) => [type, value]));

  const order = inMemoryOrders.createOrder({
    customer: { firstName: 'Dry', lastName: 'Run', fullName: 'Dry Run', email: 'dry-run@example.invalid', phone: '(406) 555-0199' },
    fulfillmentMethod: method,
    deliveryWindow: method === 'delivery' ? window.label : undefined,
    pickupTime: method === 'pickup' ? `${parts.year}-${parts.month}-${parts.day}T${pad(parts.hour)}:00` : undefined,
    items: [{ productId: 'dry-run', name: 'Huckleberry Pint', quantity: 2, price: 9.5 }],
    total: 19,
    communicationConsent: { orderEmail: true, orderSms: true, marketingEmail: false, marketingSms: true, version: 'communications-v1' },
    paymentStatus: 'succeeded',
    paymentTestMode: false,
    paymentIntentId: 'pi_dry_run'
  });

  await communications.queueOrder(order);
  console.log(`Order ${order._id} (${method}: ${order.deliveryWindow || order.pickupTime}), shop time zone ${timeZone()}\n`);
  console.log('Queued:');
  await print();
  await communications.tick();
  console.log('\nAfter one worker pass (dry run, nothing sent):');
  await print();
}

async function print() {
  const messages = await store.current().messages.list({}, 50);
  for (const m of messages.reverse()) {
    const when = m.sendAfter ? ` sendAfter=${formatLocal(new Date(m.sendAfter), { weekday: 'short', hour: 'numeric', minute: '2-digit' })}` : '';
    console.log(`  [${m.status}${m.reason ? `: ${m.reason}` : ''}] ${m.kind}${m.phone ? ` → ${m.phone}` : ''}${when}`);
    if (m.body && m.kind.startsWith('sms')) console.log(`      "${m.body}"`);
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
