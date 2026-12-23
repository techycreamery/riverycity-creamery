import React, { useEffect, useMemo, useState } from 'react';
import { useDialogFocus } from '../lib/useDialogFocus';

const categoryOptions = [
  { name: 'Drink', price: 3.5, size: 'Bottle' },
  { name: 'Float', price: 6.5, size: 'Single float' }
];

const drinkOptions = [
  'Coca-Cola',
  'Diet Coke',
  'Coke Zero',
  'Sprite',
  'Fanta Orange',
  "Barq's Root Beer",
  'Minute Maid Lemonade'
];

const floatOptions = [
  'Coca-Cola Float',
  'Root Beer Float',
  'Orange Float',
  'Sprite Float'
];

function currency(value) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD'
  }).format(value);
}

function defaultConfig() {
  return {
    category: categoryOptions[0].name,
    option: drinkOptions[0]
  };
}

function configFromCartItem(cartItem) {
  const saved = cartItem?.customizations?.drinksFloats;

  if (!saved) {
    return defaultConfig();
  }

  const category = saved.category === 'Float' ? 'Float' : 'Drink';

  return {
    category,
    option: saved.option || (category === 'Float' ? floatOptions[0] : drinkOptions[0])
  };
}

function DrinksFloatsDrawer({ open, withCart, onClose, onAddDrinksFloats, initialItem }) {
  const [config, setConfig] = useState(defaultConfig);

  useEffect(() => {
    if (open) {
      setConfig(configFromCartItem(initialItem));
    }
  }, [initialItem, open]);

  const selectedCategory = useMemo(
    () => categoryOptions.find((option) => option.name === config.category) || categoryOptions[0],
    [config.category]
  );

  const optionList = config.category === 'Float' ? floatOptions : drinkOptions;

  const submitItem = () => {
    onAddDrinksFloats({
      id: 'drinks-floats',
      name: 'Drinks and Floats',
      description: 'Bottled Coke products and classic floats built in one quick drawer.',
      price: selectedCategory.price,
      size: selectedCategory.size,
      flavor: config.option,
      customizations: {
        drinksFloats: {
          category: config.category,
          option: config.option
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
      aria-label="Build drinks and floats"
      inert={!open}
      className={`cake-builder-drawer${open ? ' cake-builder-drawer-open' : ''}${
        open && withCart ? ' cake-builder-drawer-with-cart' : ''
      }`}
    >
      <div className="cart-drawer-head">
        <h2>Build Drinks and Floats</h2>
        <button type="button" className="cart-close" onClick={onClose} aria-label="Close">
          <span aria-hidden="true">×</span>
        </button>
      </div>

      <div className="cake-builder-drawer-body">
        <section className="checkout-section">
          <h3>Type</h3>
          <div className="cake-shape-grid" role="group" aria-label="Choose drink or float">
            {categoryOptions.map((option) => (
              <button
                key={option.name}
                type="button"
                className={`cake-shape-button${config.category === option.name ? ' cake-shape-button-active' : ''}`}
                onClick={() =>
                  setConfig({
                    category: option.name,
                    option: option.name === 'Float' ? floatOptions[0] : drinkOptions[0]
                  })
                }
              >
                <span>{option.name}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="checkout-section cake-builder">
          <h3>{config.category === 'Float' ? 'Float Options' : 'Drink Options'}</h3>
          <label>
            {config.category === 'Float' ? 'Select a float' : 'Select a drink'}
            <select
              className="product-select"
              value={config.option}
              onChange={(event) => setConfig((current) => ({ ...current, option: event.target.value }))}
            >
              {optionList.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
        </section>
      </div>

      <div className="cart-drawer-foot">
        <div className="cart-drawer-total">
          <span>Selected {config.category}</span>
          <strong>{currency(selectedCategory.price)}</strong>
        </div>
        <button type="button" className="button button-primary" onClick={submitItem}>
          {initialItem ? 'Save Drinks and Floats' : 'Add Drinks and Floats'}
        </button>
      </div>
    </div>
  );
}

export default DrinksFloatsDrawer;
