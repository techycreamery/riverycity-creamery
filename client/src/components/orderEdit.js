// Changing a placed order from the customer's account. The order's items are put
// in the cart, so every builder (cakes, scoops, boxes) works the same way as when
// ordering; whatever was in the cart before is set aside and put back after.
const EDIT_KEY = 'steelBarrelOrderEdit';
const CART_KEY = 'riverCityCart';

export function readOrderEdit() {
  try {
    return JSON.parse(localStorage.getItem(EDIT_KEY) || 'null');
  } catch {
    return null;
  }
}

const cartChanged = () => window.dispatchEvent(new Event('river-city-cart-updated'));

// A cart line for each order line. The cart id only has to be unique here: a
// builder that edits a line replaces it by this id.
function cartIdFor(item, index, order) {
  if (item.productId === 'take-home' && item.size) {
    const flags = item.customizations?.prepacked || {};
    return `take-home:${item.size}:${item.flavor}${flags.glutenFree ? ':gluten-free' : ''}${flags.vegan ? ':vegan' : ''}`;
  }
  return `order-${order.reference}-${index}-${item.productId}`;
}

export function cartItemsFromOrder(order) {
  const used = new Set();
  return (order.items || []).map((item, index) => {
    let cartId = cartIdFor(item, index, order);
    if (used.has(cartId)) cartId = `${cartId}:${index}`;
    used.add(cartId);
    return {
      id: item.productId,
      name: item.name,
      flavor: item.flavor,
      size: item.size,
      cakeBuild: item.cakeBuild,
      customizations: item.customizations,
      quantity: item.quantity,
      price: item.price,
      cartId
    };
  });
}

export function startOrderEdit(order) {
  const current = readOrderEdit();
  // Starting again on another order keeps the cart that was set aside first.
  const savedCart = current ? current.savedCart : localStorage.getItem(CART_KEY) || '[]';
  localStorage.setItem(EDIT_KEY, JSON.stringify({ id: order.id, reference: order.reference, total: order.total, notes: order.notes || '', savedCart, startedAt: Date.now() }));
  localStorage.setItem(CART_KEY, JSON.stringify(cartItemsFromOrder(order)));
  cartChanged();
}

// Done or cancelled: the shopper's own cart comes back.
export function endOrderEdit() {
  const current = readOrderEdit();
  localStorage.removeItem(EDIT_KEY);
  localStorage.setItem(CART_KEY, current?.savedCart || '[]');
  cartChanged();
}

// The order lines the server expects, from the cart.
export function orderItemsFromCart(cart) {
  return cart.map(({ id, name, quantity, price, flavor, size, cakeBuild, customizations }) => ({
    productId: id,
    name,
    quantity,
    price,
    flavor,
    size,
    cakeBuild,
    customizations
  }));
}
