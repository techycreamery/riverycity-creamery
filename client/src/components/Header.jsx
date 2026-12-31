import React from 'react';
import HeroBanner from './HeroBanner';
import SiteHeader from './SiteHeader';
import { heroOn } from './homeBanners';
import { useSiteConfig, useSlot } from '../lib/siteAnalytics';

// The banner for today (homeBanners.js and bannerDates.js, with staff's changes from
// the back office). A/B tests (Website → A/B tests) can change its words and picture.
function TodaysBanner({ base, waiting }) {
  const eyebrow = useSlot('home.eyebrow', base.eyebrow);
  const title = useSlot('home.headline', base.title);
  const copy = useSlot('home.copy', base.copy);
  const button = useSlot('home.button', base.primary.label);
  const image = useSlot('home.image', base.image);
  return <HeroBanner waiting={waiting} hero={{ ...base, eyebrow, title, copy, image, primary: { ...base.primary, label: button } }} />;
}

function Header({ openCart, cartCount = 0 }) {
  // Staff's changes come with the site's settings. On a first visit the banner waits
  // a moment for them, so an old one doesn't flash up first.
  const { config, ready } = useSiteConfig();
  const base = heroOn(new Date(), config?.banners || []);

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
      {/* Keyed, so a changed banner starts fresh rather than mixing with the last. */}
      <TodaysBanner key={JSON.stringify(base)} base={base} waiting={!ready} />
    </header>
  );
}

export default Header;
