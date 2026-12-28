import React from 'react';
import { MarkLast } from './BrandBits';

// The home page's big banner: a picture with a card of words over its edge.
// Also drawn as the preview in the back office (Website → Banners).
function HeroBanner({ hero, waiting = false }) {
  return (
    <div className={`jh-hero${waiting ? ' is-waiting' : ''}`}>
      <div className="jh-hero-media">
        {hero.image ? <img className="jh-hero-video" src={hero.image} alt={hero.imageAlt || ''} fetchpriority="high" decoding="async" /> : null}
      </div>

      <div className="jh-hero-card">
        {hero.eyebrow ? <span className="jh-eyebrow">{hero.eyebrow}</span> : null}
        <h1 className="jh-display"><MarkLast text={hero.title} tone="rose" /></h1>
        {hero.copy ? <p>{hero.copy}</p> : null}
        <div className="jh-actions">
          <a className="jh-button" href={hero.primary.href}>
            {hero.primary.label}
          </a>
          {hero.secondary?.label ? (
            <a className="jh-text-link" href={hero.secondary.href}>
              {hero.secondary.label}
            </a>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default HeroBanner;
