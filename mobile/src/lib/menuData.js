import { scoopImages } from './scoopImages';

const defaultImage = require('../assets/cc.png');
const chocolateImage = scoopImages.Chocolate;
const lemonImage = scoopImages.Lemon;
const cottonCandyImage = scoopImages['Cotton Candy'];
const cookiesCreamImage = scoopImages['Cookies and Cream'];
const bubblegumImage = scoopImages.Bubblegum;
const sweetCreamVanillaImage = scoopImages['Sweet Cream Vanilla'];

export const prepackagedSizes = [
  { name: 'Pint', price: 7.95 },
  { name: 'Quart', price: 11.95 },
  { name: 'Half Gallon', price: 17.95 }
];

export const scoopSizes = [
  { name: '1 Scoop', price: 5.0, count: 1 },
  { name: '2 Scoops', price: 9.89, count: 2 },
  { name: '3 Scoops', price: 13.45, count: 3 }
];

export const vessels = ['Cup', 'Cone'];

export const flavors = [
  'Sweet Cream Vanilla',
  'French Vanilla',
  'Chocolate',
  'Strawberry',
  'Funfetti Cake',
  'Oatmeal Raisin',
  'Lemon',
  'Cotton Candy',
  'Peanut Butter Cup',
  'Pistachio',
  'Butter Pecan',
  'Creamcicle',
  'Coconut',
  'Cardamom',
  'Honeycomb',
  'Bubblegum',
  'Coffee',
  'Cookies and Cream',
  'Cookie Dough',
  'Cherry',
  'Mint Chocolate Chip',
  'White Chocolate-Macadamia',
  'Rocky Road',
  'Moose Tracks',
  'Pup Trax',
  'Kit Trax'
];

export const sauces = ['Fudge', 'Salted Caramel', 'Mango Lime Couli', 'Strawberry Compote', 'Blackberry Compote'];
export const toppings = ['Sprinkles', 'Cookie Crumble', 'Crushed Oreos', 'Peanuts', 'Marshmallows', 'Brownie Bits'];
export const drinkOptions = ['Coca-Cola', 'Diet Coke', 'Coke Zero', 'Sprite', 'Fanta Orange', "Barq's Root Beer", 'Minute Maid Lemonade'];
export const floatOptions = ['Coca-Cola Float', 'Root Beer Float', 'Orange Float', 'Sprite Float'];

export const cakeSizes = [
  { name: '7 Inch Cake', servings: '4 - 6 servings', price: 28.95 },
  { name: '8 Inch Cake', servings: '6 - 8 servings', price: 33.95 },
  { name: '9 Inch Cake', servings: '8 - 12 servings', price: 40.95 },
  { name: '11 Inch Cake', servings: '12 - 16 servings', price: 47.95 },
  { name: '13 Inch Cake', servings: '16 - 24 servings', price: 61.95 },
  { name: '15 Inch Cake', servings: '24 - 36 servings', price: 82.95 }
];

export const cakeShapeOptions = ['Round Cake', 'Sheet Cake'];
export const cakeLayerOptions = ['Vanilla', 'Chocolate', 'Strawberry', 'Cake Batter'];
export const cakeMiddleOptions = ['Crushed Oreos', 'Crushed Nilla Waffers', 'Crushed Graham Cracker'];
export const extraLayerCost = 7;
export const maxAdditionalMiddleLayers = 4;

export const flavorImageMap = {
  ...scoopImages,
  // Preserve compatibility with existing mobile flavor names and saved carts.
  Creamcicle: scoopImages.Creamsicle
};

export function getFlavorImage(flavor) {
  return flavorImageMap[flavor] || defaultImage;
}

export function formatCurrency(value) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD'
  }).format(value);
}

export const productSections = [
  {
    title: 'Prepackaged',
    items: flavors.map((flavor) => ({
      id: `prepackaged:${flavor}`,
      type: 'prepackaged',
      name: flavor,
      description: 'Freezer-ready prepackaged ice cream in pint, quart, or half gallon.',
      image: getFlavorImage(flavor)
    }))
  },
  {
    title: 'Special Orders',
    items: [
      {
        id: 'ice-cream-sandwiches',
        type: 'sandwiches',
        name: 'Ice Cream Sandwiches',
        price: 12.95,
        description: 'Choose one flavor set for a package of 6 sandwiches.',
        image: cookiesCreamImage
      },
      {
        id: 'affogato',
        type: 'simple',
        name: 'Affogato',
        price: 7,
        description: 'Espresso poured over ice cream for a quick dessert-and-coffee hit.',
        image: chocolateImage
      },
      {
        id: 'drinks',
        type: 'drinks',
        name: 'Drinks',
        price: 3.5,
        description: 'Staple Coke products and cold bottled drinks for pickup.',
        image: lemonImage
      },
      {
        id: 'floats',
        type: 'floats',
        name: 'Floats',
        price: 6.5,
        description: 'Classic soda floats built on Coke favorites with vanilla ice cream.',
        image: cottonCandyImage
      },
      {
        id: 'take-home-scoops',
        type: 'scoops',
        name: 'Take Home Scoops',
        price: 5,
        description: 'Build 1, 2, or 3 scoops with flavors, sauces, toppings, and cup or cone.',
        image: sweetCreamVanillaImage
      },
      {
        id: 'homemade-waffle-cones',
        type: 'simple',
        name: 'Homemade Waffle Cones',
        price: 12,
        description: 'A pack of 6 fresh vanilla waffle cones.',
        image: defaultImage
      },
      {
        id: 'ice-cream-boxes',
        type: 'custom-note',
        name: 'Ice Cream Boxes',
        price: 24.95,
        description: 'Boxed dessert bundles with flavor, topping, and party notes.',
        image: defaultImage
      },
      {
        id: 'party-box',
        type: 'simple',
        name: 'Ice Cream Party in a Box',
        price: 45,
        description: 'A ready-to-serve kit with cups, toppings, and crowd-friendly portions.',
        image: defaultImage
      },
      {
        id: 'ice-cream-cake',
        type: 'cake',
        name: 'Ice Cream Cake',
        price: 28.95,
        description: 'Round or sheet ice cream cake with layered build notes for pickup.',
        image: defaultImage
      }
    ]
  }
];

export const allProducts = productSections.flatMap((section) => section.items);

export const menuEntries = [
  {
    id: 'take-home-scoops',
    type: 'scoops',
    name: 'Take Home Scoops',
    description: 'Build 1, 2, or 3 scoops with flavors, sauces, toppings, and cup or cone.',
    image: sweetCreamVanillaImage,
    priceLabel: 'From $5.00'
  },
  {
    id: 'prepackaged-menu',
    type: 'prepackaged-menu',
    name: 'Prepackaged',
    description: 'Choose a flavor, then pick pint, quart, or half gallon.',
    image: sweetCreamVanillaImage,
    priceLabel: 'From $7.95'
  },
  {
    id: 'ice-cream-sandwiches',
    type: 'sandwiches',
    name: 'Ice Cream Sandwiches',
    description: 'Choose one flavor set for a package of 6 sandwiches.',
    image: cookiesCreamImage,
    priceLabel: '$12.95'
  },
  {
    id: 'affogato',
    type: 'simple',
    name: 'Affogato',
    description: 'Espresso poured over ice cream for a quick dessert-and-coffee hit.',
    image: chocolateImage,
    priceLabel: '$7.00'
  },
  {
    id: 'homemade-waffle-cones',
    type: 'simple',
    name: 'Cones and Toppings',
    description: 'A pack of 6 fresh vanilla waffle cones.',
    image: bubblegumImage,
    priceLabel: '$12.00'
  },
  {
    id: 'party-box',
    type: 'simple',
    name: 'Ice Cream Party in a Box',
    description: 'A ready-to-serve kit with cups, toppings, and crowd-friendly portions.',
    image: defaultImage,
    priceLabel: '$45.00'
  },
  {
    id: 'ice-cream-cake',
    type: 'cake',
    name: 'Ice Cream Cakes',
    description: 'Round or sheet ice cream cakes with layered build options.',
    image: defaultImage,
    priceLabel: 'From $28.95'
  },
  {
    id: 'drinks',
    type: 'drinks',
    name: 'Drinks',
    description: 'Coca-Cola, Diet Coke, Sprite, root beer, lemonade, and more.',
    image: lemonImage,
    priceLabel: '$3.50'
  },
  {
    id: 'floats',
    type: 'floats',
    name: 'Floats',
    description: 'Coke-based floats with vanilla ice cream.',
    image: cottonCandyImage,
    priceLabel: '$6.50'
  }
];

export function getProductById(id) {
  return allProducts.find((product) => product.id === id) || menuEntries.find((entry) => entry.id === id);
}
