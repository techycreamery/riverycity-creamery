export const prepackagedSizes = [
  { name: 'Pint', price: 7.95 },
  { name: 'Quart', price: 11.95 },
  { name: 'Half Gallon', price: 17.95 }
];

export const scoopSizes = [
  { name: '1 Scoop', count: 1, price: 5.0 },
  { name: '2 Scoops', count: 2, price: 9.89 },
  { name: '3 Scoops', count: 3, price: 13.45 }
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
export const sandwichOptions = [
  'Vanilla',
  'Chocolate',
  'Vanilla and Chocolate',
  'Strawberry',
  'Cake Batter',
  'Strawberry and Cake Batter'
];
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
export const cakeShapes = ['Round Cake', 'Sheet Cake'];
export const cakeLayers = ['Vanilla', 'Chocolate', 'Strawberry', 'Cake Batter'];
export const cakeMiddles = ['Crushed Oreos', 'Crushed Nilla Waffers', 'Crushed Graham Cracker'];

export const menuCategories = [
  {
    id: 'take-home-scoops',
    type: 'scoops',
    name: 'Take Home Scoops',
    description: 'Cup or cone, up to 3 scoops, sauces, and toppings.',
    basePrice: 5
  },
  {
    id: 'prepackaged',
    type: 'prepackaged',
    name: 'Prepackaged',
    description: 'Choose a flavor and size to take home.',
    basePrice: 7.95
  },
  {
    id: 'ice-cream-sandwiches',
    type: 'sandwiches',
    name: 'Ice Cream Sandwiches',
    description: 'Pick a flavor set for a package of 6.',
    basePrice: 12.95
  },
  {
    id: 'affogato',
    type: 'simple',
    name: 'Affogato',
    description: 'Espresso over ice cream.',
    basePrice: 7
  },
  {
    id: 'cones-toppings',
    type: 'simple',
    name: 'Cones and Toppings',
    description: 'Extra cones and add-ons.',
    basePrice: 5
  },
  {
    id: 'party-box',
    type: 'simple',
    name: 'Ice Cream Party in a Box',
    description: 'Ready-to-serve party kit.',
    basePrice: 45
  },
  {
    id: 'ice-cream-cake',
    type: 'cake',
    name: 'Ice Cream Cakes',
    description: 'Build a round or sheet cake.',
    basePrice: 28.95
  },
  {
    id: 'drinks',
    type: 'drinks',
    name: 'Drinks',
    description: 'Staple Coke products and lemonade.',
    basePrice: 3.5
  },
  {
    id: 'floats',
    type: 'floats',
    name: 'Floats',
    description: 'Classic soda floats.',
    basePrice: 6.5
  }
];

export function formatCurrency(value) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD'
  }).format(value || 0);
}
