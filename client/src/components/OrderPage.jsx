import React from 'react';
import OrderSection from './OrderSection';
import Footer from './Footer';
import SiteHeader from './SiteHeader';
import { useSlot } from '../lib/siteAnalytics';

function OrderPage({
  openCart,
  onItemAdded,
  openCakeBuilder,
  openTakeHomeScoopsBuilder,
  openIceCreamSandwichesBuilder,
  openDrinksFloatsBuilder,
  openPartyBoxBuilder,
  cartCount = 0
}) {
  // A/B tests (Reports → A/B tests) can change these words.
  const headline = useSlot('order.headline', 'Build your order and send it straight to the creamery.');
  const copy = useSlot('order.copy', 'Choose pickup or local delivery in Missoula, add notes for cakes or party packs, and submit everything in one place.');
  return (
    <>
      <section className="order-hero">
        <div className="section">
          <SiteHeader
            openCart={openCart}
            cartCount={cartCount}
            secondaryLink={{ href: '/login', label: 'Rewards' }}
          />
          <div className="order-page-intro">
            <h1>{headline}</h1>
            <p>{copy}</p>
          </div>
        </div>
      </section>
      <OrderSection
        onItemAdded={onItemAdded}
        openCakeBuilder={openCakeBuilder}
        openTakeHomeScoopsBuilder={openTakeHomeScoopsBuilder}
        openIceCreamSandwichesBuilder={openIceCreamSandwichesBuilder}
        openDrinksFloatsBuilder={openDrinksFloatsBuilder}
        openPartyBoxBuilder={openPartyBoxBuilder}
      />
      <Footer />
    </>
  );
}

export default OrderPage;
