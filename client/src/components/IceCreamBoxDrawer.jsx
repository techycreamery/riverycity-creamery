import React, { useEffect, useMemo, useState } from 'react';
import { orderableFlavorNames } from './flavorCatalog';
import { useDialogFocus } from '../lib/useDialogFocus';

const boxOptions = [
  { name: 'Classic Box', servings: '4 - 6 guests', price: 24.95 },
  { name: 'Party Box', servings: '8 - 10 guests', price: 42.0 },
  { name: 'Celebration Box', servings: '12 - 16 guests', price: 58.0 }
];

// Flavors for sale online and available now (their products in the back office).
const boxFlavorOptions = () => orderableFlavorNames();

const toppingOptions = ['Hot Fudge', 'Caramel', 'Peanut Butter Sauce', 'Rainbow Sprinkles', 'Chocolate Sprinkles', 'Crushed Oreos', 'Cookie Crumble'];

function currency(value) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD'
  }).format(value);
}

function defaultConfig() {
  return {
    boxType: boxOptions[0].name,
    flavor: boxFlavorOptions()[0],
    topping: toppingOptions[0],
    note: ''
  };
}

function configFromCartItem(cartItem) {
  if (!cartItem?.customizations?.iceCreamBox) {
    return defaultConfig();
  }

  const saved = cartItem.customizations.iceCreamBox;

  return {
    boxType: saved.boxType || boxOptions[0].name,
    flavor: saved.flavor || boxFlavorOptions()[0],
    topping: saved.topping || toppingOptions[0],
    note: saved.note || ''
  };
}

function IceCreamBoxDrawer({ open, withCart, onClose, onAddBox, initialBox }) {
  const [config, setConfig] = useState(defaultConfig);

  useEffect(() => {
    if (open) {
      setConfig(configFromCartItem(initialBox));
    }
  }, [initialBox, open]);

  const selectedBox = useMemo(
    () => boxOptions.find((option) => option.name === config.boxType) || boxOptions[0],
    [config.boxType]
  );

  const submitBox = () => {
    onAddBox({
      id: 'ice-cream-boxes',
      name: 'Ice Cream Boxes',
      description: 'Boxed dessert bundles for pickup, parties, and easy freezer staging.',
      price: selectedBox.price,
      size: config.boxType,
      flavor: config.flavor,
      customizations: {
        iceCreamBox: {
          boxType: config.boxType,
          flavor: config.flavor,
          topping: config.topping,
          note: config.note
        }
      }
    });
  };

  const dialogRef = useDialogFocus(open, onClose);

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="Build ice cream boxes"
      inert={!open}
      className={`cake-builder-drawer${open ? ' cake-builder-drawer-open' : ''}${
        open && withCart ? ' cake-builder-drawer-with-cart' : ''
      }`}
    >
      <div className="cart-drawer-head">
        <h2>Build Ice Cream Boxes</h2>
        <button type="button" className="cart-close" onClick={onClose} aria-label="Close">
          <span aria-hidden="true">×</span>
        </button>
      </div>

      <div className="cake-builder-drawer-body">
        <section className="checkout-section">
          <h3>Box Type</h3>
          <div className="cake-size-grid" role="group" aria-label="Choose an ice cream box type">
            {boxOptions.map((option) => (
              <button
                key={option.name}
                type="button"
                className={`cake-size-button${config.boxType === option.name ? ' cake-size-button-active' : ''}`}
                onClick={() => setConfig((current) => ({ ...current, boxType: option.name }))}
              >
                <strong>{option.name}</strong>
                <span>{option.servings}</span>
                <span>{currency(option.price)}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="checkout-section cake-builder">
          <h3>Box Details</h3>
          <label>
            Ice Cream Flavor
            <select
              className="product-select"
              value={config.flavor}
              onChange={(event) => setConfig((current) => ({ ...current, flavor: event.target.value }))}
            >
              {boxFlavorOptions().map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
          <label>
            Topping
            <select
              className="product-select"
              value={config.topping}
              onChange={(event) => setConfig((current) => ({ ...current, topping: event.target.value }))}
            >
              {toppingOptions.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
          <label>
            Box Note
            <textarea
              className="product-select product-select-textarea"
              value={config.note}
              onChange={(event) => setConfig((current) => ({ ...current, note: event.target.value }))}
              placeholder="Pickup timing, party note, extra spoons, allergen request, etc."
              rows="4"
            />
          </label>
        </section>
      </div>

      <div className="cart-drawer-foot">
        <div className="cart-drawer-total">
          <span>Selected Box</span>
          <strong>{currency(selectedBox.price)}</strong>
        </div>
        <button type="button" className="button button-primary" onClick={submitBox}>
          {initialBox ? 'Save Ice Cream Box' : 'Add Ice Cream Box'}
        </button>
      </div>
    </div>
  );
}

export default IceCreamBoxDrawer;
