// One-time: orders and website chats saved before stores were recorded are
// given the first store (Missoula), so each store's screens and sales add up.
// Until this runs they already count as the first store's when read; this
// writes it down so adding or reordering stores later can't move them.
// Records that already have a store are left alone.
//
// Run from server/:  node scripts/file-under-first-store.cjs          (shows what it would do)
//                    node scripts/file-under-first-store.cjs --apply  (does it)
require('dotenv').config({ quiet: true });
const mongoose = require('mongoose');
const store = require('../lib/store');
const orders = require('../lib/orders');
const stores = require('../lib/stores');

async function main() {
  const apply = process.argv.includes('--apply');
  if (process.env.MONGODB_URI) await mongoose.connect(process.env.MONGODB_URI);
  const first = (await stores.list())[0];
  if (!first) throw new Error('There are no stores yet.');
  const chats = store.collection('support_chats');
  const orderList = (await orders.list()).filter((order) => !order.storeId);
  const chatList = (await chats.list()).filter((chat) => !chat.storeId);
  console.log(`First store: ${first.name}`);
  console.log(`${orderList.length} order(s) and ${chatList.length} chat(s) have no store.`);
  if (apply) {
    for (const order of orderList) await orders.update(order._id, { storeId: first._id, storeName: order.storeName || first.name });
    for (const chat of chatList) await chats.update(chat._id, { storeId: first._id });
  }
  console.log(apply ? 'Done.' : 'Nothing changed. Run with --apply to do it.');
  if (process.env.MONGODB_URI) await mongoose.disconnect();
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
