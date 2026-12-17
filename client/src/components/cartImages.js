// Generic Steel Barrel tub, for flavors without their own photo.
import iceCreamSandwichesImage from '../assets/ice_cream_sandwiches.jpg';
import ccImage from '../assets/containers/vanilla_sweet_cream.png';
import cookiesCreamImage from '../assets/cookes_cream_top.jpg';
import applePieImage from '../assets/apple_pie.jpg';
import chocolateTopImage from '../assets/chocolate_top.jpg';
import strawberryTopImage from '../assets/strawberry_hearts.jpg';
import lemonTopImage from '../assets/lemon_top_1.jpg';
import coconutTopImage from '../assets/coconut_top.jpg';
import cottonCandyTopImage from '../assets/cotton_candy_top.jpg';
import mintChocolateImage from '../assets/mint_chocolate_top.jpg';
import bubblegumImage from '../assets/bubblegum.jpg';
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
import strawberryRhubarbImage from '../assets/strawberry_rhubarb.jpg';
import tresLechesImage from '../assets/tres_leches.jpg';
import turtleImage from '../assets/turtle.jpg';
import whiteChocolateMacadamiaImage from '../assets/white_chocolate_macadamia.jpg';

import { getContainerImage } from './containerImages';
import cakeIllustration from '../assets/illustrations/ice_cream_cake.svg';
import partyBoxIllustration from '../assets/illustrations/party_in_a_box.svg';
import waffleConesImage from '../assets/waffle_cones.jpg';
import toastedMarshmallowImage from '../assets/toasted_marshmallow.jpg';
import rockyRoadImage from '../assets/rocky_road.jpg';
import candyCaneImage from '../assets/candy_cane.jpg';
import pupTraxIllustration from '../assets/illustrations/pup_trax.svg';
import kitTraxIllustration from '../assets/illustrations/kit_trax.svg';

const flavorImageMap = {
  'Toasted Marshmallow': toastedMarshmallowImage,
  'Rocky Road': rockyRoadImage,
  'Candy Cane': candyCaneImage,
  'Pup Trax': pupTraxIllustration,
  'Kit Trax': kitTraxIllustration,
  'Vanilla Sweet Cream': sweetCreamVanillaImage,
  'Sweet Corn': sweetCornImage,
  'French Vanilla': frenchVanillaImage,
  Chocolate: chocolateTopImage,
  Strawberry: strawberryTopImage,
  'Strawberry Rhubarb': strawberryRhubarbImage,
  'Funfetti Cake': funfettiCakeImage,
  'Fruit Punch': fruitPunchImage,
  'Carrot Cake': carrotCakeImage,
  'Apple Pie': applePieImage,
  'Banana Cream Pie': bananaCreamPieImage,
  'Butterscotch Creme Brulee': butterscotchCremeBruleeImage,
  'Butter Pecan': butterPecanImage,
  'Mixed Berry': mixedBerryImage,
  'Sea Salt': seaSaltImage,
  Shortbread: shortbreadImage,
  Snickerdoodle: snickerdoodleImage,
  Donut: donutImage,
  'Dulce de Leche': dulceDeLecheImage,
  Hazelnut: hazelnutImage,
  Lemon: lemonTopImage,
  Coconut: coconutTopImage,
  Creamsicle: creamsicleImage,
  Creamcicle: creamsicleImage,
  'Cotton Candy': cottonCandyTopImage,
  Bubblegum: bubblegumImage,
  Cardamom: cardamomImage,
  Cherry: cherryImage,
  Cheesecake: cheeseCakeImage,
  'Chocolate Chocolate Potato Chip': chocolateChocolatePotatoChipImage,
  'Chocolate Chip': chocolateChipImage,
  'Chocolate Graham Cracker Pretzel': chocolateGrahamCrackerPretzelImage,
  'Graham Cracker Pretzel': chocolateGrahamCrackerPretzelImage,
  'Chocolate Raspberry': chocolateRaspberryImage,
  Coffee: coffeeImage,
  Honeycomb: honeycombImage,
  'Oatmeal Raisin': oatmealRaisinImage,
  'Peanut Butter Cup': peanutButterCupImage,
  'Peanut Butter Cookie': peanutButterCookieImage,
  'Peaches and Cream': peachesCreamImage,
  Pistachio: pistachioImage,
  'Pumpkin Spice': pumpkinSpiceImage,
  'Maple Candied Bacon': mapleCandiedBaconImage,
  'Mango Lime': mangoLimeImage,
  Matcha: matchaImage,
  'Key Lime Pie': keyLimePieImage,
  'Moose Tracks': mooseTracksImage,
  Rootbeer: rootbeerImage,
  'Ricotta Fig': ricottaFigImage,
  'Salted Caramel': saltedCaramelImage,
  'Tres Leches': tresLechesImage,
  Turtle: turtleImage,
  'Cookies and Cream': cookiesCreamImage,
  'Cookie Dough': chocolateChipCookieDoughImage,
  'Mint Chocolate Chip': mintChocolateImage,
  'White Chocolate-Macadamia': whiteChocolateMacadamiaImage,
  Affogato: sweetCreamVanillaImage
};

function firstFlavorName(flavor = '') {
  return String(flavor)
    .split(',')
    .map((item) => item.trim())
    .find(Boolean);
}

export function getCartItemImage(item) {
  const customFlavor =
    item.customizations?.takeHomeScoops?.flavors?.[0] ||
    item.customizations?.iceCreamBox?.flavor ||
    item.flavor;
  const flavorKey = firstFlavorName(customFlavor);

  // Cakes and party boxes always show their own picture, whatever flavors they hold.
  if (item.id === 'ice-cream-cake') {
    return cakeIllustration;
  }

  if (item.id === 'ice-cream-sandwiches') {
    return iceCreamSandwichesImage;
  }

  if (item.id === 'homemade-waffle-cones') {
    return waffleConesImage;
  }

  if (item.id === 'party-box') {
    return partyBoxIllustration;
  }

  // Prepacked pints, quarts and half gallons show the packed container
  // (pet flavors have none, so they fall through to their drawing).
  if (item.id === 'take-home') {
    const container = getContainerImage(flavorKey);
    if (container) {
      return container;
    }
  }

  if (flavorKey && flavorImageMap[flavorKey]) {
    return flavorImageMap[flavorKey];
  }

  switch (item.id) {
    case 'take-home':
      return ccImage;
    case 'ice-cream-cake':
      return cakeIllustration;
    case 'take-home-scoops':
      return sweetCreamVanillaImage;
    case 'ice-cream-boxes':
      return honeycombImage;
    case 'party-box':
      return partyBoxIllustration;
    case 'ice-cream-sandwiches':
      return cookiesCreamImage;
    case 'drinks-floats':
      return lemonTopImage;
    default:
      return ccImage;
  }
}
