import React from 'react';
import { MarkLast } from './BrandBits';
import scoopCollage from '../assets/scoop_collage.jpg';
import holidayWreath from '../assets/holiday_wreath.jpg';
import newYearClock from '../assets/new_year_clock.jpg';
import valentineHeart from '../assets/valentine_heart.jpg';
import stPatricksShamrock from '../assets/st_patricks_shamrock.jpg';
import easterEgg from '../assets/easter_egg.jpg';
import mothersDayBouquet from '../assets/mothers_day_bouquet.jpg';
import memorialDayStar from '../assets/memorial_day_star.jpg';
import fathersDayTie from '../assets/fathers_day_tie.jpg';
import july4Flag from '../assets/july_4_flag.jpg';
import summerSun from '../assets/summer_sun.jpg';
import laborDayCone from '../assets/labor_day_cone.jpg';
import halloweenPail from '../assets/halloween_pail.jpg';
import thanksgivingTurkey from '../assets/thanksgiving_turkey.jpg';
import SiteHeader from './SiteHeader';
import { heroForDate } from './seasonal';
import { useSlot } from '../lib/siteAnalytics';

// Homepage hero versions. "standard" is the everyday hero; the others show on their
// dates each year (HERO_DATES in seasonal.js). To force one, set HERO_OVERRIDE to its
// name, such as 'valentine'; leave it null to follow the dates.
// The seasonal pictures are drawn in marketing/banners.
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
  },
  stPatricks: {
    image: stPatricksShamrock,
    imageAlt: 'Steel Barrel Creamery ice cream scoops arranged on a three-leaf shamrock',
    eyebrow: "St. Patrick's Day",
    title: "Lucky you, there's ice cream",
    copy: "Pints, party boxes, and custom ice cream cakes for your St. Patrick's Day get-together, ready for pickup or local delivery in Missoula.",
    primary: { href: '/order', label: 'Start Your Order' },
    secondary: { href: '/order?filter=Prepackaged', label: 'Pick a Pint' }
  },
  easter: {
    image: easterEgg,
    imageAlt: 'A decorated Easter egg striped with rows of Steel Barrel Creamery ice cream scoops',
    eyebrow: 'Easter',
    title: 'Bring dessert to Easter dinner',
    copy: 'Custom ice cream cakes, party boxes, and pints for the whole family, ready for pickup or local delivery in Missoula.',
    primary: { href: '/order?filter=Cakes', label: 'Build an Easter Cake' },
    secondary: { href: '/order?filter=Party%20Boxes', label: 'Get a Party Box' }
  },
  mothersDay: {
    image: mothersDayBouquet,
    imageAlt: 'A bouquet of paper flowers with Steel Barrel Creamery ice cream scoops for centers',
    eyebrow: "Mother's Day",
    title: 'Flowers are nice. Bring ice cream',
    copy: 'A custom ice cream cake with your own message, or pints of her favorite flavors, ready for pickup or local delivery in Missoula.',
    primary: { href: '/order?filter=Cakes', label: "Build Mom's Cake" },
    secondary: { href: '/order?filter=Prepackaged', label: 'Pick Her Favorite Pint' }
  },
  memorialDay: {
    image: memorialDayStar,
    imageAlt: 'Steel Barrel Creamery ice cream scoops arranged on a white star under red, white, and blue bunting',
    eyebrow: 'Memorial Day weekend',
    title: 'Remembering together',
    copy: 'However your family spends the day, we have pints, party boxes, and ice cream cakes to share, ready for pickup or local delivery in Missoula.',
    primary: { href: '/order', label: 'Start Your Order' },
    secondary: { href: '/order?filter=Party%20Boxes', label: 'Get a Party Box' }
  },
  fathersDay: {
    image: fathersDayTie,
    imageAlt: 'A striped necktie lined with Steel Barrel Creamery ice cream scoops, with two more in the shirt pocket',
    eyebrow: "Father's Day",
    title: 'Better than another tie',
    copy: 'A custom ice cream cake with your own message, or pints of his favorite flavors, ready for pickup or local delivery in Missoula.',
    primary: { href: '/order?filter=Cakes', label: "Build Dad's Cake" },
    secondary: { href: '/order?filter=Prepackaged', label: 'Pick His Favorite Pint' }
  },
  july4: {
    image: july4Flag,
    imageAlt: 'An American flag with stripes made of Steel Barrel Creamery ice cream scoops, with fireworks behind it',
    eyebrow: 'Fourth of July',
    title: 'Cool off before the fireworks',
    copy: 'Party boxes, ice cream cakes, and pints for the cookout, ready for pickup or local delivery in Missoula.',
    primary: { href: '/order?filter=Party%20Boxes', label: 'Get a Party Box' },
    secondary: { href: '/order?filter=Cakes', label: 'Build a Cake' }
  },
  summer: {
    image: summerSun,
    imageAlt: 'A smiling sun in sunglasses ringed with Steel Barrel Creamery ice cream scoops, over blue waves',
    eyebrow: 'Summer in Missoula',
    title: "It's ice cream weather",
    copy: 'Pints for the freezer, party boxes for the backyard, and custom cakes for summer birthdays, ready for pickup or local delivery in Missoula.',
    primary: { href: '/order', label: 'Start Your Order' },
    secondary: { href: '/scoop-shops', label: 'Hours & Location' }
  },
  laborDay: {
    image: laborDayCone,
    imageAlt: 'A waffle cone stacked with seven Steel Barrel Creamery scoops in front of a mountain sunset',
    eyebrow: 'Labor Day weekend',
    title: 'One more scoop of summer',
    copy: 'Party boxes, pints, and ice cream cakes for the long weekend, ready for pickup or local delivery in Missoula.',
    primary: { href: '/order?filter=Party%20Boxes', label: 'Get a Party Box' },
    secondary: { href: '/order?filter=Prepackaged', label: 'Pick a Pint' }
  },
  halloween: {
    image: halloweenPail,
    imageAlt: 'A jack-o-lantern pail piled with Steel Barrel Creamery ice cream scoops under a full moon',
    eyebrow: 'Halloween',
    title: 'Skip the tricks, get the treats',
    copy: 'Party boxes, custom ice cream cakes, and pints for spooky get-togethers, ready for pickup or local delivery in Missoula.',
    primary: { href: '/order?filter=Party%20Boxes', label: 'Get a Party Box' },
    secondary: { href: '/order?filter=Cakes', label: 'Build a Halloween Cake' }
  },
  thanksgiving: {
    image: thanksgivingTurkey,
    imageAlt: 'A turkey made of Steel Barrel Creamery ice cream scoops, with a scoop on each tail feather',
    eyebrow: 'Thanksgiving',
    title: 'Save room for ice cream',
    copy: 'Pints to go with the pie, and ice cream cakes and party boxes for a full table, ready for pickup or local delivery in Missoula.',
    primary: { href: '/order?filter=Prepackaged', label: 'Order for Thanksgiving' },
    secondary: { href: '/order?filter=Cakes', label: 'Build a Cake' }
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
