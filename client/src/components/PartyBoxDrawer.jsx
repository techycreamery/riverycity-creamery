import React, { useEffect, useMemo, useState } from 'react';
import { orderableFlavorNames } from './flavorCatalog';
import { useDialogFocus } from '../lib/useDialogFocus';

const partyBoxSizes = [
  { name: 'Small', gallons: 1, includedSauces: 1, includedToppings: 2, price: 45 },
  { name: 'Medium', gallons: 2, includedSauces: 2, includedToppings: 4, price: 85 },
  { name: 'Large', gallons: 3, includedSauces: 3, includedToppings: 6, price: 125 },
  { name: 'Extra Large', gallons: 4, includedSauces: 4, includedToppings: 8, price: 160 }
];

// Each sauce or topping past the ones included with the box (a pint container).
// Keep in step with server/lib/pricing.js.
const extraSaucePrice = 8;
const extraToppingPrice = 7;

// Flavors for sale online and available now (their products in the back office).
const flavorOptions = () => orderableFlavorNames();

const sauceOptions = ['Fudge', 'Salted Caramel', 'Peanut Butter Sauce', 'Mango Lime Couli', 'Strawberry Compote', 'Blackberry Compote', 'Peach Compote', 'Huckleberry Compote'];
const toppingOptions = ['Rainbow Sprinkles', 'Chocolate Sprinkles', 'Cookie Crumble', 'Crushed Oreos', 'Peanuts', 'Marshmallows', 'Brownie Bits', 'Honeycomb Dust', 'Brownie Dust', 'Cookie Dust', 'Nut Dust', 'Graham Cracker Dust', 'Peanut Butter Dust', 'Cone Dust'];

function extrasCost(size, sauces, toppings) {
  return (
    Math.max(0, sauces.length - size.includedSauces) * extraSaucePrice +
    Math.max(0, toppings.length - size.includedToppings) * extraToppingPrice
  );
}

function pluralize(count, word) {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

function currency(value) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD'
  }).format(value);
}

function buildFlavorList(count, savedFlavors = []) {
  return Array.from({ length: count }, (_, index) => savedFlavors[index] || flavorOptions()[index] || flavorOptions()[0]);
}

function defaultConfig() {
  return {
    size: partyBoxSizes[0].name,
    flavors: buildFlavorList(partyBoxSizes[0].gallons),
    sauces: [],
    toppings: [],
    note: ''
  };
}

function configFromCartItem(cartItem) {
  const saved = cartItem?.customizations?.partyBox;

  if (!saved) {
    return defaultConfig();
  }

  const selectedSize = partyBoxSizes.find((option) => option.name === saved.size) || partyBoxSizes[0];

  return {
    size: selectedSize.name,
    flavors: buildFlavorList(selectedSize.gallons, saved.flavors || []),
    sauces: Array.isArray(saved.sauces) ? saved.sauces.filter((item) => sauceOptions.includes(item)) : [],
    toppings: Array.isArray(saved.toppings) ? saved.toppings.filter((item) => toppingOptions.includes(item)) : [],
    note: saved.note || ''
  };
}

function PartyBoxDrawer({ open, withCart, onClose, onAddPartyBox, initialPartyBox }) {
  const [config, setConfig] = useState(defaultConfig);

  useEffect(() => {
    if (open) {
      setConfig(configFromCartItem(initialPartyBox));
    }
  }, [initialPartyBox, open]);

  const selectedSize = useMemo(
    () => partyBoxSizes.find((option) => option.name === config.size) || partyBoxSizes[0],
    [config.size]
  );

  const setSize = (sizeName) => {
    const nextSize = partyBoxSizes.find((option) => option.name === sizeName) || partyBoxSizes[0];

    setConfig((current) => ({
      ...current,
      size: nextSize.name,
      flavors: buildFlavorList(nextSize.gallons, current.flavors)
    }));
  };

  const toggle = (collection, value) =>
    collection.includes(value) ? collection.filter((item) => item !== value) : [...collection, value];

  const saucesNeeded = Math.max(0, selectedSize.includedSauces - config.sauces.length);
  const toppingsNeeded = Math.max(0, selectedSize.includedToppings - config.toppings.length);
  const extraSauces = Math.max(0, config.sauces.length - selectedSize.includedSauces);
  const extraToppings = Math.max(0, config.toppings.length - selectedSize.includedToppings);
  const totalPrice = selectedSize.price + extrasCost(selectedSize, config.sauces, config.toppings);
  const missingPicks = [
    saucesNeeded ? pluralize(saucesNeeded, 'more sauce') : null,
    toppingsNeeded ? pluralize(toppingsNeeded, 'more topping') : null
  ].filter(Boolean);

  const submitPartyBox = () => {
    if (missingPicks.length) {
      return;
    }

    onAddPartyBox({
      id: 'party-box',
      name: 'Ice Cream Party in a Box',
      description: 'A ready-to-serve party kit with gallons, sauces, toppings, and serving notes.',
      price: totalPrice,
      size: `${selectedSize.name} Party Box`,
      flavor: config.flavors.join(', '),
      customizations: {
        partyBox: {
          size: selectedSize.name,
          gallons: selectedSize.gallons,
          flavors: config.flavors,
          sauces: config.sauces,
          toppings: config.toppings,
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
      aria-label="Build an ice cream party in a box"
      inert={!open}
      className={`cake-builder-drawer${open ? ' cake-builder-drawer-open' : ''}${
        open && withCart ? ' cake-builder-drawer-with-cart' : ''
      }`}
    >
      <div className="cart-drawer-head">
        <h2>Build Ice Cream Party in a Box</h2>
        <button type="button" className="cart-close" onClick={onClose} aria-label="Close">
          <span aria-hidden="true">×</span>
        </button>
      </div>

      <div className="cake-builder-drawer-body">
        <section className="checkout-section">
          <h3>Party Size</h3>
          <div className="cake-size-grid" role="group" aria-label="Choose a party box size">
            {partyBoxSizes.map((option) => (
              <button
                key={option.name}
                type="button"
                className={`cake-size-button${config.size === option.name ? ' cake-size-button-active' : ''}`}
                onClick={() => setSize(option.name)}
              >
                <strong>{option.name}</strong>
                <span>{option.gallons} gallon{option.gallons === 1 ? '' : 's'}</span>
                <span>{pluralize(option.includedSauces, 'sauce')} · {pluralize(option.includedToppings, 'topping')}</span>
                <span>{currency(option.price)}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="checkout-section cake-builder">
          <h3>Gallons</h3>
          {config.flavors.map((flavor, index) => (
            <label key={`party-box-flavor-${index}`}>
              Gallon {index + 1}
              <select
                className="product-select"
                value={flavor}
                onChange={(event) =>
                  setConfig((current) => {
                    const nextFlavors = [...current.flavors];
                    nextFlavors[index] = event.target.value;
                    return { ...current, flavors: nextFlavors };
                  })
                }
              >
                {flavorOptions().map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </section>

        <section className="checkout-section cake-builder">
          <h3>Sauces</h3>
          <p className="account-helper">
            Pick {pluralize(selectedSize.includedSauces, 'sauce')} (included). Extra sauces are {currency(extraSaucePrice)} each.
          </p>
          <p className={`party-pick-status${saucesNeeded ? ' party-pick-status-needed' : ''}`}>
            {saucesNeeded
              ? `Pick ${pluralize(saucesNeeded, 'more sauce')}`
              : extraSauces
                ? `${pluralize(extraSauces, 'extra sauce')}: +${currency(extraSauces * extraSaucePrice)}`
                : 'All included sauces picked'}
          </p>
          <div className="cake-sauce-grid" role="group" aria-label="Choose party box sauces">
            {sauceOptions.map((sauce) => {
              const active = config.sauces.includes(sauce);

              return (
                <button
                  key={sauce}
                  type="button"
                  className={`cake-sauce-button${active ? ' cake-sauce-button-active' : ''}`}
                  aria-pressed={active}
                  onClick={() =>
                    setConfig((current) => ({
                      ...current,
                      sauces: toggle(current.sauces, sauce)
                    }))
                  }
                >
                  {sauce}
                </button>
              );
            })}
          </div>
        </section>

        <section className="checkout-section cake-builder">
          <h3>Toppings</h3>
          <p className="account-helper">
            Pick {pluralize(selectedSize.includedToppings, 'topping')} (included). Extra toppings are {currency(extraToppingPrice)} each.
          </p>
          <p className={`party-pick-status${toppingsNeeded ? ' party-pick-status-needed' : ''}`}>
            {toppingsNeeded
              ? `Pick ${pluralize(toppingsNeeded, 'more topping')}`
              : extraToppings
                ? `${pluralize(extraToppings, 'extra topping')}: +${currency(extraToppings * extraToppingPrice)}`
                : 'All included toppings picked'}
          </p>
          <div className="cake-sauce-grid" role="group" aria-label="Choose party box toppings">
            {toppingOptions.map((topping) => {
              const active = config.toppings.includes(topping);

              return (
                <button
                  key={topping}
                  type="button"
                  className={`cake-sauce-button${active ? ' cake-sauce-button-active' : ''}`}
                  aria-pressed={active}
                  onClick={() =>
                    setConfig((current) => ({
                      ...current,
                      toppings: toggle(current.toppings, topping)
                    }))
                  }
                >
                  {topping}
                </button>
              );
            })}
          </div>
        </section>

        <section className="checkout-section cake-builder">
          <h3>Party Note</h3>
          <textarea
            className="product-select product-select-textarea"
            value={config.note}
            onChange={(event) => setConfig((current) => ({ ...current, note: event.target.value }))}
            placeholder="Pickup timing, cups, spoons, allergy note, etc."
            rows="4"
          />
        </section>
      </div>

      <div className="cart-drawer-foot">
        <div className="cart-drawer-total">
          <span>Selected Party Box</span>
          <strong>{currency(totalPrice)}</strong>
        </div>
        {missingPicks.length ? (
          <p className="party-pick-status party-pick-status-needed" role="status">
            Pick {missingPicks.join(' and ')} to add this box.
          </p>
        ) : null}
        <button type="button" className="button button-primary" onClick={submitPartyBox} disabled={missingPicks.length > 0}>
          {initialPartyBox ? 'Save Party Box' : 'Add Party Box'}
        </button>
      </div>
    </div>
  );
}

export default PartyBoxDrawer;
