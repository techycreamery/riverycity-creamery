export function currency(value) {
  const amount = Number(value) || 0;
  return `$${amount.toFixed(2)}`;
}

export function plural(count, word) {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

// "#EAE3D4": the short order number customers see in emails.
export function orderReference(order) {
  return String(order?._id || '').slice(-6).toUpperCase();
}
