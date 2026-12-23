import React, { useEffect, useMemo, useState } from 'react';
import { orderableFlavorNames } from './flavorCatalog';
import { useDialogFocus } from '../lib/useDialogFocus';

const scoopSizeOptions = [
  { name: 'Kids', count: 1, price: 5.0 },
  { name: 'Single', count: 2, price: 9.89 },
  { name: 'Double', count: 4, price: 13.45 },
  { name: 'Triple', count: 6, price: 17.95 }
];

const vesselOptions = ['Cup', 'Cone'];

// Flavors for sale online and available now (their products in the back office).
const scoopFlavorOptions = () => orderableFlavorNames();

const sauceOptions = ['Fudge', 'Salted Caramel', 'Peanut Butter Sauce', 'Mango Lime Couli', 'Strawberry Compote', 'Blackberry Compote', 'Peach Compote', 'Huckleberry Compote'];
const toppingOptions = ['Rainbow Sprinkles', 'Chocolate Sprinkles', 'Cookie Crumble', 'Crushed Oreos', 'Peanuts', 'Marshmallows', 'Brownie Bits'];
const dustOptions = ['Honeycomb Dust', 'Brownie Dust', 'Cookie Dust', 'Nut Dust', 'Graham Cracker Dust', 'Peanut Butter Dust', 'Cone Dust'];
const saucePrice = 1;
const toppingPrice = 0.75;
const dustPrice = 0.75;
const espressoShotPrice = 2;
const espressoShotOptions = [0, 1, 2, 3, 4, 5, 6];

function currency(value) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD'
  }).format(value);
}

function buildFlavorList(count, savedFlavors = []) {
  return Array.from({ length: count }, (_, index) => savedFlavors[index] || scoopFlavorOptions()[index] || scoopFlavorOptions()[0]);
}

function defaultConfig() {
  return {
    scoopSize: scoopSizeOptions[0].name,
    vessel: vesselOptions[0],
    flavors: buildFlavorList(scoopSizeOptions[0].count),
    allSameFlavor: false,
    sauces: [],
    toppings: [],
    dusts: [],
    espressoShots: 0,
    glutenFreeCookiesAndCream: false
  };
}

function configFromCartItem(cartItem) {
  if (!cartItem?.customizations?.takeHomeScoops) {
    return defaultConfig();
  }

  const saved = cartItem.customizations.takeHomeScoops;
  const selectedSize = scoopSizeOptions.find((option) => option.name === saved.scoopSize) || scoopSizeOptions[0];

  return {
    scoopSize: selectedSize.name,
    vessel: saved.vessel || vesselOptions[0],
    flavors: buildFlavorList(selectedSize.count, saved.flavors || []),
    allSameFlavor: Array.isArray(saved.flavors) && saved.flavors.length > 1 && new Set(saved.flavors).size === 1,
    sauces: Array.isArray(saved.sauces) ? saved.sauces : [],
    toppings: Array.isArray(saved.toppings) ? saved.toppings : [],
    dusts: Array.isArray(saved.dusts) ? saved.dusts : [],
    espressoShots: Math.max(0, Math.min(6, Number(saved.espressoShots) || 0)),
    glutenFreeCookiesAndCream: Boolean(saved.glutenFreeCookiesAndCream)
  };
}

function TakeHomeScoopsDrawer({ open, withCart, onClose, onAddScoops, initialScoops }) {
  const [config, setConfig] = useState(defaultConfig);

  useEffect(() => {
    if (open) {
      setConfig(configFromCartItem(initialScoops));
    }
  }, [initialScoops, open]);

  const selectedSize = useMemo(
    () => scoopSizeOptions.find((option) => option.name === config.scoopSize) || scoopSizeOptions[0],
    [config.scoopSize]
  );

  const totalPrice = useMemo(
    () =>
      selectedSize.price +
      config.sauces.length * saucePrice +
      config.toppings.length * toppingPrice +
      config.dusts.length * dustPrice +
      config.espressoShots * espressoShotPrice,
    [config.dusts.length, config.espressoShots, config.sauces.length, config.toppings.length, selectedSize.price]
  );
  const isAffogato = config.espressoShots > 0;

  useEffect(() => {
    if (config.espressoShots > 0 && config.vessel !== 'Cup') {
      setConfig((current) => ({ ...current, vessel: 'Cup' }));
    }
  }, [config.espressoShots, config.vessel]);

  const setScoopSize = (sizeName) => {
    const selected = scoopSizeOptions.find((option) => option.name === sizeName) || scoopSizeOptions[0];
    setConfig((current) => ({
      ...current,
      scoopSize: selected.name,
      flavors: current.allSameFlavor
        ? Array.from({ length: selected.count }, () => current.flavors[0] || scoopFlavorOptions()[0])
        : buildFlavorList(selected.count, current.flavors)
    }));
  };

  const submitScoops = () => {
    onAddScoops({
      id: 'take-home-scoops',
      name: config.espressoShots > 0 ? 'Affogato' : 'Take Home Scoops',
      description: config.espressoShots > 0
        ? 'Fresh scoops built to order with espresso shots, sauces, toppings, and cup or cone choice.'
        : 'Fresh scoops built to order with your flavors, sauces, toppings, and cup or cone choice.',
      price: totalPrice,
      size: config.scoopSize,
      flavor: config.flavors.join(', '),
      customizations: {
        takeHomeScoops: {
          scoopSize: config.scoopSize,
          scoopCount: selectedSize.count,
          vessel: config.vessel,
          flavors: config.flavors,
          sauces: config.sauces,
          toppings: config.toppings,
          dusts: config.dusts,
          espressoShots: config.espressoShots,
          glutenFreeCookiesAndCream: config.glutenFreeCookiesAndCream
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
      aria-label="Build take home scoops"
      inert={!open}
      className={`cake-builder-drawer${open ? ' cake-builder-drawer-open' : ''}${
        open && withCart ? ' cake-builder-drawer-with-cart' : ''
      }`}
    >
      <div className="cart-drawer-head">
        <h2>Build Take Home Scoops</h2>
        <button type="button" className="cart-close" onClick={onClose} aria-label="Close">
          <span aria-hidden="true">×</span>
        </button>
      </div>

      <div className="cake-builder-drawer-body">
        <section className="checkout-section">
          <h3>Scoop Size</h3>
          <div className="cake-size-grid" role="group" aria-label="Choose scoop size">
            {scoopSizeOptions.map((option) => (
              <button
                key={option.name}
                type="button"
                className={`cake-size-button${config.scoopSize === option.name ? ' cake-size-button-active' : ''}`}
                onClick={() => setScoopSize(option.name)}
              >
                <strong>{option.name}</strong>
                <span>{currency(option.price)}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="checkout-section">
          <h3>Cup or Cone</h3>
          <div className="cake-shape-grid" role="group" aria-label="Choose cup or cone">
            {vesselOptions.map((option) => (
              <button
                key={option}
                type="button"
                className={`cake-shape-button${config.vessel === option ? ' cake-shape-button-active' : ''}`}
                disabled={isAffogato && option === 'Cone'}
                onClick={() => setConfig((current) => ({ ...current, vessel: option }))}
              >
                <span>{option}</span>
              </button>
            ))}
          </div>
          {isAffogato ? <p className="account-helper">Affogato is served in a cup only.</p> : null}
        </section>

        <section className="checkout-section cake-builder">
          <h3>
            Flavors
            {selectedSize.count > 1 ? (
              <span style={{ marginLeft: 12, fontSize: '0.9rem', fontWeight: 600 }}>
                <input
                  type="checkbox"
                  checked={config.allSameFlavor}
                  onChange={(event) =>
                    setConfig((current) => ({
                      ...current,
                      allSameFlavor: event.target.checked,
                      flavors: event.target.checked
                        ? Array.from({ length: selectedSize.count }, () => current.flavors[0] || scoopFlavorOptions()[0])
                        : buildFlavorList(selectedSize.count, current.flavors)
                    }))
                  }
                />{' '}
                All same flavor
              </span>
            ) : null}
          </h3>
          {config.allSameFlavor ? (
            <label>
              Flavor
              <select
                className="product-select"
                value={config.flavors[0]}
                onChange={(event) =>
                  setConfig((current) => ({
                    ...current,
                    flavors: Array.from({ length: selectedSize.count }, () => event.target.value)
                  }))
                }
              >
                {scoopFlavorOptions().map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            config.flavors.map((flavor, index) => (
              <label key={`scoop-flavor-${index}`}>
                Flavor {index + 1}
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
                  {scoopFlavorOptions().map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </label>
            ))
          )}
          {config.flavors.includes('Cookies and Cream') ? (
            <label className="gluten-free-toggle">
              <input
                type="checkbox"
                checked={config.glutenFreeCookiesAndCream}
                onChange={(event) =>
                  setConfig((current) => ({ ...current, glutenFreeCookiesAndCream: event.target.checked }))
                }
              />
              Use the gluten-free Cookies &amp; Cream option
            </label>
          ) : null}
        </section>

        <section className="checkout-section cake-builder">
          <h3>Make it an Affogato</h3>
          <div className="cake-sauce-grid" role="group" aria-label="Choose espresso shots">
            {espressoShotOptions.map((count) => {
              const active = config.espressoShots === count;

              return (
                <button
                  key={count}
                  type="button"
                  className={`cake-sauce-button${active ? ' cake-sauce-button-active' : ''}`}
                  onClick={() => setConfig((current) => ({ ...current, espressoShots: count }))}
                >
                  {count === 0 ? 'No espresso' : `${count} shot${count === 1 ? '' : 's'}`} {count > 0 ? `(+${currency(count * espressoShotPrice)})` : ''}
                </button>
              );
            })}
          </div>
        </section>

        <section className="checkout-section cake-builder">
          <h3>Sauces</h3>
          <div className="cake-sauce-grid" role="group" aria-label="Choose sauces">
            {sauceOptions.map((sauce) => {
              const active = config.sauces.includes(sauce);

              return (
                <button
                  key={sauce}
                  type="button"
                  className={`cake-sauce-button${active ? ' cake-sauce-button-active' : ''}`}
                  onClick={() =>
                    setConfig((current) => ({
                      ...current,
                      sauces: active ? current.sauces.filter((item) => item !== sauce) : [...current.sauces, sauce]
                    }))
                  }
                >
                  {sauce} (+{currency(saucePrice)})
                </button>
              );
            })}
          </div>
        </section>

        <section className="checkout-section cake-builder">
          <h3>Toppings</h3>
          <div className="cake-sauce-grid" role="group" aria-label="Choose toppings">
            {toppingOptions.map((topping) => {
              const active = config.toppings.includes(topping);

              return (
                <button
                  key={topping}
                  type="button"
                  className={`cake-sauce-button${active ? ' cake-sauce-button-active' : ''}`}
                  onClick={() =>
                    setConfig((current) => ({
                      ...current,
                      toppings: active ? current.toppings.filter((item) => item !== topping) : [...current.toppings, topping]
                    }))
                  }
                >
                  {topping} (+{currency(toppingPrice)})
                </button>
              );
            })}
          </div>
        </section>

        <section className="checkout-section cake-builder">
          <h3>Dusts</h3>
          <div className="cake-sauce-grid" role="group" aria-label="Choose dusts">
            {dustOptions.map((dust) => {
              const active = config.dusts.includes(dust);

              return (
                <button
                  key={dust}
                  type="button"
                  className={`cake-sauce-button${active ? ' cake-sauce-button-active' : ''}`}
                  onClick={() =>
                    setConfig((current) => ({
                      ...current,
                      dusts: active ? current.dusts.filter((item) => item !== dust) : [...current.dusts, dust]
                    }))
                  }
                >
                  {dust} (+{currency(dustPrice)})
                </button>
              );
            })}
          </div>
        </section>
      </div>

      <div className="cart-drawer-foot">
        <div className="cart-drawer-total">
          <span>Selected Scoops</span>
          <strong>{currency(totalPrice)}</strong>
        </div>
        <button type="button" className="button button-primary" onClick={submitScoops}>
          {initialScoops ? 'Save Scoops' : 'Add Scoops'}
        </button>
      </div>
    </div>
  );
}

export default TakeHomeScoopsDrawer;
