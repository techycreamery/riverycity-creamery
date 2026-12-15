import iceCreamSandwichesImage from '../assets/ice_cream_sandwiches.jpg';
import waffleConesImage from '../assets/waffle_cones.jpg';
import React, { useEffect, useMemo, useRef, useState } from 'react';
// Generic Steel Barrel tub, for flavors without their own photo.
import ccImage from '../assets/containers/sweet_cream_vanilla.png';
import cookiesCreamImage from '../assets/cookes_cream_top.jpg';
import chocolateTopImage from '../assets/chocolate_top.jpg';
import strawberryHeartsImage from '../assets/strawberry_hearts.jpg';
import toastedMarshmallowImage from '../assets/toasted_marshmallow.jpg';
import rockyRoadImage from '../assets/rocky_road.jpg';
import candyCaneImage from '../assets/candy_cane.jpg';
import hollySprig from '../assets/illustrations/holly_sprig.svg';
import strawberryRhubarbImage from '../assets/strawberry_rhubarb.jpg';
import lemonTopImage from '../assets/lemon_top_1.jpg';
import coconutTopImage from '../assets/coconut_top.jpg';
import cottonCandyTopImage from '../assets/cotton_candy_top.jpg';
import mintChocolateHoverImage from '../assets/mint_chocolate_top.jpg';
import bubblegumImage from '../assets/bubblegum.jpg';
import applePieImage from '../assets/apple_pie.jpg';
import bananaCreamPieImage from '../assets/banana_cream_pie.jpg';
import butterscotchCremeBruleeImage from '../assets/butterscotch_creme_brulee.jpg';
import butterPecanImage from '../assets/butter_pecan.jpg';
import cardamomImage from '../assets/cardamom.jpg';
import carrotCakeImage from '../assets/carrot_cake.jpg';
import cherryImage from '../assets/cherry.jpg';
import cheeseCakeImage from '../assets/cheesecake.jpg';
import chocolateChocolatePotatoChipImage from '../assets/chocolate_chocolate_potato_chip.jpg';
import chocolateChipImage from '../assets/chocolate_chip.jpg';
import chocolateChipCookieDoughImage from '../assets/chocolate_chip_cookie_dough.jpg';
import chocolateGrahamCrackerPretzelImage from '../assets/chocolate_graham_cracker_pretzel.jpg';
import chocolateRaspberryImage from '../assets/chocolate_raspberry.jpg';
import coffeeImage from '../assets/coffee.jpg';
import creamsicleImage from '../assets/creamsicle.jpg';
import donutImage from '../assets/donut.jpg';
import dulceDeLecheImage from '../assets/dulce_de_leche.jpg';
import frenchVanillaImage from '../assets/french_vanilla.jpg';
import funfettiCakeImage from '../assets/funfetti_cake.jpg';
import fruitPunchImage from '../assets/fruit_punch.jpg';
import hazelnutImage from '../assets/hazelnut.jpg';
import honeycombImage from '../assets/honeycomb.jpg';
import keyLimePieImage from '../assets/key_lime_pie.jpg';
import mangoLimeImage from '../assets/mango_lime.jpg';
import mapleCandiedBaconImage from '../assets/maple_candied_bacon.jpg';
import matchaImage from '../assets/matcha.jpg';
import mixedBerryImage from '../assets/mixed_berry.jpg';
import mooseTracksImage from '../assets/moose_tracks.jpg';
import oatmealRaisinImage from '../assets/oatmeal_raisin.jpg';
import peachesCreamImage from '../assets/peaches_cream.jpg';
import peanutButterCupImage from '../assets/peanut_butter_cup.jpg';
import peanutButterCookieImage from '../assets/peanut_butter_cookie.jpg';
import pistachioImage from '../assets/pistachio.jpg';
import pumpkinSpiceImage from '../assets/pumpkin_spice.jpg';
import rootbeerImage from '../assets/rootbeer.jpg';
import ricottaFigImage from '../assets/ricotta_fig.jpg';
import saltedCaramelImage from '../assets/salted_caramel.jpg';
import seaSaltImage from '../assets/sea_salt_top.jpg';
import shortbreadImage from '../assets/shortbread.jpg';
import snickerdoodleImage from '../assets/snickerdoodle.jpg';
import sweetCreamVanillaImage from '../assets/sweet_cream_vanilla.png';
import sweetCornImage from '../assets/sweet_corn.jpg';
import tresLechesImage from '../assets/tres_leches.jpg';
import turtleImage from '../assets/turtle.jpg';
import whiteChocolateMacadamiaImage from '../assets/white_chocolate_macadamia.jpg';
import pintIcon from '../assets/pint_icon.png';
import quartIcon from '../assets/quart_icon.png';
import halfGallonIcon from '../assets/half_gallon_icon.png';
import roundCakeIcon from '../assets/round_cake_icon.png';
import sheetCakeIcon from '../assets/sheet_cake_icon.png';
import { takeHomeFlavors } from './flavorCatalog';
import pupTraxIllustration from '../assets/illustrations/pup_trax.svg';
import kitTraxIllustration from '../assets/illustrations/kit_trax.svg';
import { getContainerImage, getScoopImage } from './containerImages';
import { flavorAllergens, flavorDescription } from './flavorDescriptions';
import cakeIllustration from '../assets/illustrations/ice_cream_cake.svg';
import partyBoxIllustration from '../assets/illustrations/party_in_a_box.svg';
import { isHiddenOrderFilter, isHiddenProduct, isOutOfStockFlavor } from './hiddenProducts';
import { HOLIDAY_FILTER, SEASONAL_FILTER, getSeasonalTags, isHolidaySeason } from './seasonal';

const takeHomeSizes = [
  { name: 'Pint', price: 7.95, icon: pintIcon },
  { name: 'Quart', price: 11.95, icon: quartIcon },
  { name: 'Half Gallon', price: 17.95, icon: halfGallonIcon }
];

const cakeBasePrice = 28.95;

const cakeShapeOptions = [
  { name: 'Round Cake', icon: roundCakeIcon },
  { name: 'Sheet Cake', icon: sheetCakeIcon }
];

// Must match FIXED_PRICES['ice-cream-sandwiches'] in server/lib/pricing.js.
const sandwichPackPrice = 12.95;

const sandwichFlavorOptions = [
  'Vanilla',
  'Chocolate',
  'Vanilla and Chocolate',
  'Strawberry',
  'Cake Batter',
  'Strawberry and Cake Batter'
];

// Packs of 6. Prices must match WAFFLE_CONE_PACKS in server/lib/pricing.js.
// "and" packs are 3 of each; chocolate dipping adds $2.
const waffleConeOptions = [
  { flavor: 'Vanilla', price: 12 },
  { flavor: 'Chocolate', price: 14 },
  { flavor: 'Vanilla and Chocolate', price: 13 },
  { flavor: 'Chocolate-Dipped Vanilla', price: 14 },
  { flavor: 'Chocolate-Dipped Chocolate', price: 16 },
  { flavor: 'Chocolate-Dipped Vanilla and Chocolate', price: 15 }
];

const drinkOptions = ['Coca-Cola', 'Diet Coke', 'Coke Zero', 'Sprite', 'Fanta Orange', "Barq's Root Beer", 'Minute Maid Lemonade'];
const floatOptions = ['Coca-Cola Float', 'Root Beer Float', 'Orange Float', 'Sprite Float'];

const menu = [
  {
    category: 'Prepackaged',
    items: [
      {
        id: 'take-home',
        name: 'Prepackaged',
        price: takeHomeSizes[0].price,
        description: 'Choose your size and favorite flavor for a freezer-ready prepackaged order.',
        requiresFlavor: true,
        requiresSize: true
      }
    ]
  },
  {
    category: 'Special Orders',
    items: [
      {
        id: 'ice-cream-sandwiches',
        name: 'Ice Cream Sandwiches',
        price: 12.95,
        description: 'Handheld ice cream sandwiches made for easy pickup and sharing.',
        searchTags: ['vanilla', 'chocolate', 'vanilla and chocolate', 'strawberry', 'cake batter', 'strawberry and cake batter', 'sandwich pack', 'package of 6']
      },
      {
        id: 'affogato',
        name: 'Affogato',
        price: 7,
        description: 'Espresso poured over ice cream for a quick dessert-and-coffee hit.',
        searchTags: ['coffee', 'espresso', 'dessert', 'drink']
      },
      {
        id: 'drinks-floats',
        name: 'Drinks and Floats',
        price: 3.5,
        description: 'Staple Coke products and classic floats in one quick builder.',
        searchTags: [
          'drink',
          'drinks',
          'float',
          'floats',
          'beverage',
          'cold drink',
          'lemonade',
          'soda',
          'water',
          ...drinkOptions.map((option) => option.toLowerCase()),
          ...floatOptions.map((option) => option.toLowerCase())
        ]
      },
      {
        id: 'take-home-scoops',
        name: 'Take Home Scoops',
        price: 14.95,
        description: 'Custom scoop packs built for freezer stock, dessert nights, and quick pickup.',
        searchTags: ['cup', 'cone', 'sauces', 'toppings', ...takeHomeFlavors.map((flavor) => flavor.name.toLowerCase())]
      },
      {
        id: 'homemade-waffle-cones',
        name: 'Homemade Waffle Cones',
        price: 12,
        description: 'Fresh waffle cones in packs of 6: vanilla, chocolate, or 3 of each, plain or chocolate-dipped.',
        searchTags: ['cones', 'toppings', 'waffle cone', 'vanilla', 'chocolate', 'pack of 6', 'dipped', 'chocolate dipped']
      },
      { id: 'party-box', name: 'Ice Cream Party in a Box', price: 45, description: 'A ready-to-serve kit with cups, toppings, and crowd-friendly portions.', searchTags: ['party', 'box', 'cups', 'toppings', 'serving kit'] },
      {
        id: 'ice-cream-cake',
        name: 'Ice Cream Cake',
        price: cakeBasePrice,
        description: 'Round cake sizes with two ice cream layers, a crunchy middle, and optional writing on top.',
        searchTags: ['cake', 'birthday', 'writing', 'round cake', 'sheet cake', 'vanilla', 'chocolate', 'strawberry', 'cake batter', 'fudge', 'salted caramel', 'mango lime couli', 'strawberry compote', 'blackberry compote'],
        requiresCakeBuild: true,
        requiresCakeSize: true
      }
    ]
  }
];

const quickFilters = [
  'All',
  // The Holiday filter only shows during the holiday season (see seasonal.js).
  ...(isHolidaySeason() ? [HOLIDAY_FILTER] : []),
  SEASONAL_FILTER,
  'Prepackaged',
  'Bundles',
  'Ice Cream Sandwiches',
  'Cakes',
  'Cones and Toppings',
  'Party Boxes',
  'Affogato',
  'Containers and Extras'
].filter((filter) => !isHiddenOrderFilter(filter));

const petFlavorImages = {
  'Pup Trax': pupTraxIllustration,
  'Kit Trax': kitTraxIllustration
};

const flavorImageMap = {
  'Candy Cane': {
    hoverImage: candyCaneImage
  },
  'Toasted Marshmallow': {
    hoverImage: toastedMarshmallowImage
  },
  'Rocky Road': {
    hoverImage: rockyRoadImage
  },
  Chocolate: {
    hoverImage: chocolateTopImage
  },
  Strawberry: {
    hoverImage: strawberryHeartsImage
  },
  'Strawberry Rhubarb': {
    hoverImage: strawberryRhubarbImage
  },
  Lemon: {
    hoverImage: lemonTopImage
  },
  Coconut: {
    hoverImage: coconutTopImage
  },
  Creamsicle: {
    hoverImage: creamsicleImage
  },
  'Cotton Candy': {
    hoverImage: cottonCandyTopImage
  },
  'Cookies and Cream': {
    hoverImage: cookiesCreamImage
  },
  'Funfetti Cake': {
    hoverImage: funfettiCakeImage
  },
  'Fruit Punch': {
    hoverImage: fruitPunchImage
  },
  'Apple Pie': {
    hoverImage: applePieImage
  },
  'Mint Chocolate Chip': {
    hoverImage: mintChocolateHoverImage
  },
  Bubblegum: {
    hoverImage: bubblegumImage
  },
  Cardamom: {
    hoverImage: cardamomImage
  },
  'Cookie Dough': {
    hoverImage: chocolateChipCookieDoughImage
  },
  Coffee: {
    hoverImage: coffeeImage
  },
  'Peanut Butter Cup': {
    hoverImage: peanutButterCupImage
  },
  'Peanut Butter Cookie': {
    hoverImage: peanutButterCookieImage
  },
  'Peaches and Cream': {
    hoverImage: peachesCreamImage
  },
  Cherry: {
    hoverImage: cherryImage
  },
  Cheesecake: {
    hoverImage: cheeseCakeImage
  },
  'Chocolate Chocolate Potato Chip': {
    hoverImage: chocolateChocolatePotatoChipImage
  },
  'Chocolate Chip': {
    hoverImage: chocolateChipImage
  },
  'Chocolate Graham Cracker Pretzel': {
    hoverImage: chocolateGrahamCrackerPretzelImage
  },
  'Chocolate Raspberry': {
    hoverImage: chocolateRaspberryImage
  },
  'Oatmeal Raisin': {
    hoverImage: oatmealRaisinImage
  },
  'Mixed Berry': {
    hoverImage: mixedBerryImage
  },
  'Sea Salt': {
    hoverImage: seaSaltImage
  },
  Shortbread: {
    hoverImage: shortbreadImage
  },
  Snickerdoodle: {
    hoverImage: snickerdoodleImage
  },
  'Sweet Cream Vanilla': {
    hoverImage: sweetCreamVanillaImage
  },
  'Sweet Corn': {
    hoverImage: sweetCornImage
  },
  'French Vanilla': {
    hoverImage: frenchVanillaImage
  },
  'Carrot Cake': {
    hoverImage: carrotCakeImage
  },
  'Banana Cream Pie': {
    hoverImage: bananaCreamPieImage
  },
  'Butterscotch Creme Brulee': {
    hoverImage: butterscotchCremeBruleeImage
  },
  'Butter Pecan': {
    hoverImage: butterPecanImage
  },
  Donut: {
    hoverImage: donutImage
  },
  'Dulce de Leche': {
    hoverImage: dulceDeLecheImage
  },
  Hazelnut: {
    hoverImage: hazelnutImage
  },
  'Maple Candied Bacon': {
    hoverImage: mapleCandiedBaconImage
  },
  'Mango Lime': {
    hoverImage: mangoLimeImage
  },
  Matcha: {
    hoverImage: matchaImage
  },
  'Key Lime Pie': {
    hoverImage: keyLimePieImage
  },
  'Moose Tracks': {
    hoverImage: mooseTracksImage
  },
  Rootbeer: {
    hoverImage: rootbeerImage
  },
  'Ricotta Fig': {
    hoverImage: ricottaFigImage
  },
  'Salted Caramel': {
    hoverImage: saltedCaramelImage
  },
  'Tres Leches': {
    hoverImage: tresLechesImage
  },
  Turtle: {
    hoverImage: turtleImage
  },
  Pistachio: {
    hoverImage: pistachioImage
  },
  'Pumpkin Spice': {
    hoverImage: pumpkinSpiceImage
  },
  Honeycomb: {
    hoverImage: honeycombImage
  },
  'White Chocolate-Macadamia': {
    hoverImage: whiteChocolateMacadamiaImage
  }
};

function getFlavorDescription(flavor) {
  if (flavor.badge === 'Classic') {
    return 'A dependable scoop-shop staple for freezer stocking.';
  }

  if (flavor.badge === 'Crowd Favorite') {
    return 'A customer favorite built for easy take-home ordering.';
  }

  if (flavor.badge === 'Kids Favorite') {
    return 'Bright, playful, and ready for family dessert runs.';
  }

  return 'Available for take-home ordering in pint, quart, or half gallon.';
}

function getProductDescription(product) {
  if (product.kind === 'take-home') {
    return getFlavorDescription(product);
  }

  if (product.id === 'ice-cream-cake') {
    return 'Choose your cake size, then finish the layer build in checkout notes if needed.';
  }

  if (product.id === 'take-home-scoops') {
    return 'Build 1, 2, or 3 scoops with all flavors, cup or cone, sauces, and toppings.';
  }

  if (product.id === 'party-box') {
    return 'Choose your party size, gallons, sauces, toppings, and serving notes in a dedicated builder.';
  }

  if (product.id === 'drinks-floats') {
    return 'Build bottled drinks or classic floats in one quick drawer.';
  }

  return product.description;
}

function getQuickFilter(product) {
  if (product.id === 'ice-cream-cake') {
    return 'Cakes';
  }

  if (product.id === 'ice-cream-sandwiches') {
    return 'Ice Cream Sandwiches';
  }

  if (product.id === 'affogato') {
    return 'Affogato';
  }

  if (product.id === 'drinks-floats') {
    return 'Containers and Extras';
  }

  if (product.id === 'homemade-waffle-cones') {
    return 'Cones and Toppings';
  }

  if (product.id === 'take-home-scoops') {
    return 'Prepackaged';
  }

  return 'Party Boxes';
}

function getSearchTags(product) {
  if (product.kind === 'take-home') {
    return [
      product.name.toLowerCase(),
      'prepackaged',
      'pint',
      'quart',
      'half gallon',
      product.badge?.toLowerCase(),
      product.glutenFreeOption ? 'gluten free' : null,
      product.glutenFreeOption ? 'gluten-free' : null,
      product.veganOption ? 'vegan' : null
    ].filter(Boolean);
  }

  return Array.isArray(product.searchTags) ? product.searchTags : [];
}

function getProductImages(product) {
  if (product.kind === 'take-home' && petFlavorImages[product.name]) {
    // Pet flavors have no container photo: show the drawing only.
    return { defaultImage: petFlavorImages[product.name], hoverImage: null };
  }

  if (product.kind === 'take-home') {
    const photo = flavorImageMap[product.name]?.hoverImage;
    const container = getContainerImage(product.name);
    // Phones show the scoop cutout (or the tub when there's no scoop picture).
    const phoneImage = getScoopImage(product.name) || container || null;
    if (!photo) {
      // No flavor photo yet: the container (or the stand-in tub) is the card picture, with no hover swap.
      return { defaultImage: container || ccImage, hoverImage: null, phoneImage };
    }
    return {
      defaultImage: photo || ccImage,
      hoverImage: container || ccImage,
      phoneImage
    };
  }

  if (product.id === 'ice-cream-sandwiches') {
    return {
      defaultImage: iceCreamSandwichesImage,
      hoverImage: null
    };
  }

  if (product.id === 'take-home-scoops') {
    return {
      defaultImage: sweetCreamVanillaImage,
      hoverImage: bubblegumImage
    };
  }

  if (product.id === 'party-box') {
    return {
      defaultImage: partyBoxIllustration,
      hoverImage: null
    };
  }

  if (product.id === 'drinks-floats') {
    return {
      defaultImage: lemonTopImage,
      hoverImage: chocolateTopImage
    };
  }

  if (product.id === 'ice-cream-cake') {
    return {
      defaultImage: cakeIllustration,
      hoverImage: null
    };
  }

  if (product.id === 'affogato') {
    return {
      defaultImage: coffeeImage,
      hoverImage: sweetCreamVanillaImage
    };
  }

  if (product.id === 'homemade-waffle-cones') {
    return {
      defaultImage: waffleConesImage,
      hoverImage: null
    };
  }

  return {
    defaultImage: ccImage,
    hoverImage: cookiesCreamImage
  };
}

function isDrawerBuilderProduct(product) {
  return ['ice-cream-cake', 'take-home-scoops', 'party-box', 'affogato', 'drinks-floats', 'ice-cream-sandwiches'].includes(product.id);
}

function currency(value) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD'
  }).format(value);
}

function readCart() {
  try {
    return JSON.parse(localStorage.getItem('riverCityCart') || '[]');
  } catch {
    return [];
  }
}

function OrderSection({
  onItemAdded,
  openCakeBuilder,
  openTakeHomeScoopsBuilder,
  openIceCreamSandwichesBuilder,
  openDrinksFloatsBuilder,
  openPartyBoxBuilder
}) {
  const initialFilter = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    const filter = params.get('filter');
    return quickFilters.includes(filter) ? filter : 'All';
  }, []);
  const [cart, setCart] = useState(() => readCart());
  const [filterText, setFilterText] = useState('');
  const [activeQuickFilter, setActiveQuickFilter] = useState(initialFilter);
  const [glutenFreeSelections, setGlutenFreeSelections] = useState({});
  const [veganSelections, setVeganSelections] = useState({});
  // Phones: the flavor whose size sheet is open.
  const [sizeSheet, setSizeSheet] = useState(null);

  useEffect(() => {
    if (!sizeSheet) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') setSizeSheet(null);
    };
    window.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.body.classList.add('size-sheet-open');
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
      document.body.classList.remove('size-sheet-open');
    };
  }, [sizeSheet]);
  const showcaseProducts = useMemo(() => {
    const takeHomeProducts = takeHomeFlavors.map((flavor) => ({
      ...flavor,
      kind: 'take-home',
      productKey: `take-home:${flavor.name}`,
      title: flavor.name,
      quickFilter: 'Prepackaged'
    }));
    takeHomeProducts.forEach((product) => {
      product.filterTags = getSeasonalTags(product);
    });

    const specialProducts = menu
      .flatMap((group) => group.items)
      .filter((item) => item.id !== 'take-home' && !isHiddenProduct(item.id))
      .map((item) => ({
        ...item,
        kind: item.id === 'ice-cream-cake' ? 'cake' : item.id === 'take-home-scoops' || item.id === 'party-box' ? 'builder' : 'special',
        productKey: item.id,
        title: item.name,
        quickFilter: getQuickFilter(item),
        filterTags: getSeasonalTags({ ...item, kind: 'special' })
      }));

    return [...takeHomeProducts, ...specialProducts];
  }, []);

  const filteredShowcaseProducts = useMemo(() => {
    const matches = showcaseProducts.filter((product) => {
      const matchesQuickFilter =
        activeQuickFilter === 'All' ||
        product.quickFilter === activeQuickFilter ||
        product.filterTags.includes(activeQuickFilter);
      const searchValue = `${product.title} ${product.badge || ''} ${product.description || ''} ${getSearchTags(product).join(' ')} ${product.filterTags.join(' ')}`.toLowerCase();
      const matchesText = !filterText || searchValue.includes(filterText.toLowerCase());

      return matchesQuickFilter && matchesText;
    });
    // Holiday shoppers see the gathering-sized items (cake, party box, sandwiches) first.
    if (activeQuickFilter === HOLIDAY_FILTER) {
      return [...matches.filter((product) => product.kind !== 'take-home'), ...matches.filter((product) => product.kind === 'take-home')];
    }
    return matches;
  }, [activeQuickFilter, filterText, showcaseProducts]);

  // The cart as last read from storage. A cart that came from storage is never written
  // back: another tab may already have changed it again (for example, emptied it at checkout).
  const syncedCartRef = useRef(null);

  useEffect(() => {
    const syncCart = () => {
      const stored = readCart();
      syncedCartRef.current = JSON.stringify(stored);
      setCart(stored);
    };

    window.addEventListener('storage', syncCart);
    window.addEventListener('river-city-cart-updated', syncCart);

    return () => {
      window.removeEventListener('storage', syncCart);
      window.removeEventListener('river-city-cart-updated', syncCart);
    };
  }, []);

  useEffect(() => {
    // Only write and announce real changes. Re-reading the cart after our own event
    // creates a new (equal) array, which would otherwise loop forever.
    const serialized = JSON.stringify(cart);
    if (serialized === syncedCartRef.current || localStorage.getItem('riverCityCart') === serialized) {
      return;
    }
    localStorage.setItem('riverCityCart', serialized);
    window.dispatchEvent(new Event('river-city-cart-updated'));
  }, [cart]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (activeQuickFilter === 'All') {
      params.delete('filter');
    } else {
      params.set('filter', activeQuickFilter);
    }

    const nextSearch = params.toString();
    const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}`;
    window.history.replaceState({}, '', nextUrl);
  }, [activeQuickFilter]);

  const addFlavorCardItem = (flavor, forcedSize) => {
    if (isOutOfStockFlavor(flavor.name)) {
      return;
    }

    const selectedSize = forcedSize || takeHomeSizes[0].name;
    const selectedSizeConfig = takeHomeSizes.find((size) => size.name === selectedSize) || takeHomeSizes[0];
    const glutenFree = Boolean(flavor.glutenFreeOption && glutenFreeSelections[flavor.name]);
    const vegan = Boolean(flavor.veganOption && veganSelections[flavor.name]);
    const cartId = `take-home:${selectedSize}:${flavor.name}${glutenFree ? ':gluten-free' : ''}${vegan ? ':vegan' : ''}`;
    const prepacked = {
      ...(glutenFree ? { glutenFree: true } : {}),
      ...(vegan ? { vegan: true } : {})
    };

    setCart((current) => {
      const existing = current.find((item) => item.cartId === cartId);

      if (existing) {
        return current.map((item) =>
          item.cartId === cartId ? { ...item, quantity: item.quantity + 1 } : item
        );
      }

      return [
        ...current,
          {
            id: 'take-home',
            name: 'Prepacked',
            description: 'Choose your size and favorite flavor for a freezer-ready prepacked order.',
            cartId,
            price: selectedSizeConfig.price,
            flavor: flavor.name,
            size: selectedSize,
            quantity: 1,
            customizations: glutenFree || vegan ? { prepacked } : undefined
        }
      ];
    });

    if (onItemAdded) {
      onItemAdded();
    }
  };

  const addShowcaseProduct = (product) => {
    if (product.kind === 'take-home') {
      addFlavorCardItem(product);
      return;
    }

    if (product.id === 'ice-cream-cake') {
      if (openCakeBuilder) {
        openCakeBuilder('Round Cake');
      }

      return;
    }

    if (product.id === 'take-home-scoops') {
      if (openTakeHomeScoopsBuilder) {
        openTakeHomeScoopsBuilder();
      }

      return;
    }

    if (product.id === 'ice-cream-sandwiches') {
      // Phones: same bottom sheet as the waffle cones.
      if (window.matchMedia('(max-width: 720px)').matches) {
        setSizeSheet({ ...product, sheetImage: getProductImages(product).defaultImage });
        return;
      }
      if (openIceCreamSandwichesBuilder) {
        openIceCreamSandwichesBuilder();
      }

      return;
    }

    if (product.id === 'affogato') {
      if (openTakeHomeScoopsBuilder) {
        openTakeHomeScoopsBuilder({
          id: 'take-home-scoops',
          customizations: {
            takeHomeScoops: {
              scoopSize: 'Kids',
              vessel: 'Cup',
              flavors: ['Sweet Cream Vanilla'],
              sauces: [],
              toppings: [],
              dusts: [],
              espressoShots: 1
            }
          }
        });
      }

      return;
    }

    if (product.id === 'party-box') {
      if (openPartyBoxBuilder) {
        openPartyBoxBuilder();
      }

      return;
    }

    if (product.id === 'drinks-floats') {
      if (openDrinksFloatsBuilder) {
        openDrinksFloatsBuilder();
      }

      return;
    }

    setCart((current) => {
      const existing = current.find((item) => item.cartId === product.id);
      if (existing) {
        return current.map((item) => (item.cartId === product.id ? { ...item, quantity: item.quantity + 1 } : item));
      }

      return [...current, { ...product, cartId: product.id, quantity: 1 }];
    });

    if (onItemAdded) {
      onItemAdded();
    }
  };

  const addWaffleConePack = (product, { flavor, price }) => {
    setCart((current) => {
      const cartId = `${product.id}:${flavor}`;
      if (current.some((item) => item.cartId === cartId)) {
        return current.map((item) => (item.cartId === cartId ? { ...item, quantity: item.quantity + 1 } : item));
      }
      const size = flavor.includes(' and ') ? 'Pack of 6 (3 of each)' : 'Pack of 6';
      return [...current, { ...product, cartId, flavor, price, size, quantity: 1 }];
    });
    if (onItemAdded) {
      onItemAdded();
    }
  };

  const addIceCreamSandwichPack = (product, flavor) => {
    setCart((current) => {
      const cartId = `${product.id}:${flavor}`;
      const existing = current.find((item) => item.cartId === cartId);

      if (existing) {
        return current.map((item) =>
          item.cartId === cartId ? { ...item, quantity: item.quantity + 1 } : item
        );
      }

      return [
        ...current,
        {
          ...product,
          cartId,
          flavor,
          size: 'Package of 6',
          quantity: 1,
          customizations: {
            iceCreamSandwiches: {
              flavor,
              count: 6
            }
          }
        }
      ];
    });

    if (onItemAdded) {
      onItemAdded();
    }
  };

  return (
    <section className="content-block order-catalog-block">
      <div className="section order-catalog-shell">
        <section className="catalog-group">
          <div className="flavor-filter-bar">
            <input
              className="flavor-filter-input"
              type="search"
              placeholder="Search products or flavors"
              value={filterText}
              onChange={(event) => setFilterText(event.target.value)}
            />
            <div className="flavor-filter-pills">
              {quickFilters.map((filterOption) => (
                <button
                  key={filterOption}
                  type="button"
                  className={`flavor-filter-pill${activeQuickFilter === filterOption ? ' flavor-filter-pill-active' : ''}`}
                  onClick={() => setActiveQuickFilter(filterOption)}
                >
                  {filterOption}
                </button>
              ))}
            </div>
          </div>

          <div className="flavor-showcase-grid">
            {filteredShowcaseProducts.map((product, index) => (
              <article
                className={`flavor-showcase-card${product.kind !== 'take-home' && product.id !== 'ice-cream-cake' ? ' flavor-showcase-card-compact' : ''}`}
                key={product.productKey}
              >
                {(() => {
                  const productImages = getProductImages(product);
                  const paletteIndex = (index % 6) + 1;
                  const soldOut = product.kind === 'take-home' && isOutOfStockFlavor(product.name);

                  return (
                    <div
                      className={`flavor-showcase-image-frame flavor-showcase-image-frame-${paletteIndex}${product.kind === 'take-home' ? ' take-home-image-frame' : ''}${product.id === 'ice-cream-cake' ? ' cake-image-frame' : ''}${product.holidayFlavor ? ' holiday-image-frame' : ''}${isDrawerBuilderProduct(product) ? ' builder-image-frame builder-image-frame-clickable' : ''}${soldOut ? ' out-of-stock-frame' : ''}`}
                      onClick={isDrawerBuilderProduct(product) ? () => addShowcaseProduct(product) : undefined}
                      onKeyDown={isDrawerBuilderProduct(product)
                        ? (event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              addShowcaseProduct(product);
                            }
                          }
                        : undefined}
                      role={isDrawerBuilderProduct(product) ? 'button' : undefined}
                      tabIndex={isDrawerBuilderProduct(product) ? 0 : undefined}
                      aria-label={isDrawerBuilderProduct(product) ? `Build ${product.title}` : undefined}
                    >
                      <img
                        loading="lazy"
                        decoding="async"
                        className={`flavor-showcase-image flavor-showcase-image-default${productImages.hoverImage ? '' : ' flavor-showcase-image-solo'}`}
                        src={productImages.defaultImage}
                        alt={product.title}
                      />
                      {productImages.hoverImage ? (
                        <img className="flavor-showcase-image flavor-showcase-image-hover" src={productImages.hoverImage} alt="" aria-hidden="true" loading="lazy" decoding="async" />
                      ) : null}
                      {productImages.phoneImage ? (
                        <img className="flavor-showcase-image flavor-showcase-image-phone" src={productImages.phoneImage} alt="" aria-hidden="true" loading="lazy" decoding="async" />
                      ) : null}
                      {(product.id === 'ice-cream-sandwiches' || product.id === 'homemade-waffle-cones') && !soldOut ? (
                        // Phones only: the pack choices open in the bottom sheet.
                        <button type="button" className="flavor-phone-add flavor-phone-add-pack" onClick={(event) => { event.stopPropagation(); setSizeSheet({ ...product, sheetImage: productImages.defaultImage }); }} aria-label={`Add ${product.title}`}>
                          + Add
                        </button>
                      ) : null}
                      {product.kind === 'take-home' && !soldOut ? (
                        // Phones only: opens the size sheet (hidden on desktop, which uses hover).
                        <button type="button" className="flavor-phone-add" onClick={() => setSizeSheet(product)} aria-label={`Add ${product.name}`}>
                          + Add
                        </button>
                      ) : null}
                      {product.holidayFlavor ? (
                        <div className="holiday-frame" aria-hidden="true">
                          <img className="holiday-frame-holly holiday-frame-holly-left" src={hollySprig} alt="" />
                          <img className="holiday-frame-holly holiday-frame-holly-right" src={hollySprig} alt="" />
                          <span className="holiday-frame-tag">Holiday Flavor</span>
                        </div>
                      ) : null}
                      {soldOut ? (
                        <span className="out-of-stock-badge">Out of Stock</span>
                      ) : product.kind === 'take-home' || product.id === 'homemade-waffle-cones' ? (
                        // Shows until the card is hovered, so people know there's something to add.
                        <span className="flavor-image-add-hint" aria-hidden="true">Add</span>
                      ) : null}
                      {soldOut ? null : product.kind === 'take-home' ? (
                        <div className="take-home-selector-panel" role="group" aria-label={`Choose a size for ${product.name}`}>
                          {takeHomeSizes.map((size) => (
                            <button
                              key={size.name}
                              type="button"
                              className="take-home-image-size-button"
                              onClick={() => addFlavorCardItem(product, size.name)}
                              aria-label={`${product.name} ${size.name} ${currency(size.price)}`}
                            >
                              <img src={size.icon} alt="" aria-hidden="true" className="take-home-size-icon" />
                              <span className="take-home-image-size-name">{size.name === 'Half Gallon' ? (<><span className="size-name-long">Half Gallon</span><span className="size-name-short">½ Gal</span></>) : size.name}</span>
                              <span className="take-home-image-size-price">{currency(size.price)}</span>
                            </button>
                          ))}
                        </div>
                      ) : product.id === 'ice-cream-cake' ? (
                        <>
                          <button type="button" className="flavor-image-add-button" onClick={() => addShowcaseProduct(product)}>
                            Build
                          </button>
                          <div className="cake-shape-overlay-buttons" role="group" aria-label="Choose a cake shape">
                            {cakeShapeOptions.map((shape) => (
                              <button
                                key={shape.name}
                                type="button"
                                className="cake-shape-overlay-button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  openCakeBuilder && openCakeBuilder(shape.name);
                                }}
                              >
                                <img src={shape.icon} alt="" aria-hidden="true" className="cake-shape-overlay-icon" />
                                <span>{shape.name}</span>
                              </button>
                            ))}
                          </div>
                        </>
                      ) : product.id === 'ice-cream-sandwiches' ? (
                        <>
                          <button type="button" className="flavor-image-add-button" onClick={() => addShowcaseProduct(product)}>
                            Add
                          </button>
                          <div className="sandwich-overlay-buttons" role="group" aria-label="Choose an ice cream sandwich flavor">
                            {sandwichFlavorOptions.map((option) => (
                              <button
                                key={option}
                                type="button"
                                className="sandwich-overlay-button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  addIceCreamSandwichPack(product, option);
                                }}
                              >
                                <span>{option}</span>
                                <small>{option.includes(' and ') ? '3 of each' : 'Pack of 6'} · ${sandwichPackPrice.toFixed(2)}</small>
                              </button>
                            ))}
                          </div>
                        </>
                      ) : product.id === 'homemade-waffle-cones' ? (
                        <div className="sandwich-overlay-buttons" role="group" aria-label="Choose a waffle cone flavor">
                          {waffleConeOptions.map((option) => (
                            <button
                              key={option.flavor}
                              type="button"
                              className="sandwich-overlay-button"
                              onClick={(event) => {
                                event.stopPropagation();
                                addWaffleConePack(product, option);
                              }}
                            >
                              <span>{option.flavor.replace('Chocolate-Dipped ', 'Dipped ')}</span>
                              <small>{option.flavor.includes(' and ') ? '3 of each' : 'Pack of 6'} · ${option.price}</small>
                            </button>
                          ))}
                        </div>
                      ) : product.id === 'take-home-scoops' || product.id === 'party-box' || product.id === 'affogato' || product.id === 'drinks-floats' ? (
                        <button type="button" className="flavor-image-add-button" onClick={() => addShowcaseProduct(product)}>
                          Build
                        </button>
                      ) : (
                        <button type="button" className="flavor-image-add-button" onClick={() => addShowcaseProduct(product)}>
                          Add
                        </button>
                      )}
                    </div>
                  );
                })()}
                <div className="flavor-showcase-copy">
                  <strong>{product.title}</strong>
                  <span className="flavor-showcase-badge">{product.badge || product.quickFilter}</span>
                  {product.kind === 'take-home' && (product.veganOption || product.glutenFreeOption) ? (
                    // Phones show these tags; the choice itself is made in the size sheet.
                    <span className="flavor-option-tags">
                      {product.veganOption ? <span className="flavor-option-tag">Vegan available</span> : null}
                      {product.glutenFreeOption ? <span className="flavor-option-tag">Gluten-free available</span> : null}
                    </span>
                  ) : null}
                  {product.kind === 'take-home' ? null : <p>{getProductDescription(product)}</p>}
                  {product.glutenFreeOption ? (
                    <label className="gluten-free-toggle">
                      <input
                        type="checkbox"
                        checked={Boolean(glutenFreeSelections[product.name])}
                        onChange={(event) =>
                          setGlutenFreeSelections((current) => ({ ...current, [product.name]: event.target.checked }))
                        }
                      />
                      Make this Cookies &amp; Cream gluten-free
                    </label>
                  ) : null}
                  {product.veganOption ? (
                    <label className="gluten-free-toggle">
                      <input
                        type="checkbox"
                        checked={Boolean(veganSelections[product.name])}
                        onChange={(event) =>
                          setVeganSelections((current) => ({ ...current, [product.name]: event.target.checked }))
                        }
                      />
                      Make it vegan
                    </label>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
          {!filteredShowcaseProducts.length ? (
            <p className="empty-state">No products match that filter yet.</p>
          ) : null}
        </section>

        {sizeSheet ? (
          <div className="size-sheet-backdrop" onClick={() => setSizeSheet(null)}>
            <div className="size-sheet" role="dialog" aria-modal="true" aria-label={`Choose a size for ${sizeSheet.name}`} onClick={(event) => event.stopPropagation()}>
              <button type="button" className="size-sheet-close" onClick={() => setSizeSheet(null)} aria-label="Close">
                ×
              </button>
              <div className="size-sheet-head">
                <img src={sizeSheet.sheetImage || getContainerImage(sizeSheet.name) || getScoopImage(sizeSheet.name)} alt={sizeSheet.sheetImage ? sizeSheet.title : `${sizeSheet.name} container`} className={`size-sheet-tub${sizeSheet.sheetImage ? ' size-sheet-photo' : ''}`} />
                <div>
                  <span className="flavor-showcase-badge">{sizeSheet.badge || sizeSheet.quickFilter}</span>
                  <h3>{sizeSheet.title || sizeSheet.name}</h3>
                  <p>{sizeSheet.kind === 'take-home' ? flavorDescription(sizeSheet.name) : sizeSheet.description}</p>
                </div>
              </div>
              <p className="size-sheet-allergens">
                <strong>Allergens:</strong>{' '}
                {flavorAllergens(sizeSheet.kind === 'take-home' ? sizeSheet.name : sizeSheet.id, {
                  vegan: Boolean(sizeSheet.veganOption && veganSelections[sizeSheet.name]),
                  glutenFree: Boolean(sizeSheet.glutenFreeOption && glutenFreeSelections[sizeSheet.name])
                }).join(', ') || 'None of the major allergens'}
                . Made in a kitchen that also handles milk, eggs, wheat, soy, peanuts and tree nuts.
              </p>
              {sizeSheet.veganOption || sizeSheet.glutenFreeOption ? (
                <p className="size-sheet-options-note">
                  {[sizeSheet.veganOption ? 'a vegan version' : '', sizeSheet.glutenFreeOption ? 'a gluten-free version' : ''].filter(Boolean).join(' and ').replace(/^a/, 'Also available as a')}
                  . Choose it below.
                </p>
              ) : null}
              {sizeSheet.glutenFreeOption ? (
                <label className="gluten-free-toggle">
                  <input
                    type="checkbox"
                    checked={Boolean(glutenFreeSelections[sizeSheet.name])}
                    onChange={(event) => setGlutenFreeSelections((current) => ({ ...current, [sizeSheet.name]: event.target.checked }))}
                  />
                  Make it gluten-free
                </label>
              ) : null}
              {sizeSheet.veganOption ? (
                <label className="gluten-free-toggle">
                  <input
                    type="checkbox"
                    checked={Boolean(veganSelections[sizeSheet.name])}
                    onChange={(event) => setVeganSelections((current) => ({ ...current, [sizeSheet.name]: event.target.checked }))}
                  />
                  Make it vegan
                </label>
              ) : null}
              {sizeSheet.id === 'ice-cream-sandwiches' ? (
                <div className="size-sheet-options">
                  {sandwichFlavorOptions.map((option) => (
                    <button
                      key={option}
                      type="button"
                      className="size-sheet-option size-sheet-option-pack"
                      onClick={() => {
                        addIceCreamSandwichPack(sizeSheet, option);
                        setSizeSheet(null);
                      }}
                    >
                      <span className="size-sheet-option-name">
                        {option}
                        <small>{option.includes(' and ') ? '3 of each' : 'Pack of 6'}</small>
                      </span>
                      <span className="size-sheet-option-price">{currency(sandwichPackPrice)}</span>
                      <span className="size-sheet-option-add">Add</span>
                    </button>
                  ))}
                </div>
              ) : sizeSheet.id === 'homemade-waffle-cones' ? (
                <div className="size-sheet-options">
                  {waffleConeOptions.map((option) => (
                    <button
                      key={option.flavor}
                      type="button"
                      className="size-sheet-option size-sheet-option-pack"
                      onClick={() => {
                        addWaffleConePack(sizeSheet, option);
                        setSizeSheet(null);
                      }}
                    >
                      <span className="size-sheet-option-name">
                        {option.flavor}
                        <small>{option.flavor.includes(' and ') ? '3 of each' : 'Pack of 6'}</small>
                      </span>
                      <span className="size-sheet-option-price">{currency(option.price)}</span>
                      <span className="size-sheet-option-add">Add</span>
                    </button>
                  ))}
                </div>
              ) : (
              <div className="size-sheet-options">
                {takeHomeSizes.map((size) => (
                  <button
                    key={size.name}
                    type="button"
                    className="size-sheet-option"
                    onClick={() => {
                      addFlavorCardItem(sizeSheet, size.name);
                      setSizeSheet(null);
                    }}
                  >
                    <img src={size.icon} alt="" aria-hidden="true" />
                    <span className="size-sheet-option-name">{size.name}</span>
                    <span className="size-sheet-option-price">{currency(size.price)}</span>
                    <span className="size-sheet-option-add">Add</span>
                  </button>
                ))}
              </div>
              )}
            </div>
          </div>
        ) : null}

      </div>
    </section>
  );
}

export default OrderSection;
