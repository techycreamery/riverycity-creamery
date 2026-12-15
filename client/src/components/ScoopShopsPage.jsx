import React from 'react';
import Footer from './Footer';
import shopPhoto from '../assets/sea_salt_top.jpg';
import SiteHeader from './SiteHeader';
import { useStores, addressLine } from './storeChoice';

function ScoopShopsPage({ openCart, cartCount = 0 }) {
  const { stores, pickupStores, status, store: chosen, choose } = useStores();
  const pickupCount = pickupStores.length;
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
              Scoops, soft serve, affogato, and take-home pints in Missoula. Hours for
              each shop are below.
            </p>
          </div>
        </div>
      </section>

      <section className="content-block">
        <div className="section">
          <div className="section-title">
            <h2>{stores.length > 1 ? 'Our shops' : 'Missoula, MT'}</h2>
            <p>Stop in for a scoop, or order ahead online for pickup.</p>
          </div>

          {status === 'loading' ? <p className="empty-state">Loading shops…</p> : null}
          {stores.map((store, index) => {
            const mapQuery = encodeURIComponent([store.name, addressLine(store)].filter(Boolean).join(', '));
            const isChosen = chosen?.id === store.id;
            return (
              <div className="shop-location-card" key={store.id}>
                <div className="shop-location-photo">
                  <img loading="lazy" decoding="async" src={shopPhoto} alt="A scoop of Steel Barrel Creamery sea salt ice cream" />
                </div>

                <div className="shop-location-details">
                  <span className="shop-location-label">{isChosen && store.pickup && pickupCount > 1 ? 'Your pickup shop' : index === 0 ? 'Flagship Scoop Shop' : 'Scoop Shop'}</span>
                  <h3>{store.name}</h3>
                  {addressLine(store) ? <p className="shop-location-address">{addressLine(store)}</p> : null}
                  <dl className="shop-location-facts">
                    <div>
                      <dt>Hours</dt>
                      <dd>
                        {store.hours.map((line) => (
                          <span key={line.days} className="shop-hours-line">
                            {line.days} {line.hours}
                          </span>
                        ))}
                        <span className="shop-hours-today">{store.today}</span>
                      </dd>
                    </div>
                    {store.closedDates?.length ? (
                      <div>
                        <dt>Closed</dt>
                        <dd>
                          {store.closedDates.map((entry) => (
                            <span key={entry.date} className="shop-hours-line">
                              {new Date(`${entry.date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}
                              {entry.note ? ` (${entry.note})` : ''}
                            </span>
                          ))}
                        </dd>
                      </div>
                    ) : null}
                    {store.phone ? (
                      <div>
                        <dt>Phone</dt>
                        <dd>
                          <a href={`tel:${store.phone.replace(/[^\d+]/g, '')}`}>{store.phone}</a>
                        </dd>
                      </div>
                    ) : null}
                    {store.email ? (
                      <div>
                        <dt>Email</dt>
                        <dd>
                          <a href={`mailto:${store.email}`}>{store.email}</a>
                        </dd>
                      </div>
                    ) : null}
                  </dl>
                  <div className="shop-location-actions">
                    {store.pickup && pickupCount > 1 ? (
                      <button type="button" className={`button ${isChosen ? 'button-secondary' : 'button-primary'}`} onClick={() => choose(store.id)} disabled={isChosen}>
                        {isChosen ? 'Your pickup shop' : 'Pick up here'}
                      </button>
                    ) : null}
                    {store.pickup ? (
                      <a className="button button-primary" href="/order" onClick={() => choose(store.id)}>
                        Order for pickup
                      </a>
                    ) : null}
                    <a className="button button-secondary" href={store.mapsUrl} target="_blank" rel="noreferrer">
                      Open in Google Maps
                    </a>
                  </div>
                </div>

                <div className="shop-location-map">
                  <iframe
                    title={`${store.name} map`}
                    src={`https://www.google.com/maps?q=${mapQuery}&output=embed`}
                    loading="lazy"
                    referrerPolicy="no-referrer-when-downgrade"
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <Footer />
    </>
  );
}

export default ScoopShopsPage;
