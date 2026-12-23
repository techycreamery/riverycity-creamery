import React, { useEffect, useMemo, useState } from 'react';
import { useDialogFocus } from '../lib/useDialogFocus';

const sandwichFlavorOptions = [
  'Vanilla',
  'Chocolate',
  'Vanilla and Chocolate',
  'Strawberry',
  'Cake Batter',
  'Strawberry and Cake Batter'
];

const packagePrice = 12.95;

function currency(value) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD'
  }).format(value);
}

function defaultConfig() {
  return {
    flavor: sandwichFlavorOptions[0]
  };
}

function configFromCartItem(cartItem) {
  if (!cartItem?.customizations?.iceCreamSandwiches) {
    return defaultConfig();
  }

  return {
    flavor: cartItem.customizations.iceCreamSandwiches.flavor || sandwichFlavorOptions[0]
  };
}

function IceCreamSandwichesDrawer({ open, withCart, onClose, onAddSandwiches, initialSandwiches }) {
  const [config, setConfig] = useState(defaultConfig);

  useEffect(() => {
    if (open) {
      setConfig(configFromCartItem(initialSandwiches));
    }
  }, [initialSandwiches, open]);

  const totalPrice = useMemo(() => packagePrice, []);

  const submitSandwiches = () => {
    onAddSandwiches({
      id: 'ice-cream-sandwiches',
      name: 'Ice Cream Sandwiches',
      description: 'A package of 6 ice cream sandwiches in your selected flavor set.',
      price: totalPrice,
      size: 'Package of 6',
      flavor: config.flavor,
      customizations: {
        iceCreamSandwiches: {
          flavor: config.flavor,
          count: 6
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
      aria-label="Build ice cream sandwiches"
      inert={!open}
      className={`cake-builder-drawer${open ? ' cake-builder-drawer-open' : ''}${
        open && withCart ? ' cake-builder-drawer-with-cart' : ''
      }`}
    >
      <div className="cart-drawer-head">
        <h2>Build Ice Cream Sandwiches</h2>
        <button type="button" className="cart-close" onClick={onClose} aria-label="Close">
          <span aria-hidden="true">×</span>
        </button>
      </div>

      <div className="cake-builder-drawer-body">
        <section className="checkout-section">
          <h3>Flavor Set</h3>
          <p className="drawer-helper-copy">Choose one option for a package of 6 sandwiches.</p>
          <div className="cake-size-grid" role="group" aria-label="Choose an ice cream sandwich flavor">
            {sandwichFlavorOptions.map((option) => (
              <button
                key={option}
                type="button"
                className={`cake-size-button${config.flavor === option ? ' cake-size-button-active' : ''}`}
                onClick={() => setConfig({ flavor: option })}
              >
                <strong>{option}</strong>
                <span>{option.includes(' and ') ? 'Pack of 6 (3 of each)' : 'Pack of 6'}</span>
                <span>{currency(packagePrice)}</span>
              </button>
            ))}
          </div>
        </section>
      </div>

      <div className="cart-drawer-foot">
        <div className="cart-drawer-total">
          <span>Selected Pack</span>
          <strong>{currency(totalPrice)}</strong>
        </div>
        <button type="button" className="button button-primary" onClick={submitSandwiches}>
          {initialSandwiches ? 'Save Sandwiches' : 'Add Sandwiches'}
        </button>
      </div>
    </div>
  );
}

export default IceCreamSandwichesDrawer;
