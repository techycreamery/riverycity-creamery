import React from 'react';
import Footer from './Footer';
import shopPhoto from '../assets/sea_salt_top.jpg';
import SiteHeader from './SiteHeader';

function ScoopShopsPage({ openCart, cartCount = 0 }) {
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
            <span className="eyebrow">Visit Us</span>
            <h1>Find your nearest Steel Barrel Creamery scoop shop.</h1>
            <p>
              Scoops, soft serve, affogato, and take-home pints, open every day in
              Missoula.
            </p>
          </div>
        </div>
      </section>

      <section className="content-block">
        <div className="section">
          <div className="section-title">
            <h2>Missoula, MT</h2>
            <p>Stop in for a scoop, or order ahead online for pickup.</p>
          </div>

          <div className="shop-location-card">
            <div className="shop-location-photo">
              <img loading="lazy" decoding="async" src={shopPhoto} alt="A scoop of Steel Barrel Creamery sea salt ice cream" />
            </div>

            <div className="shop-location-details">
              <span className="shop-location-label">Flagship Scoop Shop</span>
              <h3>Missoula, Montana</h3>
              <dl className="shop-location-facts">
                <div>
                  <dt>Hours</dt>
                  <dd>Daily, 12 PM to 10 PM</dd>
                </div>
                <div>
                  <dt>Phone</dt>
                  <dd>
                    <a href="tel:+14062186410">(406) 218-6410</a>
                  </dd>
                </div>
                <div>
                  <dt>Email</dt>
                  <dd>
                    <a href="mailto:info@steelbarrelcreamery.com">info@steelbarrelcreamery.com</a>
                  </dd>
                </div>
              </dl>
              <a
                className="button button-primary"
                href="https://www.google.com/maps/search/?api=1&query=Missoula%2C+MT"
                target="_blank"
                rel="noreferrer"
              >
                Open in Google Maps
              </a>
            </div>

            <div className="shop-location-map">
              <iframe
                title="Steel Barrel Creamery Missoula map"
                src="https://www.google.com/maps?q=Missoula,%20MT&output=embed"
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
              />
            </div>
          </div>
        </div>
      </section>

      <Footer />
    </>
  );
}

export default ScoopShopsPage;
