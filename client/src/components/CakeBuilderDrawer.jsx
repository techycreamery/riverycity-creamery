import React, { useEffect, useMemo, useState } from 'react';
import roundCakeIcon from '../assets/round_cake_icon.svg';
import sheetCakeIcon from '../assets/sheet_cake_icon.svg';
import { useDialogFocus } from '../lib/useDialogFocus';

const cakeSizes = [
  { name: '7 Inch Cake', servings: '4 - 6 servings', price: 28.95 },
  { name: '8 Inch Cake', servings: '6 - 8 servings', price: 33.95 },
  { name: '9 Inch Cake', servings: '8 - 12 servings', price: 40.95 },
  { name: '11 Inch Cake', servings: '12 - 16 servings', price: 47.95 },
  { name: '13 Inch Cake', servings: '16 - 24 servings', price: 61.95 },
  { name: '15 Inch Cake', servings: '24 - 36 servings', price: 82.95 }
];

const cakeLayerOptions = ['Vanilla', 'Chocolate', 'Strawberry', 'Cake Batter'];
const cakeMiddleOptions = ['Crushed Oreos', 'Crushed Nilla Waffers', 'Crushed Graham Cracker'];
const extraLayerCost = 7;
const maxAdditionalMiddleLayers = 4;
const sauceOptions = ['Fudge', 'Salted Caramel', 'Peanut Butter Sauce', 'Mango Lime Couli', 'Strawberry Compote', 'Blackberry Compote', 'Peach Compote', 'Huckleberry Compote'];
const cakeShapeOptions = [
  { name: 'Round Cake', icon: roundCakeIcon },
  { name: 'Sheet Cake', icon: sheetCakeIcon }
];

function currency(value) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD'
  }).format(value);
}

function defaultConfig(initialShape = cakeShapeOptions[0].name) {
  return {
    shape: initialShape,
    size: cakeSizes[0].name,
    topLayer: cakeLayerOptions[0],
    middle: cakeMiddleOptions[0],
    additionalMiddleLayers: [],
    bottomLayer: cakeLayerOptions[1],
    sauces: [],
    message: ''
  };
}

function configFromCartItem(cartItem, initialShape) {
  if (!cartItem?.cakeBuild) {
    return defaultConfig(initialShape);
  }

  return {
    shape: cartItem.cakeBuild.shape || initialShape || cakeShapeOptions[0].name,
    size: cartItem.size || cakeSizes[0].name,
    topLayer: cartItem.cakeBuild.topLayer || cakeLayerOptions[0],
    middle: cartItem.cakeBuild.middle || cakeMiddleOptions[0],
    additionalMiddleLayers: Array.isArray(cartItem.cakeBuild.additionalMiddleLayers)
      ? cartItem.cakeBuild.additionalMiddleLayers
      : [],
    bottomLayer: cartItem.cakeBuild.bottomLayer || cakeLayerOptions[1],
    sauces: Array.isArray(cartItem.cakeBuild.sauces) ? cartItem.cakeBuild.sauces : [],
    message: cartItem.cakeBuild.message || ''
  };
}

function CakeBuilderDrawer({ open, withCart, onClose, onAddCake, initialShape, initialCake }) {
  const [config, setConfig] = useState(() => defaultConfig(initialShape));

  useEffect(() => {
    if (open) {
      setConfig(configFromCartItem(initialCake, initialShape));
    }
  }, [initialCake, initialShape, open]);

  const selectedSize = useMemo(
    () => cakeSizes.find((size) => size.name === config.size) || cakeSizes[0],
    [config.size]
  );
  // Only one middle layer (the first one included) can be a cake layer.
  const selectedCakeLayerCount = useMemo(
    () => [config.middle, ...config.additionalMiddleLayers].filter((layer) => cakeLayerOptions.includes(layer)).length,
    [config.middle, config.additionalMiddleLayers]
  );
  const middleLayerOptions = (currentLayer) => (
    <>
      <optgroup label="Crunchy Middles">
        {cakeMiddleOptions.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </optgroup>
      <optgroup label="Cake Layers">
        {cakeLayerOptions.map((option) => (
          <option key={option} value={option} disabled={option !== currentLayer && selectedCakeLayerCount >= 1 && !cakeLayerOptions.includes(currentLayer)}>
            {option} Cake Layer
          </option>
        ))}
      </optgroup>
    </>
  );
  const totalPrice = useMemo(
    () => selectedSize.price + config.additionalMiddleLayers.length * extraLayerCost,
    [config.additionalMiddleLayers.length, selectedSize.price]
  );

  const submitCake = () => {
    onAddCake({
      id: 'ice-cream-cake',
      name: 'Ice Cream Cake',
      description: 'Custom ice cream cake',
      price: totalPrice,
      size: config.size,
      cakeBuild: {
        shape: config.shape,
        topLayer: config.topLayer,
        middle: config.middle,
        additionalMiddleLayers: config.additionalMiddleLayers,
        bottomLayer: config.bottomLayer,
        sauces: config.sauces,
        message: config.message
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
      aria-label="Build your cake"
      inert={!open}
      className={`cake-builder-drawer${open ? ' cake-builder-drawer-open' : ''}${
        open && withCart ? ' cake-builder-drawer-with-cart' : ''
      }`}
    >
      <div className="cart-drawer-head">
        <h2>Build Your Cake</h2>
        <button type="button" className="cart-close" onClick={onClose} aria-label="Close">
          <span aria-hidden="true">×</span>
        </button>
      </div>

      <div className="cake-builder-drawer-body">
        <section className="checkout-section">
          <h3>Cake Shape</h3>
          <div className="cake-shape-grid" role="group" aria-label="Choose a cake shape">
            {cakeShapeOptions.map((shape) => (
              <button
                key={shape.name}
                type="button"
                className={`cake-shape-button${config.shape === shape.name ? ' cake-shape-button-active' : ''}`}
                onClick={() => setConfig((current) => ({ ...current, shape: shape.name }))}
              >
                <img src={shape.icon} alt="" aria-hidden="true" className="cake-shape-icon" />
                <span>{shape.name}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="checkout-section">
          <h3>Cake Size</h3>
          <div className="cake-size-grid" role="group" aria-label="Choose a cake size">
            {cakeSizes.map((size) => (
              <button
                key={size.name}
                type="button"
                className={`cake-size-button${config.size === size.name ? ' cake-size-button-active' : ''}`}
                onClick={() => setConfig((current) => ({ ...current, size: size.name }))}
              >
                <strong>{size.name}</strong>
                <span>{size.servings}</span>
                <span>{currency(size.price)}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="checkout-section cake-builder">
          <h3>Layers</h3>
          <label>
            Top Ice Cream
            <select
              className="product-select"
              value={config.topLayer}
              onChange={(event) => setConfig((current) => ({ ...current, topLayer: event.target.value }))}
            >
              {cakeLayerOptions.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
          <label>
            Middle Layer
            <select
              className="product-select"
              value={config.middle}
              onChange={(event) => setConfig((current) => ({ ...current, middle: event.target.value }))}
            >
              {middleLayerOptions(config.middle)}
            </select>
          </label>
          <div className="cake-extra-layer-panel">
            <div className="cake-extra-layer-head">
              <div>
                <strong>Additional Middle Layers</strong>
                <span>+$7 each, 5 middle layers total max including the first. Only one middle layer can be a cake layer.</span>
              </div>
              <button
                type="button"
                className="cart-edit-button"
                onClick={() =>
                  setConfig((current) => ({
                    ...current,
                    additionalMiddleLayers: [...current.additionalMiddleLayers, cakeMiddleOptions[0]]
                  }))
                }
                disabled={config.additionalMiddleLayers.length >= maxAdditionalMiddleLayers}
              >
                Add Layer
              </button>
            </div>

            {config.additionalMiddleLayers.length ? (
              <div className="cake-extra-layer-list">
                {config.additionalMiddleLayers.map((layer, index) => (
                  <div className="cake-extra-layer-row" key={`${layer}-${index}`}>
                    <select
                      className="product-select"
                      value={layer}
                      onChange={(event) =>
                        setConfig((current) => {
                          const nextLayers = [...current.additionalMiddleLayers];
                          nextLayers[index] = event.target.value;
                          return { ...current, additionalMiddleLayers: nextLayers };
                        })
                      }
                    >
                      {middleLayerOptions(layer)}
                    </select>
                    <button
                      type="button"
                      className="cart-remove-button cake-extra-layer-remove"
                      onClick={() =>
                        setConfig((current) => ({
                          ...current,
                          additionalMiddleLayers: current.additionalMiddleLayers.filter((_, layerIndex) => layerIndex !== index)
                        }))
                      }
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="cake-extra-layer-empty">No extra middle layers added yet.</p>
            )}
          </div>
          <div className="cake-extra-layer-panel">
            <div className="cake-extra-layer-head">
              <div>
                <strong>Sauces</strong>
                <span>Select any sauces you want added to the cake.</span>
              </div>
            </div>
            <div className="cake-sauce-grid" role="group" aria-label="Choose cake sauces">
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
                        sauces: active
                          ? current.sauces.filter((item) => item !== sauce)
                          : [...current.sauces, sauce]
                      }))
                    }
                  >
                    {sauce}
                  </button>
                );
              })}
            </div>
          </div>
          <label>
            Bottom Ice Cream
            <select
              className="product-select"
              value={config.bottomLayer}
              onChange={(event) => setConfig((current) => ({ ...current, bottomLayer: event.target.value }))}
            >
              {cakeLayerOptions.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
          <label>
            Writing On Top
            <input
              className="product-select"
              value={config.message}
              onChange={(event) => setConfig((current) => ({ ...current, message: event.target.value }))}
              placeholder="Happy Birthday Emma"
            />
          </label>
        </section>
      </div>

      <div className="cart-drawer-foot">
        <div className="cart-drawer-total">
          <span>Selected Cake</span>
          <strong>{currency(totalPrice)}</strong>
        </div>
        <button type="button" className="button button-primary" onClick={submitCake}>
          {initialCake ? 'Save Cake' : 'Add Cake To Cart'}
        </button>
      </div>
    </div>
  );
}

export default CakeBuilderDrawer;
