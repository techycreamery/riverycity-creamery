// The pictures the website shows for each flavor, and pictures chosen in the back
// office (Products > a flavor > Pictures on the website).
//
// A picture is named by a reference: "asset:<path>" for one built into the website
// (src/assets/<path>), or an uploaded file's address (/api/media/...). A flavor's
// own pictures, until its product chooses some: its photo from the top (below),
// then its packed container (assets/containers), and on phones its scoop cutout.
import { getContainerImage, getScoopImage } from './containerImages';

const ASSETS = Object.fromEntries(
  Object.entries(
    import.meta.glob(['../assets/*.{jpg,jpeg,png}', '../assets/containers/*.png', '../assets/scoops/*.png', '../assets/illustrations/*.svg'], { eager: true, import: 'default' })
  ).map(([path, url]) => [`asset:${path.replace('../assets/', '')}`, url])
);
const REF_BY_URL = Object.fromEntries(Object.entries(ASSETS).map(([ref, url]) => [url, ref]));

// Each flavor's photo from the top, in src/assets.
const TOP_PHOTOS = {
  "Apple Pie": "apple_pie.jpg",
  "Banana Cream Pie": "banana_cream_pie.jpg",
  "Bubblegum": "bubblegum.jpg",
  "Butter Pecan": "butter_pecan.jpg",
  "Butterscotch Creme Brulee": "butterscotch_creme_brulee.jpg",
  "Candy Cane": "candy_cane.jpg",
  "Cardamom": "cardamom.jpg",
  "Carrot Cake": "carrot_cake.jpg",
  "Cheesecake": "cheesecake.jpg",
  "Cherry": "cherry.jpg",
  "Chocolate": "chocolate_top.jpg",
  "Chocolate Chip": "chocolate_chip.jpg",
  "Chocolate Chocolate Potato Chip": "chocolate_chocolate_potato_chip.jpg",
  "Chocolate Graham Cracker Pretzel": "chocolate_graham_cracker_pretzel.jpg",
  "Chocolate Raspberry": "chocolate_raspberry.jpg",
  "Coconut": "coconut_top.jpg",
  "Coffee": "coffee.jpg",
  "Cookie Dough": "chocolate_chip_cookie_dough.jpg",
  "Cookies and Cream": "cookes_cream_top.jpg",
  "Cotton Candy": "cotton_candy_top.jpg",
  "Creamsicle": "creamsicle.jpg",
  "Donut": "donut.jpg",
  "Dulce de Leche": "dulce_de_leche.jpg",
  "French Vanilla": "french_vanilla.jpg",
  "Fruit Punch": "fruit_punch.jpg",
  "Funfetti Cake": "funfetti_cake.jpg",
  "Hazelnut": "hazelnut.jpg",
  "Honeycomb": "honeycomb.jpg",
  "Key Lime Pie": "key_lime_pie.jpg",
  "Lemon": "lemon_top_1.jpg",
  "Mango Lime": "mango_lime.jpg",
  "Maple Candied Bacon": "maple_candied_bacon.jpg",
  "Matcha": "matcha.jpg",
  "Mint Chocolate Chip": "mint_chocolate_top.jpg",
  "Mixed Berry": "mixed_berry.jpg",
  "Moose Tracks": "moose_tracks.jpg",
  "Oatmeal Raisin": "oatmeal_raisin.jpg",
  "Peaches and Cream": "peaches_cream.jpg",
  "Peanut Butter Cookie": "peanut_butter_cookie.jpg",
  "Peanut Butter Cup": "peanut_butter_cup.jpg",
  "Pistachio": "pistachio.jpg",
  "Pumpkin Spice": "pumpkin_spice.jpg",
  "Ricotta Fig": "ricotta_fig.jpg",
  "Rocky Road": "rocky_road.jpg",
  "Rootbeer": "rootbeer.jpg",
  "Salted Caramel": "salted_caramel.jpg",
  "Sea Salt": "sea_salt_top.jpg",
  "Shortbread": "shortbread.jpg",
  "Snickerdoodle": "snickerdoodle.jpg",
  "Strawberry": "strawberry_hearts.jpg",
  "Strawberry Rhubarb": "strawberry_rhubarb.jpg",
  "Sweet Corn": "sweet_corn.jpg",
  "Toasted Marshmallow": "toasted_marshmallow.jpg",
  "Tres Leches": "tres_leches.jpg",
  "Turtle": "turtle.jpg",
  "Vanilla Sweet Cream": "sweet_cream_vanilla.png",
  "White Chocolate-Macadamia": "white_chocolate_macadamia.jpg"
};

// Pet flavors have a drawing and no container photo.
const PET_DRAWINGS = { 'Pup Trax': 'illustrations/pup_trax.svg', 'Kit Trax': 'illustrations/kit_trax.svg' };

// The stand-in tub for flavors without a picture of their own.
export const STAND_IN_PHOTO = 'asset:containers/vanilla_sweet_cream.png';

// A reference as a picture address ('' when it isn't one we have).
export function photoUrl(ref) {
  const text = String(ref || '');
  if (text.startsWith('asset:')) return ASSETS[text] || '';
  if (/^\/api\/media\/[a-f0-9]{32}\.(jpg|png|webp|gif)$/.test(text)) return text;
  if (/^[a-f0-9]{32}\.(jpg|png|webp|gif)$/.test(text)) return `/api/media/${text}`;
  return '';
}

// Cutouts (scoops, containers, drawings, see-through PNGs) sit on the card's cream
// background; photos fill the card.
export function isCutout(ref) {
  return /^asset:(scoops|containers|illustrations)\//.test(ref) || /\.(png|webp|svg)$/i.test(ref);
}

const refOf = (url) => REF_BY_URL[url] || '';

// The website's own pictures for a flavor, as references, as its card shows
// them: the scoop cutout (or the container) first, then, for flavors with a
// photo from the top, the container on hover.
export function defaultFlavorPhotos(name) {
  if (PET_DRAWINGS[name]) return [`asset:${PET_DRAWINGS[name]}`];
  const container = refOf(getContainerImage(name));
  const main = refOf(getScoopImage(name)) || container || STAND_IN_PHOTO;
  const hover = TOP_PHOTOS[name] ? container || STAND_IN_PHOTO : '';
  return [...new Set([main, hover].filter(Boolean))];
}

// Other built-in pictures of a flavor, offered in the back office: its photo
// from the top and its container.
export function extraFlavorPhotos(name) {
  return [TOP_PHOTOS[name] ? `asset:${TOP_PHOTOS[name]}` : '', refOf(getContainerImage(name))].filter(Boolean);
}

// What a flavor's card shows. Its own pictures (exactly as before products
// could choose them) or the product's chosen ones, in order:
//   defaultImage  fills the card (desktop and phone) unless phoneImage is set
//   phoneImage    a cutout shown on the cream background instead
//   hoverImage    shown when pointed at (hover style)
//   carousel      [{ src, cutout }] (carousel style)
// status: the flavor's product settings from the server, if it has one.
export function flavorCardPhotos(name, status) {
  const chosen = (status?.photos || []).filter((ref) => photoUrl(ref));
  if (chosen.length) {
    const style = chosen.length > 2 || status.photoStyle === 'carousel' ? 'carousel' : 'hover';
    if (style === 'carousel' && chosen.length > 1) {
      return { defaultImage: photoUrl(chosen[0]), hoverImage: null, phoneImage: null, carousel: chosen.map((ref) => ({ src: photoUrl(ref), cutout: isCutout(ref) })) };
    }
    return {
      defaultImage: photoUrl(chosen[0]),
      phoneImage: isCutout(chosen[0]) ? photoUrl(chosen[0]) : null,
      hoverImage: chosen[1] ? photoUrl(chosen[1]) : null,
      carousel: null
    };
  }
  if (PET_DRAWINGS[name]) return { defaultImage: ASSETS[`asset:${PET_DRAWINGS[name]}`], hoverImage: null, phoneImage: null, carousel: null };
  const container = getContainerImage(name);
  const photo = TOP_PHOTOS[name] ? ASSETS[`asset:${TOP_PHOTOS[name]}`] : '';
  const stand = ASSETS[STAND_IN_PHOTO];
  const phoneImage = getScoopImage(name) || container || null;
  if (!photo) return { defaultImage: container || stand, hoverImage: null, phoneImage, carousel: null };
  return { defaultImage: photo, hoverImage: container || stand, phoneImage, carousel: null };
}
