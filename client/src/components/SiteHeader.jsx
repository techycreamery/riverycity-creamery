import React, { useEffect, useState } from 'react';
import cartIcon from '../assets/cart_icon.png';
import textLogo from '../assets/steel-barrel-wordmark.svg';
import pailLogo from '../assets/steel-barrel-logo.svg';
import PrimaryNav from './PrimaryNav';
import { openDisplayOptions } from '../lib/displaySettings';

function SiteHeader({
  openCart,
  cartCount = 0,
  brandHref = '/',
  exploreHref,
  secondaryLink,
  secondaryAction
}) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    if (!mobileMenuOpen) {
      return undefined;
    }

    const handleResize = () => {
      if (window.innerWidth > 900) {
        setMobileMenuOpen(false);
      }
    };

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [mobileMenuOpen]);

  useEffect(() => {
    if (!mobileMenuOpen) {
      return undefined;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [mobileMenuOpen]);

  const cartLabel = cartCount > 0 ? `Open cart, ${cartCount} item${cartCount === 1 ? '' : 's'}` : 'Open cart';
  const closeMobileMenu = () => setMobileMenuOpen(false);

  return (
    <div
      className={`topbar${mobileMenuOpen ? ' topbar-mobile-open' : ''}`}
      onKeyDown={(event) => { if (event.key === 'Escape') closeMobileMenu(); }}
    >
      <a className="brand" href={brandHref} aria-label="Steel Barrel Creamery home" onClick={closeMobileMenu}>
        <img className="brand-mark" src={pailLogo} alt="" aria-hidden="true" />
        <img className="brand-wordmark" src={textLogo} alt="Steel Barrel Creamery" />
      </a>

      <div className="topbar-desktop-nav">
        <PrimaryNav exploreHref={exploreHref} />
      </div>

      <nav className="nav nav-secondary topbar-desktop-actions" aria-label="Account and cart">
        {secondaryLink ? <a href={secondaryLink.href}>{secondaryLink.label}</a> : null}
        {secondaryAction ? (
          <button type="button" className="account-nav-button" onClick={secondaryAction.onClick}>
            {secondaryAction.label}
          </button>
        ) : null}
        <button type="button" className="access-nav-button" onClick={openDisplayOptions} aria-label="Accessibility options" title="Accessibility options">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="10.2" /><circle cx="12" cy="7.2" r="1.1" fill="currentColor" stroke="none" /><path d="M7.3 10.2c3 .8 6.4.8 9.4 0M12 10.9v3.2M12 14.1l-2.3 4.1M12 14.1l2.3 4.1" /></svg>
        </button>
        <button type="button" className="cart-nav-button" onClick={openCart} aria-label={cartLabel}>
          <img className="cart-nav-icon" src={cartIcon} alt="" aria-hidden="true" />
          {cartCount > 0 ? <span className="cart-count-badge">{cartCount}</span> : null}
        </button>
      </nav>

      <div className="topbar-mobile-actions">
        <button
          type="button"
          className="cart-nav-button"
          onClick={openCart}
          aria-label={cartLabel}
        >
          <img className="cart-nav-icon" src={cartIcon} alt="" aria-hidden="true" />
          {cartCount > 0 ? <span className="cart-count-badge">{cartCount}</span> : null}
        </button>
        <button
          type="button"
          className="mobile-menu-button"
          aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={mobileMenuOpen}
          onClick={() => setMobileMenuOpen((current) => !current)}
        >
          <span />
          <span />
          <span />
        </button>
      </div>

      <div className={`mobile-nav-panel${mobileMenuOpen ? ' mobile-nav-panel-open' : ''}`}>
        <PrimaryNav exploreHref={exploreHref} mobile onNavigate={closeMobileMenu} />
        <div className="mobile-nav-secondary">
          {secondaryLink ? (
            <a href={secondaryLink.href} onClick={closeMobileMenu}>
              {secondaryLink.label}
            </a>
          ) : null}
          {secondaryAction ? (
            <button type="button" className="account-nav-button" onClick={secondaryAction.onClick}>
              {secondaryAction.label}
            </button>
          ) : null}
          <button type="button" className="account-nav-button" onClick={() => { closeMobileMenu(); openDisplayOptions(); }}>
            Accessibility options
          </button>
        </div>
      </div>
    </div>
  );
}

export default SiteHeader;
