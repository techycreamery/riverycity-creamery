// How a placed order reads in the app: when it's for, and how far along it is.

export function whenText(order) {
  if (order.fulfillmentMethod === 'delivery') return order.deliveryWindow ? `Delivery · ${order.deliveryWindow}` : 'Delivery';
  if (!order.pickupTime) return 'Pickup';
  const at = new Date(order.pickupTime);
  const time = Number.isNaN(at.getTime())
    ? order.pickupTime
    : at.toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return `Pickup · ${time}${order.storeName ? ` · ${order.storeName}` : ''}`;
}

export const isOpen = (order) => !order.cancelled && order.status !== 'Completed';

// The steps shown on an order, and which one it's on (-1 when cancelled).
export function progress(order) {
  const delivery = order.fulfillmentMethod === 'delivery';
  const steps = ['Ordered', 'Paid', 'Making it', delivery ? 'Out for delivery' : 'Ready', delivery ? 'Delivered' : 'Picked up'];
  const at = {
    New: 0,
    'Awaiting Payment': 0,
    Paid: 1,
    'Making It': 2,
    Ready: delivery ? 2 : 3,
    'Out for Delivery': 3,
    Completed: 4
  };
  return { steps, current: order.cancelled ? -1 : at[order.status] ?? 0 };
}
