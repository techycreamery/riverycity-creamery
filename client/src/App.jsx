import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { readOrderEdit } from './components/orderEdit';
import { rememberCodeFromUrl } from './components/checkoutPerks';
import './App.css';
import './brand.css';
import './access.css';
import CookieNotice from './components/CookieNotice';
import DisplayOptions from './components/DisplayOptions';
import { openDisplayOptions } from './lib/displaySettings';
import HomePage from './components/HomePage';
import OrderPage from './components/OrderPage';
import CartDrawer from './components/CartDrawer';
import CartTotalBar from './components/CartTotalBar';
import CakeBuilderDrawer from './components/CakeBuilderDrawer';
import TakeHomeScoopsDrawer from './components/TakeHomeScoopsDrawer';
import IceCreamBoxDrawer from './components/IceCreamBoxDrawer';
import IceCreamSandwichesDrawer from './components/IceCreamSandwichesDrawer';
import DrinksFloatsDrawer from './components/DrinksFloatsDrawer';
import PartyBoxDrawer from './components/PartyBoxDrawer';
import OrderSupportChat from './components/OrderSupportChat';
import OfferBanner from './components/OfferBanner';
import { lazyPage } from './lib/lazyPage';
import { trackPageView, trackAddToCart, trackCheckout } from './lib/siteAnalytics';

// Pages other than home and order load on first visit; this also keeps Stripe
// (imported by checkout) off the other pages.
const AboutPage = lazyPage(() => import('./components/AboutPage'));
const PrivacyPolicyPage = lazyPage(() => import('./components/LegalPages').then((module) => ({ default: module.PrivacyPolicyPage })));
const CookiePolicyPage = lazyPage(() => import('./components/PolicyPages').then((module) => ({ default: module.CookiePolicyPage })));
const AccessibilityPage = lazyPage(() => import('./components/PolicyPages').then((module) => ({ default: module.AccessibilityPage })));
const TermsPage = lazyPage(() => import('./components/LegalPages').then((module) => ({ default: module.TermsPage })));
const ScoopShopsPage = lazyPage(() => import('./components/ScoopShopsPage'));
const CheckoutPage = lazyPage(() => import('./components/CheckoutPage'));
const OrderCompletePage = lazyPage(() => import('./components/OrderCompletePage'));
const CommunicationPreferences = lazyPage(() => import('./components/CommunicationPreferences'));
const LoginPage = lazyPage(() => import('./components/LoginPage'));
const SignupPage = lazyPage(() => import('./components/SignupPage'));
const AccountPage = lazyPage(() => import('./components/AccountPage'));
const OrderEditPage = lazyPage(() => import('./components/OrderEditPage'));
const AccountSignInPage = lazyPage(() => import('./components/AccountSignInPage'));
const AccountLinkPage = lazyPage(() => import('./components/AccountLinkPage'));
const ResetPasswordPage = lazyPage(() => import('./components/ResetPasswordPage'));
const RateOrderPage = lazyPage(() => import('./components/RateOrderPage'));
const AdminLoginPage = lazyPage(() => import('./components/AdminLoginPage'));
const AdminDashboardPage = lazyPage(() => import('./components/AdminDashboardPage'));
const NotFoundPage = lazyPage(() => import('./components/NotFoundPage'));
const PartyOrdersPage = lazyPage(() => import('./components/PartyOrdersPage'));
const LiveOrdersPage = lazyPage(() => import('./components/LiveOrdersPage'));
const AdminSetupPage = lazyPage(() => import('./components/AdminSetupPage'));
const PayPage = lazyPage(() => import('./components/PayPage'));
const SchedulePage = lazyPage(() => import('./components/SchedulePage'));
const SubscribePage = lazyPage(() => import('./components/SubscribePage'));

function readCartCount() {
  try {
    const cart = JSON.parse(localStorage.getItem('riverCityCart') || '[]');
    return cart.reduce((sum, item) => sum + item.quantity, 0);
  } catch {
    return 0;
  }
}

function readCart() {
  try {
    return JSON.parse(localStorage.getItem('riverCityCart') || '[]');
  } catch {
    return [];
  }
}

// Adds a product to the stored cart, or replaces the item being edited. An item
// with the same cartId (same options) is merged by adding quantities.
function addToStoredCart(product, cartId, editingItem) {
  const cart = readCart();
  const base = editingItem ? cart.filter((item) => item.cartId !== editingItem.cartId) : cart;
  const quantity = editingItem ? editingItem.quantity : 1;
  const existing = base.find((item) => item.cartId === cartId);
  const nextCart = existing
    ? base.map((item) => (item.cartId === cartId ? { ...item, quantity: item.quantity + quantity } : item))
    : [...base, { ...product, cartId, quantity }];

  localStorage.setItem('riverCityCart', JSON.stringify(nextCart));
  window.dispatchEvent(new Event('river-city-cart-updated'));
}

function cakeCartId(cakeProduct) {
  return `${cakeProduct.id}:${cakeProduct.cakeBuild.shape}:${cakeProduct.size}:${cakeProduct.cakeBuild.topLayer}:${cakeProduct.cakeBuild.middle}:${(cakeProduct.cakeBuild.additionalMiddleLayers || []).join('|')}:${cakeProduct.cakeBuild.bottomLayer}:${(cakeProduct.cakeBuild.sauces || []).join('|')}:${cakeProduct.cakeBuild.message}`;
}

function scoopsCartId(scoopsProduct) {
  const scoopConfig = scoopsProduct.customizations?.takeHomeScoops || {};
  return `${scoopsProduct.id}:${scoopConfig.scoopSize}:${scoopConfig.vessel}:${(scoopConfig.flavors || []).join('|')}:${(scoopConfig.sauces || []).join('|')}:${(scoopConfig.toppings || []).join('|')}:${scoopConfig.espressoShots || 0}:${scoopConfig.glutenFreeCookiesAndCream ? 'gluten-free' : 'standard'}`;
}

function boxCartId(boxProduct) {
  const boxConfig = boxProduct.customizations?.iceCreamBox || {};
  return `${boxProduct.id}:${boxConfig.boxType}:${boxConfig.flavor}:${boxConfig.topping}:${boxConfig.note || ''}`;
}

function sandwichesCartId(sandwichesProduct) {
  const sandwichConfig = sandwichesProduct.customizations?.iceCreamSandwiches || {};
  return `${sandwichesProduct.id}:${sandwichConfig.flavor}`;
}

function drinksFloatsCartId(drinksFloatsProduct) {
  const config = drinksFloatsProduct.customizations?.drinksFloats || {};
  return `${drinksFloatsProduct.id}:${config.category}:${config.option}`;
}

function partyBoxCartId(partyBoxProduct) {
  const config = partyBoxProduct.customizations?.partyBox || {};
  return `${partyBoxProduct.id}:${config.size}:${(config.flavors || []).join('|')}:${(config.sauces || []).join('|')}:${(config.toppings || []).join('|')}:${config.note || ''}`;
}

// Each page's browser-tab title (also what Google Analytics reports pages by).
const SITE_NAME = 'Steel Barrel Creamery';
const PAGE_TITLES = {
  '/order': 'Order',
  '/checkout': 'Checkout',
  '/communication-preferences': 'Email & text preferences',
  '/live-orders': 'Live orders',
  '/party-orders': 'Party orders',
  '/scoop-shops': 'Scoop shops',
  '/privacy': 'Privacy policy',
  '/privacy-policy': 'Privacy policy',
  '/cookies': 'Cookie policy',
  '/cookie-policy': 'Cookie policy',
  '/accessibility': 'Accessibility',
  '/terms': 'Terms & conditions',
  '/terms-and-conditions': 'Terms & conditions',
  '/about': 'About us',
  '/login': 'Sign in',
  '/rate': 'Rate your order',
  '/reset-password': 'Reset password',
  '/signup': 'Sign up',
  '/account': 'My account',
  '/account/edit': 'Change your order',
  '/account/link': 'Link my account',
  '/account/signin': 'Sign in',
  '/admin/login': 'Back office sign in',
  '/admin': 'Back office',
  '/admin/setup': 'Back office setup',
};
// null: the page sets its own title (order complete).
function pageTitle(pathname) {
  if (pathname === '/order-complete') return null;
  const name = PAGE_TITLES[pathname]
    || (pathname.startsWith('/pay/') && 'Pay for your order')
    || (pathname.startsWith('/subscribe/') && 'Subscribe')
    || (pathname.startsWith('/schedule/') && 'Your delivery schedule')
    || (pathname !== '/' && 'Page not found')
    || '';
  return name ? `${name} · ${SITE_NAME}` : SITE_NAME;
}

function App() {
  const [pathname, setPathname] = useState(() => window.location.pathname.replace(/\/+$/, '') || '/');
  const [completedOrder, setCompletedOrder] = useState(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [cakeBuilderOpen, setCakeBuilderOpen] = useState(false);
  const [scoopsDrawerOpen, setScoopsDrawerOpen] = useState(false);
  const [boxDrawerOpen, setBoxDrawerOpen] = useState(false);
  const [sandwichesDrawerOpen, setSandwichesDrawerOpen] = useState(false);
  const [drinksFloatsDrawerOpen, setDrinksFloatsDrawerOpen] = useState(false);
  const [partyBoxDrawerOpen, setPartyBoxDrawerOpen] = useState(false);
  const [initialCakeShape, setInitialCakeShape] = useState('Round Cake');
  const [editingCake, setEditingCake] = useState(null);
  const [editingScoops, setEditingScoops] = useState(null);
  const [prefilledScoops, setPrefilledScoops] = useState(null);
  const [editingBox, setEditingBox] = useState(null);
  const [editingSandwiches, setEditingSandwiches] = useState(null);
  const [editingDrinksFloats, setEditingDrinksFloats] = useState(null);
  const [editingPartyBox, setEditingPartyBox] = useState(null);
  const [cartCount, setCartCount] = useState(() => readCartCount());

  // "Use code" from the account page: /order?code=ABC, applied at checkout.
  useEffect(() => {
    rememberCodeFromUrl();
  }, [pathname]);

  // Traffic (Reports → Traffic): a page view on each page, and checkout started.
  useEffect(() => {
    const title = pageTitle(pathname);
    if (title) document.title = title;
    trackPageView();
    if (pathname === '/checkout' && !readOrderEdit()) {
      const cart = readCart();
      trackCheckout(cart.reduce((sum, item) => sum + Number(item.price || 0) * Number(item.quantity || 1), 0));
    }
  }, [pathname]);

  // Something added to the cart (however it was added): compare with the cart before.
  useEffect(() => {
    let before = readCart();
    const onCartChange = () => {
      const after = readCart();
      const quantityBefore = new Map(before.map((item) => [item.cartId, Number(item.quantity || 0)]));
      const added = after.find((item) => Number(item.quantity || 0) > (quantityBefore.get(item.cartId) || 0));
      if (added && after.reduce((sum, item) => sum + Number(item.quantity || 0), 0) > before.reduce((sum, item) => sum + Number(item.quantity || 0), 0)) trackAddToCart(added);
      before = after;
    };
    window.addEventListener('river-city-cart-updated', onCartChange);
    return () => window.removeEventListener('river-city-cart-updated', onCartChange);
  }, []);

  useEffect(() => {
    const syncPath = () => {
      setCompletedOrder(null);
      setPathname(window.location.pathname.replace(/\/+$/, '') || '/');
    };
    window.addEventListener('popstate', syncPath);
    return () => window.removeEventListener('popstate', syncPath);
  }, []);

  const showOrderComplete = (order) => {
    setCompletedOrder(order);
    setCartOpen(false);
    setCartCount(0);
    // Replace the paid checkout entry so Back does not reopen its payment form.
    window.history.replaceState(null, '', `/order-complete?order=${encodeURIComponent(order._id)}`);
    setPathname('/order-complete');
    window.scrollTo(0, 0);
  };

  useEffect(() => {
    const syncCartCount = () => setCartCount(readCartCount());

    window.addEventListener('storage', syncCartCount);
    window.addEventListener('river-city-cart-updated', syncCartCount);

    return () => {
      window.removeEventListener('storage', syncCartCount);
      window.removeEventListener('river-city-cart-updated', syncCartCount);
    };
  }, []);

  useEffect(() => {
    const drawerOpen = cartOpen || cakeBuilderOpen || scoopsDrawerOpen || boxDrawerOpen || sandwichesDrawerOpen || drinksFloatsDrawerOpen || partyBoxDrawerOpen;
    const previousOverflow = document.body.style.overflow;

    if (drawerOpen) {
      document.body.style.overflow = 'hidden';
    }

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [boxDrawerOpen, cakeBuilderOpen, cartOpen, drinksFloatsDrawerOpen, partyBoxDrawerOpen, scoopsDrawerOpen, sandwichesDrawerOpen]);

  // Closes every drawer and the cart, and forgets any item being edited.
  const closeAll = () => {
    setCartOpen(false);
    setCakeBuilderOpen(false);
    setScoopsDrawerOpen(false);
    setBoxDrawerOpen(false);
    setSandwichesDrawerOpen(false);
    setDrinksFloatsDrawerOpen(false);
    setPartyBoxDrawerOpen(false);
    setEditingCake(null);
    setEditingScoops(null);
    setPrefilledScoops(null);
    setEditingBox(null);
    setEditingSandwiches(null);
    setEditingDrinksFloats(null);
    setEditingPartyBox(null);
  };

  // Adding an item no longer pops the cart open (it got in the way when adding
  // several things). The cart total bar flashes instead. Edits started from the
  // cart go back to the cart.
  const [addedFlash, setAddedFlash] = useState(0);
  const flashAdded = () => {
    setCartCount(readCartCount());
    setAddedFlash(Date.now());
  };
  const showCartAfterAdd = (wasEditing = false) => {
    if (wasEditing) {
      setCartOpen(true);
      setCartCount(readCartCount());
      return;
    }
    flashAdded();
  };

  const addCakeToCart = (cakeProduct) => {
    const wasEditing = Boolean(editingCake);
    addToStoredCart(cakeProduct, cakeCartId(cakeProduct), editingCake);
    setEditingCake(null);
    setCakeBuilderOpen(false);
    showCartAfterAdd(wasEditing);
  };

  const addScoopsToCart = (scoopsProduct) => {
    const wasEditing = Boolean(editingScoops);
    addToStoredCart(scoopsProduct, scoopsCartId(scoopsProduct), editingScoops);
    setEditingScoops(null);
    setPrefilledScoops(null);
    setScoopsDrawerOpen(false);
    showCartAfterAdd(wasEditing);
  };

  const addBoxToCart = (boxProduct) => {
    const wasEditing = Boolean(editingBox);
    addToStoredCart(boxProduct, boxCartId(boxProduct), editingBox);
    setEditingBox(null);
    setBoxDrawerOpen(false);
    showCartAfterAdd(wasEditing);
  };

  const addSandwichesToCart = (sandwichesProduct) => {
    const wasEditing = Boolean(editingSandwiches);
    addToStoredCart(sandwichesProduct, sandwichesCartId(sandwichesProduct), editingSandwiches);
    setEditingSandwiches(null);
    setSandwichesDrawerOpen(false);
    showCartAfterAdd(wasEditing);
  };

  const addDrinksFloatsToCart = (drinksFloatsProduct) => {
    const wasEditing = Boolean(editingDrinksFloats);
    addToStoredCart(drinksFloatsProduct, drinksFloatsCartId(drinksFloatsProduct), editingDrinksFloats);
    setEditingDrinksFloats(null);
    setDrinksFloatsDrawerOpen(false);
    showCartAfterAdd(wasEditing);
  };

  const addPartyBoxToCart = (partyBoxProduct) => {
    const wasEditing = Boolean(editingPartyBox);
    addToStoredCart(partyBoxProduct, partyBoxCartId(partyBoxProduct), editingPartyBox);
    setEditingPartyBox(null);
    setPartyBoxDrawerOpen(false);
    showCartAfterAdd(wasEditing);
  };

  const sharedPageProps = useMemo(
    () => ({
      openCart: () => {
        closeAll();
        setCartOpen(true);
      },
      onItemAdded: flashAdded,
      openCakeBuilder: (shape = 'Round Cake') => {
        closeAll();
        setInitialCakeShape(shape);
        setCakeBuilderOpen(true);
      },
      openTakeHomeScoopsBuilder: (presetScoops = null) => {
        closeAll();
        setPrefilledScoops(presetScoops);
        setScoopsDrawerOpen(true);
      },
      openIceCreamSandwichesBuilder: () => {
        closeAll();
        setSandwichesDrawerOpen(true);
      },
      openDrinksFloatsBuilder: () => {
        closeAll();
        setDrinksFloatsDrawerOpen(true);
      },
      openPartyBoxBuilder: () => {
        closeAll();
        setPartyBoxDrawerOpen(true);
      },
      cartCount
    }),
    [cartCount]
  );

  let page = <NotFoundPage {...sharedPageProps} />;

  if (pathname === '/') {
    page = <HomePage {...sharedPageProps} />;
  } else if (pathname === '/order') {
    page = <OrderPage {...sharedPageProps} />;
  } else if (pathname === '/checkout') {
    // While a placed order is being changed, the cart's items belong to that order.
    page = readOrderEdit() ? <OrderEditPage {...sharedPageProps} /> : <CheckoutPage onOrderComplete={showOrderComplete} />;
  } else if (pathname === '/communication-preferences') {
    page = <div className="account-hero"><div className="section"><CommunicationPreferences standalone /></div></div>;
  } else if (pathname === '/live-orders') {
    page = <LiveOrdersPage />;
  } else if (pathname === '/party-orders') {
    page = <PartyOrdersPage />;
  } else if (pathname === '/order-complete') {
    page = <OrderCompletePage order={completedOrder} />;
  } else if (pathname === '/scoop-shops') {
    page = <ScoopShopsPage {...sharedPageProps} />;
  } else if (pathname === '/privacy' || pathname === '/privacy-policy') {
    page = <PrivacyPolicyPage {...sharedPageProps} />;
  } else if (pathname === '/cookies' || pathname === '/cookie-policy') {
    page = <CookiePolicyPage {...sharedPageProps} />;
  } else if (pathname === '/accessibility') {
    page = <AccessibilityPage {...sharedPageProps} />;
  } else if (pathname === '/terms' || pathname === '/terms-and-conditions') {
    page = <TermsPage {...sharedPageProps} />;
  } else if (pathname === '/about') {
    page = <AboutPage {...sharedPageProps} />;
  } else if (pathname === '/login') {
    page = <LoginPage {...sharedPageProps} />;
  } else if (pathname === '/rate') {
    page = <RateOrderPage {...sharedPageProps} />;
  } else if (pathname === '/reset-password') {
    page = <ResetPasswordPage {...sharedPageProps} />;
  } else if (pathname === '/signup') {
    page = <SignupPage {...sharedPageProps} />;
  } else if (pathname === '/account') {
    page = <AccountPage {...sharedPageProps} />;
  } else if (pathname === '/account/edit') {
    page = <OrderEditPage {...sharedPageProps} />;
  } else if (pathname === '/account/link') {
    page = <AccountLinkPage {...sharedPageProps} />;
  } else if (pathname === '/account/signin') {
    page = <AccountSignInPage {...sharedPageProps} />;
  } else if (pathname === '/admin/login') {
    page = <AdminLoginPage />;
  } else if (pathname === '/admin') {
    page = <AdminDashboardPage />;
  } else if (pathname === '/admin/setup') {
    page = <AdminSetupPage />;
  } else if (pathname.startsWith('/pay/')) {
    page = <PayPage {...sharedPageProps} token={decodeURIComponent(pathname.slice(5))} />;
  } else if (pathname.startsWith('/subscribe/')) {
    page = <SubscribePage {...sharedPageProps} token={decodeURIComponent(pathname.slice(11))} />;
  } else if (pathname.startsWith('/schedule/')) {
    page = <SchedulePage {...sharedPageProps} token={decodeURIComponent(pathname.slice(10))} />;
  }

  const customerPage = !/^\/(admin|staff|live-orders|party-orders)(\/|$)/.test(pathname);
  const anyDrawerOpen = cartOpen || cakeBuilderOpen || scoopsDrawerOpen || boxDrawerOpen || sandwichesDrawerOpen || drinksFloatsDrawerOpen || partyBoxDrawerOpen;
  // Past the menu, to the page's heading.
  const skipToContent = () => {
    const heading = document.querySelector('main h1');
    if (!heading) return;
    heading.tabIndex = -1;
    heading.focus();
  };

  return (
    <div className="site-shell">
      {customerPage ? (
        <div className="skip-links">
          <button type="button" onClick={skipToContent}>Skip to main content</button>
          <button type="button" onClick={openDisplayOptions}>Accessibility options</button>
        </div>
      ) : null}
      {customerPage ? <CookieNotice hidden={anyDrawerOpen} /> : null}
      <OfferBanner pathname={pathname} />
      {customerPage ? (
        <main>
          <Suspense fallback={<div className="section page-loading" aria-busy="true" />}>{page}</Suspense>
        </main>
      ) : (
        <Suspense fallback={<main className="section page-loading" aria-busy="true" />}>{page}</Suspense>
      )}
      {customerPage ? <DisplayOptions /> : null}
      {cartOpen || cakeBuilderOpen || scoopsDrawerOpen || boxDrawerOpen || sandwichesDrawerOpen || drinksFloatsDrawerOpen || partyBoxDrawerOpen ? (
        <button
          type="button"
          className="cart-backdrop"
          onClick={closeAll}
          aria-label="Close cart and drawers"
        />
      ) : null}
      <CakeBuilderDrawer
        open={cakeBuilderOpen}
        withCart={cartOpen}
        onClose={() => {
          setEditingCake(null);
          setCakeBuilderOpen(false);
        }}
        onAddCake={addCakeToCart}
        initialShape={initialCakeShape}
        initialCake={editingCake}
      />
      <TakeHomeScoopsDrawer
        open={scoopsDrawerOpen}
        withCart={cartOpen}
        onClose={() => {
          setEditingScoops(null);
          setPrefilledScoops(null);
          setScoopsDrawerOpen(false);
        }}
        onAddScoops={addScoopsToCart}
        initialScoops={editingScoops || prefilledScoops}
      />
      <IceCreamBoxDrawer
        open={boxDrawerOpen}
        withCart={cartOpen}
        onClose={() => {
          setEditingBox(null);
          setBoxDrawerOpen(false);
        }}
        onAddBox={addBoxToCart}
        initialBox={editingBox}
      />
      <IceCreamSandwichesDrawer
        open={sandwichesDrawerOpen}
        withCart={cartOpen}
        onClose={() => {
          setEditingSandwiches(null);
          setSandwichesDrawerOpen(false);
        }}
        onAddSandwiches={addSandwichesToCart}
        initialSandwiches={editingSandwiches}
      />
      <DrinksFloatsDrawer
        open={drinksFloatsDrawerOpen}
        withCart={cartOpen}
        onClose={() => {
          setEditingDrinksFloats(null);
          setDrinksFloatsDrawerOpen(false);
        }}
        onAddDrinksFloats={addDrinksFloatsToCart}
        initialItem={editingDrinksFloats}
      />
      <PartyBoxDrawer
        open={partyBoxDrawerOpen}
        withCart={cartOpen}
        onClose={() => {
          setEditingPartyBox(null);
          setPartyBoxDrawerOpen(false);
        }}
        onAddPartyBox={addPartyBoxToCart}
        initialPartyBox={editingPartyBox}
      />
      {!cartOpen && !['/checkout', '/order-complete', '/party-orders', '/live-orders'].includes(pathname) && !pathname.startsWith('/admin') && !pathname.startsWith('/staff') ? (
        <CartTotalBar
          flashKey={addedFlash}
          hidden={cakeBuilderOpen || scoopsDrawerOpen || boxDrawerOpen || sandwichesDrawerOpen || drinksFloatsDrawerOpen || partyBoxDrawerOpen}
          onOpen={() => {
            closeAll();
            setCartOpen(true);
          }}
        />
      ) : null}
      {/* Customer help chat: not on the back office or other staff pages. */}
      {!pathname.startsWith('/admin') && !pathname.startsWith('/staff') && !['/live-orders', '/party-orders'].includes(pathname) ? (
        <OrderSupportChat hidden={cartOpen || cakeBuilderOpen || scoopsDrawerOpen || boxDrawerOpen || sandwichesDrawerOpen || drinksFloatsDrawerOpen || partyBoxDrawerOpen} />
      ) : null}
      <CartDrawer
        open={cartOpen}
        withCakeBuilder={cakeBuilderOpen || scoopsDrawerOpen || boxDrawerOpen || sandwichesDrawerOpen || drinksFloatsDrawerOpen || partyBoxDrawerOpen}
        onClose={() => setCartOpen(false)}
        onEditItem={(item) => {
          if (item.id === 'ice-cream-cake') {
            setEditingCake(item);
            setEditingScoops(null);
            setEditingBox(null);
            setScoopsDrawerOpen(false);
            setBoxDrawerOpen(false);
            setInitialCakeShape(item.cakeBuild?.shape || 'Round Cake');
            setCartOpen(false);
            setCakeBuilderOpen(true);
            return;
          }

          if (item.id === 'take-home-scoops') {
            setEditingScoops(item);
            setPrefilledScoops(null);
            setEditingCake(null);
            setEditingBox(null);
            setCakeBuilderOpen(false);
            setBoxDrawerOpen(false);
            setCartOpen(false);
            setScoopsDrawerOpen(true);
            return;
          }

          if (item.id === 'ice-cream-sandwiches') {
            setEditingSandwiches(item);
            setEditingCake(null);
            setEditingScoops(null);
            setEditingBox(null);
            setCakeBuilderOpen(false);
            setScoopsDrawerOpen(false);
            setBoxDrawerOpen(false);
            setCartOpen(false);
            setSandwichesDrawerOpen(true);
            return;
          }

          if (item.id === 'ice-cream-boxes') {
            setEditingBox(item);
            setEditingCake(null);
            setEditingScoops(null);
            setEditingSandwiches(null);
            setEditingDrinksFloats(null);
            setEditingPartyBox(null);
            setCakeBuilderOpen(false);
            setScoopsDrawerOpen(false);
            setDrinksFloatsDrawerOpen(false);
            setPartyBoxDrawerOpen(false);
            setCartOpen(false);
            setBoxDrawerOpen(true);
            return;
          }

          if (item.id === 'drinks-floats') {
            setEditingDrinksFloats(item);
            setEditingCake(null);
            setEditingScoops(null);
            setPrefilledScoops(null);
            setEditingBox(null);
            setEditingSandwiches(null);
            setCakeBuilderOpen(false);
            setScoopsDrawerOpen(false);
            setBoxDrawerOpen(false);
            setSandwichesDrawerOpen(false);
            setPartyBoxDrawerOpen(false);
            setCartOpen(false);
            setDrinksFloatsDrawerOpen(true);
            return;
          }

          if (item.id === 'party-box') {
            setEditingPartyBox(item);
            setEditingCake(null);
            setEditingScoops(null);
            setPrefilledScoops(null);
            setEditingBox(null);
            setEditingSandwiches(null);
            setEditingDrinksFloats(null);
            setCakeBuilderOpen(false);
            setScoopsDrawerOpen(false);
            setBoxDrawerOpen(false);
            setSandwichesDrawerOpen(false);
            setDrinksFloatsDrawerOpen(false);
            setCartOpen(false);
            setPartyBoxDrawerOpen(true);
          }
        }}
      />
    </div>
  );
}

export default App;
