// Party-night orders saved on this device, so the shop has its own copy even if the
// server is restarted. Viewed and exported at /party-orders.
const STORAGE_KEY = 'steelBarrelPartyOrders';

export function readPartyOrders() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

export function savePartyOrderOnDevice(order) {
  try {
    const orders = readPartyOrders().filter((saved) => saved._id !== order._id);
    orders.push({
      _id: order._id,
      createdAt: order.createdAt || new Date().toISOString(),
      customer: {
        firstName: order.customer?.firstName,
        lastName: order.customer?.lastName,
        email: order.customer?.email,
        phone: order.customer?.phone
      },
      pickupTime: order.pickupTime,
      notes: order.notes,
      items: (order.items || []).map(({ name, flavor, size, quantity, price, customizations, cakeBuild }) => ({
        name, flavor, size, quantity, price, customizations, cakeBuild
      })),
      subtotal: order.subtotal,
      discountTotal: order.discountTotal,
      total: order.total,
      communication: order.communicationConsent || null
    });
    localStorage.setItem(STORAGE_KEY, JSON.stringify(orders));
  } catch {
    // The server already has the order; a full or blocked store must not fail checkout.
  }
}

function csvCell(value) {
  const text = String(value ?? '');
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function describeItem(item) {
  const options = [];
  if (item.customizations?.vegan) options.push('vegan');
  if (item.customizations?.glutenFree) options.push('gluten-free');
  const detail = [item.flavor, item.size].filter(Boolean).join(' ');
  return `${item.quantity} x ${item.name}${detail ? ` - ${detail}` : ''}${options.length ? ` (${options.join(', ')})` : ''}`;
}

function yesNo(value) {
  return value ? 'Yes' : 'No';
}

// Short list of what the customer opted into, for display.
export function describeChoices(choices) {
  if (!choices) return 'Not recorded';
  const list = [];
  if (choices.marketingEmail) list.push('Marketing email');
  if (choices.marketingSms) list.push('Marketing texts');
  if (choices.orderEmail) list.push('Order email');
  if (choices.orderSms) list.push('Order texts');
  return list.length ? list.join(', ') : 'No messages';
}

export function partyOrdersCsv(orders) {
  const header = ['Reference', 'Saved', 'First name', 'Last name', 'Email', 'Phone', 'Pickup time', 'Items', 'Notes', 'Subtotal', 'Party discount', 'Total due', 'Order email', 'Order texts', 'Marketing email', 'Marketing texts'];
  const rows = orders.map((order) => [
    order._id.slice(-6).toUpperCase(),
    new Date(order.createdAt).toLocaleString(),
    order.customer?.firstName,
    order.customer?.lastName,
    order.customer?.email,
    order.customer?.phone,
    order.pickupTime ? new Date(order.pickupTime).toLocaleString() : '',
    order.items.map(describeItem).join('; '),
    order.notes,
    Number(order.subtotal ?? 0).toFixed(2),
    Number(order.discountTotal ?? 0).toFixed(2),
    Number(order.total ?? 0).toFixed(2),
    yesNo(order.communication?.orderEmail),
    yesNo(order.communication?.orderSms),
    yesNo(order.communication?.marketingEmail),
    yesNo(order.communication?.marketingSms)
  ]);
  return [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\n');
}
