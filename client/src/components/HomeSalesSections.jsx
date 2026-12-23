import waffleConesPhoto from '../assets/waffle_cones.jpg';
import { MarkLast, ScoopBand } from './BrandBits';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import pintPhoto from '../assets/containers/chocolate.png';
import cakePhoto from '../assets/illustrations/ice_cream_cake.svg';
import partyPhoto from '../assets/illustrations/party_in_a_box.svg';
import sandwichPhoto from '../assets/ice_cream_sandwiches.jpg';
import conePhoto from '../assets/salted_caramel.jpg';
import flavorsPhoto from '../assets/strawberry_hearts.jpg';
import bundlesPhoto from '../assets/coconut_top_home.jpg';
import newArrivalsPhoto from '../assets/ricotta_fig.jpg';
import glutenFreePhoto from '../assets/cookes_cream_top_order.jpg';
import veganPhoto from '../assets/chocolate_top_home.jpg';
import exclusivesPhoto from '../assets/honeycomb.jpg';
import sweetCreamScoop from '../assets/scoops/vanilla_sweet_cream_scoop.png';
import saltedCaramelScoop from '../assets/scoops/salted_caramel_scoop.png';
import cookiesCreamScoop from '../assets/scoops/cookies_and_cream_scoop.png';
import mintChipScoop from '../assets/scoops/mint_chocolate_chip_scoop.png';
import strawberryScoop from '../assets/scoops/strawberry_scoop.png';
import cottonCandyScoop from '../assets/scoops/cotton_candy_scoop.png';
import pistachioScoop from '../assets/scoops/pistachio_scoop.png';
import mooseTracksScoop from '../assets/scoops/moose_tracks_scoop.png';
import { getContainerImage } from './containerImages';
import { flavorUnavailableReason, isOutOfStockFlavor } from './hiddenProducts';
import { prefersStill, useDisplay } from '../lib/displaySettings';

const prepackagedHref = '/order?filter=Prepackaged';

// Take-home pints, shown with their tub pictures.
const pintFlavors = [
  { name: 'Chocolate', copy: 'Dark, fudgy, and rich.' },
  { name: 'Strawberry', copy: 'Sweet, bright, and full of berries.' },
  { name: 'Cookies and Cream', copy: 'Loaded with cookie pieces.' },
  { name: 'Salted Caramel', copy: 'Buttery caramel with a pinch of salt.' },
  { name: 'Mint Chocolate Chip', copy: 'Cool mint and chocolate chips.' },
  { name: 'Moose Tracks', copy: 'Fudge ribbons and peanut butter cups.' },
  { name: 'Vanilla Sweet Cream', copy: 'The one everything else is measured against.' },
  { name: 'Cookie Dough', copy: 'Big chunks of chocolate chip cookie dough.' }
]
  .map((flavor) => ({ ...flavor, image: getContainerImage(flavor.name) }))
  .filter((flavor) => flavor.image);

// Adds one pint of a flavor to the cart, the same way the order page does.
const PINT_PRICE = 7.95;
function addPintToCart(flavorName) {
  let cart = [];
  try {
    cart = JSON.parse(localStorage.getItem('riverCityCart') || '[]');
  } catch {
    cart = [];
  }
  const cartId = `take-home:Pint:${flavorName}`;
  const existing = cart.find((item) => item.cartId === cartId);
  const next = existing
    ? cart.map((item) => (item.cartId === cartId ? { ...item, quantity: item.quantity + 1 } : item))
    : [
        ...cart,
        {
          id: 'take-home',
          name: 'Prepacked',
          description: 'Choose your size and favorite flavor for a freezer-ready prepacked order.',
          cartId,
          price: PINT_PRICE,
          flavor: flavorName,
          size: 'Pint',
          quantity: 1
        }
      ];
  localStorage.setItem('riverCityCart', JSON.stringify(next));
  window.dispatchEvent(new Event('river-city-cart-updated'));
}

// A flavor tile: clicking it puts a pint in the cart and opens the cart.
function FlavorTile({ flavor, className, openCart, price }) {
  const soldOut = isOutOfStockFlavor(flavor.name);
  const add = (event) => {
    if (soldOut) return;
    event.preventDefault();
    addPintToCart(flavor.name);
    if (openCart) openCart();
  };
  const href = `/order?filter=Prepackaged`;
  return (
    <div className={`jh-product ${className}`} role="listitem">
      <a className={`jh-product-tile ${flavor.tileClass || ''}`} href={href} onClick={add} aria-label={soldOut ? `${flavor.name} (${flavorUnavailableReason(flavor.name).toLowerCase()})` : `Add a pint of ${flavor.name} to your cart`}>
        <img loading="lazy" decoding="async" src={flavor.image} alt="" />
        <span className="jh-plus" aria-hidden="true">+</span>
      </a>
      <h3>
        <a href={href} onClick={add}>
          {flavor.name}
        </a>
      </h3>
      <p>{flavor.copy}</p>
      {price ? <span className="jh-price">{price}</span> : null}
    </div>
  );
}

const occasionProducts = [
  {
    title: 'Ice Cream',
    copy: 'Packed by the pint, quart, or half gallon.',
    price: 'From $7.95',
    image: pintPhoto,
    href: prepackagedHref
  },
  {
    title: 'Ice Cream Cakes',
    copy: 'Layered, decorated, and written on.',
    price: 'From $28.95',
    image: cakePhoto,
    href: '/order?filter=Cakes'
  },
  {
    title: 'Party in a Box',
    copy: 'Gallons, sauces, and toppings for a crowd.',
    price: 'From $45.00',
    image: partyPhoto,
    href: '/order?filter=Party%20Boxes'
  },
  {
    title: 'Ice Cream Sandwiches',
    copy: 'A six-pack of handhelds for the freezer.',
    price: '$12.95',
    image: sandwichPhoto,
    photo: true,
    href: '/order?filter=Ice%20Cream%20Sandwiches'
  },
  {
    title: 'Waffle Cones',
    copy: 'Baked in-house in packs of 6, plain or chocolate-dipped.',
    price: 'From $12',
    image: waffleConesPhoto,
    photo: true,
    href: '/order?filter=Cones%20and%20Toppings'
  }
];

const flavorHighlights = [
  { name: 'Vanilla Sweet Cream', copy: 'The one everything else is measured against.', image: sweetCreamScoop, tone: 'paper' },
  { name: 'Salted Caramel', copy: 'Buttery caramel with a pinch of salt.', image: saltedCaramelScoop, tone: 'sand' },
  { name: 'Cookies and Cream', copy: 'Loaded with cookie pieces. Also gluten-free or vegan.', image: cookiesCreamScoop, tone: 'mist' },
  { name: 'Mint Chocolate Chip', copy: 'Cool mint and chocolate chips.', image: mintChipScoop, tone: 'mint' },
  { name: 'Strawberry', copy: 'Sweet, bright, and full of berries.', image: strawberryScoop, tone: 'blush' },
  { name: 'Cotton Candy', copy: 'The fair-day favorite, in a pint.', image: cottonCandyScoop, tone: 'mist' },
  { name: 'Pistachio', copy: 'Nutty, toasty, and smooth.', image: pistachioScoop, tone: 'mint' },
  { name: 'Moose Tracks', copy: 'Fudge ribbons and peanut butter cups.', image: mooseTracksScoop, tone: 'sand' }
];

const exploreSections = [
  {
    id: 'explore-flavors',
    label: 'Flavors',
    title: 'Classics, bakery favorites, and a few surprises',
    copy: 'From sweet cream vanilla to maple candied bacon, every flavor is available by the pint, quart, or half gallon.',
    image: flavorsPhoto,
    ctaHref: prepackagedHref,
    ctaLabel: 'Shop Flavors',
    secondaryHref: '/scoop-shops',
    secondaryLabel: 'Visit the Shop'
  },
  {
    id: 'explore-bundles',
    label: 'Bundles',
    title: 'Dessert for a crowd in one order',
    copy: 'Party boxes, sandwich packs, and cakes make family nights, office treats, and birthdays easy.',
    image: bundlesPhoto,
    ctaHref: '/order?filter=Bundles',
    ctaLabel: 'Browse Bundles',
    secondaryHref: '/order?filter=Party%20Boxes',
    secondaryLabel: 'Party Boxes'
  },
  {
    id: 'explore-new-arrivals',
    label: 'New Arrivals',
    title: 'Something new in the dipping case',
    copy: 'We rotate flavors with the seasons. Grab the latest before they rotate out, or tick "Text me new flavors" at checkout to hear when new ones land.',
    image: newArrivalsPhoto,
    ctaHref: prepackagedHref,
    ctaLabel: 'See New Flavors',
    secondaryHref: '/scoop-shops',
    secondaryLabel: 'Visit the Shop'
  },
  {
    id: 'explore-gluten-free',
    label: 'Gluten Free',
    title: 'Gluten-free options, made to order',
    copy: 'Cookies and Cream is available gluten-free: tick the gluten-free box when you add it to your cart. Ask us about other gluten-free choices.',
    image: glutenFreePhoto,
    ctaHref: prepackagedHref,
    ctaLabel: 'Shop Gluten Free',
    secondaryHref: '/scoop-shops',
    secondaryLabel: 'Ask the Shop'
  },
  {
    id: 'explore-vegan',
    label: 'Vegan',
    title: 'Vegan ice cream, right alongside the classics',
    copy: 'Vanilla Sweet Cream, Chocolate, and Cookies and Cream can all be made vegan: tick "Make it vegan" when you add one to your cart.',
    image: veganPhoto,
    ctaHref: prepackagedHref,
    ctaLabel: 'Shop Vegan',
    secondaryHref: 'tel:+14062186410',
    secondaryLabel: 'Call (406) 218-6410'
  },
  {
    id: 'explore-online-exclusives',
    label: 'Online Exclusives',
    title: 'Order ahead and skip the line',
    copy: 'Order online for pickup or local delivery in Missoula, and get your order confirmation and pickup reminder by text.',
    image: exclusivesPhoto,
    ctaHref: '/order',
    ctaLabel: 'Start an Order',
    secondaryHref: '/scoop-shops',
    secondaryLabel: 'Hours & Location'
  }
];

const perks = [
  {
    title: 'Made in Missoula',
    copy: 'Every pint, cake, and party box comes out of our own creamery.',
    icon: (
      <path d="M6 30 L18 12 L24 21 L28 16 L36 30 Z M14 30 L18 24 L22 30" />
    )
  },
  {
    title: 'Pickup or local delivery',
    copy: 'Pick a time at checkout, then grab it at the shop or have it brought to you.',
    icon: (
      <path d="M4 12 H24 V26 H4 Z M24 17 H31 L36 22 V26 H24 M10 30 a3 3 0 1 0 0.1 0 M29 30 a3 3 0 1 0 0.1 0" />
    )
  },
  {
    title: 'Texts when it is ready',
    copy: 'Get your order confirmation and a reminder before pickup or delivery.',
    icon: (
      <path d="M8 8 H32 a3 3 0 0 1 3 3 V24 a3 3 0 0 1 -3 3 H18 L11 33 V27 H8 a3 3 0 0 1 -3 -3 V11 a3 3 0 0 1 3 -3 Z M12 15 H28 M12 20 H23" />
    )
  }
];

// A sideways-scrolling row. With autoPlay it moves one card at a time, loops back
// to the start after the last card, and pauses while the visitor hovers, focuses or
// touches it (and entirely for visitors who prefer reduced motion). Without
// autoPlay, each arrow hides once there is nothing further in its direction.
function Carousel({ label, autoPlay = false, interval = 3500, children }) {
  const trackRef = useRef(null);
  const pausedRef = useRef(false);
  const [edges, setEdges] = useState({ atStart: true, atEnd: false, progress: 0, share: 1 });

  const [stopped, setStopped] = useState(false);
  const { still } = useDisplay();
  const updateEdges = useCallback(() => {
    const track = trackRef.current;
    if (!track) {
      return;
    }
    const maxScroll = track.scrollWidth - track.clientWidth;
    setEdges({
      atStart: track.scrollLeft <= 4,
      atEnd: track.scrollLeft >= maxScroll - 4,
      progress: maxScroll > 0 ? Math.min(1, track.scrollLeft / maxScroll) : 0,
      share: track.scrollWidth > 0 ? Math.min(1, track.clientWidth / track.scrollWidth) : 1
    });
  }, []);

  const step = useCallback(() => {
    const track = trackRef.current;
    const card = track?.firstElementChild;
    if (!track || !card) {
      return 0;
    }
    const gap = parseFloat(getComputedStyle(track).columnGap) || 0;
    return card.getBoundingClientRect().width + gap;
  }, []);

  const scroll = useCallback(
    (direction, { loop = autoPlay } = {}) => {
      const track = trackRef.current;
      if (!track) {
        return;
      }
      const maxScroll = track.scrollWidth - track.clientWidth;
      if (loop && direction > 0 && track.scrollLeft >= maxScroll - 4) {
        track.scrollTo({ left: 0, behavior: 'smooth' });
      } else if (loop && direction < 0 && track.scrollLeft <= 4) {
        track.scrollTo({ left: maxScroll, behavior: 'smooth' });
      } else {
        const distance = autoPlay ? step() : track.clientWidth * 0.8;
        track.scrollBy({ left: direction * distance, behavior: 'smooth' });
      }
    },
    [autoPlay, step]
  );

  useEffect(() => {
    updateEdges();
    const track = trackRef.current;
    if (!track) {
      return undefined;
    }
    track.addEventListener('scroll', updateEdges, { passive: true });
    window.addEventListener('resize', updateEdges);
    return () => {
      track.removeEventListener('scroll', updateEdges);
      window.removeEventListener('resize', updateEdges);
    };
  }, [updateEdges]);

  useEffect(() => {
    if (!autoPlay || stopped || still || prefersStill()) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      if (!pausedRef.current && !document.hidden) {
        scroll(1, { loop: true });
      }
    }, interval);
    return () => window.clearInterval(timer);
  }, [autoPlay, interval, scroll, stopped, still]);

  const pause = () => {
    pausedRef.current = true;
  };
  const resume = () => {
    pausedRef.current = false;
  };

  const showPrev = autoPlay || !edges.atStart;
  const showNext = autoPlay || !edges.atEnd;

  return (
    <div
      className="jh-carousel"
      onMouseEnter={pause}
      onMouseLeave={resume}
      onFocus={pause}
      onBlur={resume}
      onTouchStart={pause}
      onTouchEnd={() => window.setTimeout(resume, 4000)}
    >
      {showPrev ? (
        <button type="button" className="jh-carousel-arrow jh-carousel-prev" aria-label={`Scroll ${label} left`} onClick={() => scroll(-1)}>
          ‹
        </button>
      ) : null}
      <div className="jh-carousel-track" ref={trackRef} role="list" aria-label={label}>
        {children}
      </div>
      {showNext ? (
        <button type="button" className="jh-carousel-arrow jh-carousel-next" aria-label={`Scroll ${label} right`} onClick={() => scroll(1)}>
          ›
        </button>
      ) : null}
      {autoPlay && !still && !prefersStill() ? (
        <button type="button" className="jh-carousel-pause" onClick={() => setStopped((value) => !value)}>
          {stopped ? 'Play' : 'Pause'}<span className="sr-only"> the moving {label.toLowerCase()}</span>
        </button>
      ) : null}
      {edges.share < 1 ? (
        <div className="jh-carousel-progress" aria-hidden="true">
          <span style={{ width: `${edges.share * 100}%`, left: `${edges.progress * (1 - edges.share) * 100}%` }} />
        </div>
      ) : null}
    </div>
  );
}

function HomeSalesSections({ openCart }) {
  return (
    <>
      <ScoopBand />
      <section className="jh-statement">
        <div className="section">
          <h2 className="jh-display"><MarkLast text="60+ flavors, all made here" /></h2>
          <p>Classics, bakery favorites, and seasonal surprises, packed by the pint, quart, or half gallon.</p>
          <a className="jh-button" href={prepackagedHref}>
            Explore the Flavors
          </a>
        </div>
      </section>

      <section className="jh-row" id="featured">
        <div className="section">
          <div className="jh-row-head">
            <h2 className="jh-display"><MarkLast text="Ice cream for every occasion" /></h2>
            <a className="jh-button" href="/order">
              Shop Now
            </a>
          </div>
          <Carousel label="Products">
            {occasionProducts.map((product) => (
              <div className="jh-product" role="listitem" key={product.title}>
                <a className={`jh-product-tile${product.photo ? ' jh-product-tile-photo' : ''}`} href={product.href} tabIndex={-1} aria-hidden="true">
                  <img loading="lazy" decoding="async" src={product.image} alt="" />
                  <span className="jh-plus" aria-hidden="true">+</span>
                </a>
                <h3>
                  <a href={product.href}>{product.title}</a>
                </h3>
                <p>{product.copy}</p>
                <span className="jh-price">{product.price}</span>
              </div>
            ))}
          </Carousel>
        </div>
      </section>

      <section className="jh-row jh-row-tinted">
        <div className="section">
          <div className="jh-row-head">
            <h2 className="jh-display"><MarkLast text="Crowd favorites" /></h2>
            <a className="jh-button" href={prepackagedHref}>
              Shop Favorites
            </a>
          </div>
          <Carousel label="Flavors" autoPlay>
            {flavorHighlights.map((flavor) => (
              <FlavorTile key={flavor.name} flavor={{ ...flavor, tileClass: `jh-tone-${flavor.tone}` }} className="jh-flavor" openCart={openCart} price="Pint $7.95" />
            ))}
          </Carousel>
        </div>
      </section>

      <section className="jh-row" id="pints">
        <div className="section">
          <div className="jh-row-head">
            <h2 className="jh-display"><MarkLast text="Take some home" /></h2>
            <a className="jh-button" href={prepackagedHref}>
              Shop All Flavors
            </a>
          </div>
          <Carousel label="Pints">
            {pintFlavors.map((flavor) => (
              <FlavorTile key={flavor.name} flavor={{ ...flavor, tileClass: 'jh-pint-tile' }} className="jh-pint" openCart={openCart} price="Pint $7.95" />
            ))}
          </Carousel>
        </div>
      </section>

      <div className="jh-explore">
        <div className="jh-explore-head section">
          <h2 className="jh-display"><MarkLast text="Explore" /></h2>
        </div>
        <div className="jh-explore-track">
      {exploreSections.map((section, index) => (
        <section
          key={section.id}
          className={`jh-split${index % 2 === 1 ? ' jh-split-reverse' : ''}`}
          id={section.id}
        >
          <a className="jh-split-media" href={section.ctaHref} tabIndex={-1} aria-hidden="true">
            <img loading="lazy" decoding="async" src={section.image} alt="" />
          </a>
          <div className="jh-split-copy">
            <span className="jh-eyebrow">{section.label}</span>
            <h2 className="jh-display"><MarkLast text={section.title} /></h2>
            <p>{section.copy}</p>
            <div className="jh-actions">
              <a className="jh-button" href={section.ctaHref}>
                {section.ctaLabel}
              </a>
              <a className="jh-text-link" href={section.secondaryHref}>
                {section.secondaryLabel}
              </a>
            </div>
          </div>
        </section>
      ))}
        </div>
      </div>

      <section className="jh-perks">
        <div className="section">
          <h2 className="jh-display"><MarkLast text="Fresh from the creamery to your freezer" /></h2>
          <div className="jh-perk-grid">
            {perks.map((perk) => (
              <div className="jh-perk" key={perk.title}>
                <svg viewBox="0 0 40 40" aria-hidden="true">
                  {perk.icon}
                </svg>
                <h3>{perk.title}</h3>
                <p>{perk.copy}</p>
              </div>
            ))}
          </div>
          <div className="jh-actions jh-actions-center">
            <a className="jh-button" href="/order">
              Start Order
            </a>
            <a className="jh-text-link" href={prepackagedHref}>
              Explore All Flavors
            </a>
          </div>
        </div>
      </section>
    </>
  );
}

export default HomeSalesSections;
