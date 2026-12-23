import React, { useEffect, useMemo, useState } from 'react';
import { getCartItemImage } from './cartImages';
import { endOrderEdit, readOrderEdit } from './orderEdit';
import { sizesForFlavor, useTakeHomeSizes } from '../lib/takeHomeSizes';
import { flavorUnavailableReason, isOutOfStockFlavor } from './hiddenProducts';
import { useDialogFocus } from '../lib/useDialogFocus';

// A pint (quart...) of a flavor that can't be ordered now: its product is
// unavailable or no longer for sale online. Checkout waits until it's removed.
function unavailableIn(item) {
  return item.id === 'take-home' && item.flavor && isOutOfStockFlavor(item.flavor) ? flavorUnavailableReason(item.flavor) : '';
}

function currency(value) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD'
  }).format(value);
}

function readCart() {
  try {
    return JSON.parse(localStorage.getItem('riverCityCart') || '[]');
  } catch {
    return [];
  }
}

// Pints, quarts and half gallons show the flavor as the title and the size picker
// in place of the separate size and price lines.
function isSizedPint(item, cartSizes) {
  return item.id === 'take-home' && sizesForFlavor(item.flavor, cartSizes).some((entry) => entry.name === item.size);
}

function CartDrawer({ open, withCakeBuilder, onClose, onEditItem }) {
  // Pint, Quart, Half Gallon... from the server's price list.
  const cartSizes = useTakeHomeSizes();
  const [cart, setCart] = useState([]);
  // Changing a placed order: the cart holds that order's items.
  const [editing, setEditing] = useState(readOrderEdit);

  useEffect(() => {
    const syncCart = () => {
      setCart(readCart());
      setEditing(readOrderEdit());
    };

    syncCart();
    window.addEventListener('storage', syncCart);
    window.addEventListener('river-city-cart-updated', syncCart);

    return () => {
      window.removeEventListener('storage', syncCart);
      window.removeEventListener('river-city-cart-updated', syncCart);
    };
  }, []);

  const blocked = cart.filter((item) => unavailableIn(item)).length;
  const subtotal = useMemo(
    () => cart.reduce((sum, item) => sum + item.price * item.quantity, 0),
    [cart]
  );
  const itemCount = useMemo(
    () => cart.reduce((sum, item) => sum + item.quantity, 0),
    [cart]
  );

  const writeCart = (nextCart) => {
    localStorage.setItem('riverCityCart', JSON.stringify(nextCart));
    setCart(nextCart);
    window.dispatchEvent(new Event('river-city-cart-updated'));
    // Removing the last item (or clearing the cart) closes the drawer.
    if (nextCart.length === 0 && onClose) {
      onClose();
    }
  };

  const removeItem = (cartId) => {
    writeCart(cart.filter((item) => item.cartId !== cartId));
  };

  const updateQuantity = (cartId, nextQuantity) => {
    if (nextQuantity <= 0) {
      removeItem(cartId);
      return;
    }

    writeCart(
      cart.map((item) => (item.cartId === cartId ? { ...item, quantity: nextQuantity } : item))
    );
  };

  // Pints, quarts and half gallons can switch size right in the cart. If the cart
  // already has that flavor in the new size, the two lines merge.
  const changeSize = (cartId, nextSize) => {
    const item = cart.find((entry) => entry.cartId === cartId);
    const size = sizesForFlavor(item?.flavor, cartSizes).find((entry) => entry.name === nextSize);
    if (!item || !size || item.size === nextSize) return;

    const nextCartId = item.cartId.replace(`take-home:${item.size}:`, `take-home:${nextSize}:`);
    const existing = cart.find((entry) => entry.cartId === nextCartId);
    writeCart(
      existing
        ? cart
            .filter((entry) => entry.cartId !== cartId)
            .map((entry) => (entry.cartId === nextCartId ? { ...entry, quantity: entry.quantity + item.quantity } : entry))
        : cart.map((entry) =>
            entry.cartId === cartId ? { ...entry, size: nextSize, price: size.price, cartId: nextCartId } : entry
          )
    );
  };

  const clearCart = () => {
    writeCart([]);
  };

  const dialogRef = useDialogFocus(open, onClose);

  return (
    <>
      <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Your cart" inert={!open} className={`cart-drawer${open ? ' cart-drawer-open' : ''}${withCakeBuilder ? ' cart-drawer-with-cake-builder' : ''}`}>
        <div className="cart-drawer-head">
          <h2>
            {editing ? `Changing Order #${editing.reference}` : 'Your Cart'} <span className="cart-drawer-count">({itemCount} Items)</span>
          </h2>
          <button type="button" className="cart-close" onClick={onClose} aria-label="Close">
            <span aria-hidden="true">×</span>
          </button>
        </div>

        <div className="cart-drawer-body">
          {editing ? (
            <div className="cart-edit-banner">
              <p>Add, remove or change anything, then review the new total. Nothing changes until you save.</p>
              <button
                type="button"
                className="clear-cart-button"
                onClick={() => {
                  endOrderEdit();
                  if (onClose) onClose();
                }}
              >
                Stop changing
              </button>
            </div>
          ) : null}
          {cart.length ? (
            cart.map((item) => (
              <article className={`cart-drawer-item${unavailableIn(item) ? ' is-unavailable' : ''}`} key={item.cartId}>
                <img loading="lazy" decoding="async" className="cart-item-image" src={getCartItemImage(item)} alt={item.name} />
                <div className="cart-drawer-item-main">
                  <div className="cart-item-top-row">
                    <div className="cart-item-top-main">
                      <strong>{isSizedPint(item, cartSizes) ? item.flavor : item.name}</strong>
                      {unavailableIn(item) ? <span className="cart-item-unavailable">{unavailableIn(item)}</span> : null}
                      <div className="cart-drawer-meta">
                        {item.size && !isSizedPint(item, cartSizes) ? <span>Size: {item.size}</span> : null}
                        {item.flavor && !isSizedPint(item, cartSizes) ? <span>Flavor: {item.flavor}</span> : null}
                        {item.cakeBuild?.message ? <span>Top: {item.cakeBuild.message}</span> : null}
                        {item.cakeBuild?.additionalMiddleLayers?.length ? (
                          <span>Extra Middles: {item.cakeBuild.additionalMiddleLayers.join(', ')}</span>
                        ) : null}
                        {item.cakeBuild?.sauces?.length ? <span>Sauces: {item.cakeBuild.sauces.join(', ')}</span> : null}
                        {item.customizations?.takeHomeScoops?.scoopSize ? <span>Size: {item.customizations.takeHomeScoops.scoopSize}</span> : null}
                        {item.customizations?.takeHomeScoops?.vessel ? <span>Serve In: {item.customizations.takeHomeScoops.vessel}</span> : null}
                        {item.customizations?.takeHomeScoops?.espressoShots ? <span>Espresso Shots: {item.customizations.takeHomeScoops.espressoShots}</span> : null}
                        {item.customizations?.takeHomeScoops?.sauces?.length ? <span>Sauces: {item.customizations.takeHomeScoops.sauces.join(', ')}</span> : null}
                        {item.customizations?.takeHomeScoops?.toppings?.length ? <span>Toppings: {item.customizations.takeHomeScoops.toppings.join(', ')}</span> : null}
                        {item.customizations?.takeHomeScoops?.dusts?.length ? <span>Dusts: {item.customizations.takeHomeScoops.dusts.join(', ')}</span> : null}
                        {item.customizations?.prepacked?.glutenFree || item.customizations?.takeHomeScoops?.glutenFreeCookiesAndCream ? <span>Gluten-free option selected</span> : null}
                        {item.customizations?.prepacked?.vegan ? <span>Vegan option selected</span> : null}
                        {item.customizations?.drinksFloats?.category ? <span>Type: {item.customizations.drinksFloats.category}</span> : null}
                        {item.customizations?.partyBox?.gallons ? <span>Gallons: {item.customizations.partyBox.gallons}</span> : null}
                        {item.customizations?.partyBox?.sauces?.length ? <span>Sauces: {item.customizations.partyBox.sauces.join(', ')}</span> : null}
                        {item.customizations?.partyBox?.toppings?.length ? <span>Toppings: {item.customizations.partyBox.toppings.join(', ')}</span> : null}
                        {item.customizations?.iceCreamBox?.topping ? <span>Topping: {item.customizations.iceCreamBox.topping}</span> : null}
                        {item.customizations?.iceCreamSandwiches?.count ? (
                          <span>
                            Pack: {item.customizations.iceCreamSandwiches.count}
                            {String(item.customizations.iceCreamSandwiches.flavor || '').includes(' and ') ? ' (3 of each)' : ''}
                          </span>
                        ) : null}
                        {isSizedPint(item, cartSizes) ? null : <span>{currency(item.price)} each</span>}
                      </div>
                    {isSizedPint(item, cartSizes) ? (
                      <label className="cart-size-select">
                        <span className="sr-only">Size for {item.flavor}</span>
                        <select value={item.size} onChange={(event) => changeSize(item.cartId, event.target.value)}>
                          {sizesForFlavor(item.flavor, cartSizes).map((entry) => (
                            <option key={entry.name} value={entry.name}>
                              {entry.name} · {currency(entry.price)}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : null}
                    </div>
                    <button
                      type="button"
                      className="cart-remove-button"
                      onClick={() => removeItem(item.cartId)}
                      aria-label={`Remove ${item.name}`}
                    >
                      Remove
                    </button>
                  </div>
                  <div className="cart-item-bottom-row">
                    <div className="cart-item-bottom-actions">
                      <div className="cart-quantity-control" aria-label={`Quantity for ${item.name}`}>
                        <button
                          type="button"
                          className="cart-quantity-button"
                          onClick={() => updateQuantity(item.cartId, item.quantity - 1)}
                          aria-label={`Decrease quantity of ${item.name}`}
                        >
                          −
                        </button>
                        <span className="cart-quantity-value">{item.quantity}</span>
                        <button
                          type="button"
                          className="cart-quantity-button"
                          onClick={() => updateQuantity(item.cartId, item.quantity + 1)}
                          aria-label={`Increase quantity of ${item.name}`}
                        >
                          +
                        </button>
                      </div>
                      {item.id === 'ice-cream-cake' || item.id === 'take-home-scoops' || item.id === 'ice-cream-boxes' || item.id === 'party-box' || item.id === 'ice-cream-sandwiches' || item.id === 'drinks-floats' ? (
                        <button
                          type="button"
                          className="cart-edit-button"
                          onClick={() => onEditItem && onEditItem(item)}
                        >
                          {item.id === 'ice-cream-cake'
                            ? 'Edit Cake'
                            : item.id === 'take-home-scoops'
                              ? 'Edit Scoop Pack'
                              : item.id === 'ice-cream-boxes'
                                ? 'Edit Ice Cream Box'
                                : item.id === 'party-box'
                                  ? 'Edit Party Box'
                                : item.id === 'ice-cream-sandwiches'
                                  ? 'Edit Sandwich Pack'
                                  : 'Edit Drinks and Floats'}
                        </button>
                      ) : null}
                    </div>
                    <span className="cart-line-total">{currency(item.price * item.quantity)}</span>
                  </div>
                </div>
              </article>
            ))
          ) : (
            <p className="account-helper">Your cart is empty.</p>
          )}
        </div>

        <div className="cart-drawer-foot">
          <div className="cart-drawer-total">
            <span>Subtotal</span>
            <strong>{currency(subtotal)}</strong>
          </div>
          {cart.length && !editing ? (
            <button type="button" className="clear-cart-button" onClick={clearCart}>
              Clear Cart
            </button>
          ) : null}
          {blocked ? (
            <>
              <p className="cart-unavailable-note" role="status">
                {blocked === 1 ? 'One item' : `${blocked} items`} can&rsquo;t be ordered right now. Remove {blocked === 1 ? 'it' : 'them'} to check out.
              </p>
              <button type="button" className="button button-primary" disabled>
                {editing ? 'Review Changes' : 'Checkout'}
              </button>
            </>
          ) : editing ? (
            <a className="button button-primary" href="/account/edit" onClick={onClose}>
              Review Changes
            </a>
          ) : cart.length ? (
            <a className="button button-primary" href="/checkout" onClick={onClose}>
              Checkout
            </a>
          ) : (
            <button type="button" className="button button-primary" disabled>
              Checkout
            </button>
          )}
        </div>
      </div>
    </>
  );
}

export default CartDrawer;
