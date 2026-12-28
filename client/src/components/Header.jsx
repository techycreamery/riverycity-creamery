import React from 'react';
import { MarkLast } from './BrandBits';
import scoopCollage from '../assets/scoop_collage.jpg';
import holidayWreath from '../assets/holiday_wreath.jpg';
import newYearClock from '../assets/new_year_clock.jpg';
import valentineHeart from '../assets/valentine_heart.jpg';
import SiteHeader from './SiteHeader';
import { heroForDate } from './seasonal';
import { useSlot } from '../lib/siteAnalytics';

// Homepage hero versions. "standard" is the everyday hero; the others show on their
// dates each year (HERO_DATES in seasonal.js). To force one, set HERO_OVERRIDE to its
// name, such as 'valentine'; leave it null to follow the dates.
// (The old hero videos are kept in assets/ until a new one is made.)
const HERO_OVERRIDE = null;

const heroes = {
  standard: {
    image: scoopCollage,
    imageAlt: 'A collage of Steel Barrel Creamery ice cream scoops',
    eyebrow: 'Made in Missoula',
    title: 'Ice cream made here, ready to take home',
    copy: 'Pints, custom ice cream cakes, and party boxes, ordered online for pickup or local delivery.',
    primary: { href: '/order', label: 'Start Order' },
    secondary: { href: '/scoop-shops', label: 'Hours & Location' }
  },
  holiday: {
    image: holidayWreath,
    imageAlt: 'Steel Barrel Creamery ice cream scoops arranged in a holly wreath',
    eyebrow: 'Holiday orders are open',
    title: 'Make the holidays a little sweeter',
    copy: 'Ice cream cakes, party boxes, and pints for family gatherings and holiday parties, ready for pickup or local delivery in Missoula.',
    primary: { href: '/order?filter=Holiday', label: 'Order for the Holidays!' },
    secondary: { href: '/order?filter=Cakes', label: 'Build a Holiday Cake' }
  },
  newYear: {
    image: newYearClock,
    imageAlt: 'A clock at five minutes to midnight, with twelve Steel Barrel Creamery ice cream scoops for the hours',
    eyebrow: 'Happy New Year',
    title: 'Start the new year with a scoop',
    copy: 'Pints, party boxes, and custom ice cream cakes for ringing in the new year, ready for pickup or local delivery in Missoula.',
    primary: { href: '/order', label: 'Order for the New Year' },
    secondary: { href: '/order?filter=Party%20Boxes', label: 'Get a Party Box' }
  },
  valentine: {
    image: valentineHeart,
    imageAlt: 'Steel Barrel Creamery ice cream scoops arranged in a heart on a lace-edged valentine',
    eyebrow: "Valentine's Day",
    title: 'Say it with ice cream',
    copy: "Custom ice cream cakes with your own message, and pints of their favorite flavor, ready for pickup or local delivery in Missoula.",
    primary: { href: '/order?filter=Cakes', label: 'Build Their Cake' },
    secondary: { href: '/order?filter=Prepackaged', label: 'Pick Their Favorite Pint' }
  }
};

function Header({ openCart, cartCount = 0 }) {
  const base = heroes[HERO_OVERRIDE || heroForDate()];
  // A/B tests (Reports → A/B tests) can change these; otherwise the hero above shows.
  const eyebrow = useSlot('home.eyebrow', base.eyebrow);
  const title = useSlot('home.headline', base.title);
  const copy = useSlot('home.copy', base.copy);
  const button = useSlot('home.button', base.primary.label);
  const image = useSlot('home.image', base.image);
  const hero = { ...base, eyebrow, title, copy, image, primary: { ...base.primary, label: button } };

  return (
    <header className="jh-hero-wrap">
      <div className="section">
        <SiteHeader
          openCart={openCart}
          cartCount={cartCount}
          exploreHref="#explore-flavors"
          secondaryLink={{ href: '/login', label: 'Rewards' }}
        />
      </div>

      <div className="jh-hero">
        <div className="jh-hero-media">
          <img className="jh-hero-video" src={hero.image} alt={hero.imageAlt} fetchpriority="high" decoding="async" />
        </div>

        <div className="jh-hero-card">
          <span className="jh-eyebrow">{hero.eyebrow}</span>
          <h1 className="jh-display"><MarkLast text={hero.title} tone="rose" /></h1>
          <p>{hero.copy}</p>
          <div className="jh-actions">
            <a className="jh-button" href={hero.primary.href}>
              {hero.primary.label}
            </a>
            <a className="jh-text-link" href={hero.secondary.href}>
              {hero.secondary.label}
            </a>
          </div>
        </div>
      </div>
    </header>
  );
}

export default Header;
