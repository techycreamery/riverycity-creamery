const receiptKey = (id) => `riverCityOrderConfirmation:${id}`;

export function isConfirmedOrder(order) {
  return Boolean(
    order && typeof order._id === 'string' && order._id.trim() &&
    (order.paymentStatus === 'succeeded' || order.paymentStatus === 'pay-at-pickup') && Array.isArray(order.items) && order.items.length &&
    order.items.every((item) => item && typeof item.name === 'string' &&
      Number.isFinite(item.price) && item.price >= 0 && Number.isFinite(item.quantity) && item.quantity > 0) &&
    Number.isFinite(order.total) && order.total >= 0
  );
}

export function readOrderConfirmation(id) {
  try {
    const orderId = id || new URLSearchParams(window.location.search).get('order');
    if (!orderId) return null;
    const order = JSON.parse(sessionStorage.getItem(receiptKey(orderId)) || 'null');
    return isConfirmedOrder(order) && order._id === orderId ? order : null;
  } catch {
    return null;
  }
}

export function saveOrderConfirmation(order, { testMode = false } = {}) {
  if (!isConfirmedOrder(order)) {
    throw new Error('An order confirmation was not returned. Please contact us before trying another payment.');
  }

  // Only retain receipt details, never Stripe client secrets or full card information.
  const receipt = {
    _id: order._id,
    paymentStatus: order.paymentStatus,
    createdAt: order.createdAt,
    customer: {
      firstName: order.customer?.firstName,
      address: order.fulfillmentMethod === 'delivery' ? order.customer?.address : undefined
    },
    fulfillmentMethod: order.fulfillmentMethod,
    pickupTime: order.pickupTime,
    deliveryWindow: order.deliveryWindow,
    notes: order.notes,
    items: order.items,
    subtotal: order.subtotal,
    deliveryFee: order.deliveryFee,
    discountCode: order.discountCode,
    discounts: Array.isArray(order.discounts) ? order.discounts : [],
    total: order.total,
    amountPaid: order.amountPaid,
    paymentMethodBrand: order.paymentMethodBrand,
    paymentMethodLast4: order.paymentMethodLast4,
    testMode
  };

  // Storage is best-effort: a blocked or full browser store must not turn a paid
  // order into an apparent checkout failure. The live receipt still displays.
  try {
    sessionStorage.setItem(receiptKey(order._id), JSON.stringify(receipt));
  } catch { /* Keep the receipt in React state for this visit. */ }

  try {
    let history = [];
    try {
      const saved = JSON.parse(localStorage.getItem('riverCityOrders') || '[]');
      if (Array.isArray(saved)) history = saved;
    } catch { /* A damaged history should not hide a successful order. */ }
    localStorage.setItem('riverCityOrders', JSON.stringify([
      {
        id: order._id,
        email: order.customer?.email || '',
        date: new Date(order.createdAt || Date.now()).toLocaleDateString('en-US', {
          month: 'short', day: 'numeric', year: 'numeric'
        }),
        summary: order.items.map((item) => item.name).join(', '),
        total: new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(order.total)
      },
      ...history.filter((item) => item.id !== order._id)
    ]));
  } catch { /* The server-confirmed order remains successful. */ }

  try {
    localStorage.setItem('riverCityCart', '[]');
  } catch { /* Checkout also clears its in-memory cart after confirmation. */ }

  return receipt;
}
