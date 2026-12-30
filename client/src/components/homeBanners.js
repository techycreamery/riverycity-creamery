// The home page's banners as they come with the website: pictures (drawn in
// marketing/banners) and words. Staff can change any of it, or add banners, in the
// back office (Website → Banners); the server keeps only their changes, and the
// functions below put the two together. Dates are in bannerDates.js.
import { bannerIdOn } from './bannerDates';
import scoopCollage from '../assets/scoop_collage.jpg';
import holidayWreath from '../assets/holiday_wreath.jpg';
import newYearClock from '../assets/new_year_clock.jpg';
import winterSnowman from '../assets/winter_snowman.jpg';
import valentineHeart from '../assets/valentine_heart.jpg';
import stPatricksShamrock from '../assets/st_patricks_shamrock.jpg';
import easterEgg from '../assets/easter_egg.jpg';
import springUmbrella from '../assets/spring_umbrella.jpg';
import mothersDayBouquet from '../assets/mothers_day_bouquet.jpg';
import memorialDayStar from '../assets/memorial_day_star.jpg';
import fathersDayTie from '../assets/fathers_day_tie.jpg';
import july4Flag from '../assets/july_4_flag.jpg';
import summerSun from '../assets/summer_sun.jpg';
import laborDayCone from '../assets/labor_day_cone.jpg';
import pumpkinSpiceMug from '../assets/pumpkin_spice_mug.jpg';
import halloweenPail from '../assets/halloween_pail.jpg';
import thanksgivingTurkey from '../assets/thanksgiving_turkey.jpg';

export const BUILT_IN = {
  standard: {
    name: 'Everyday',
    image: scoopCollage,
    imageAlt: 'A collage of Steel Barrel Creamery ice cream scoops',
    eyebrow: 'Made in Missoula',
    title: 'Ice cream made here, ready to take home',
    copy: 'Pints, custom ice cream cakes, and party boxes, ordered online for pickup or local delivery.',
    primary: { href: '/order', label: 'Start Order' },
    secondary: { href: '/scoop-shops', label: 'Hours & Location' }
  },
  holiday: {
    name: 'Holidays',
    image: holidayWreath,
    imageAlt: 'Steel Barrel Creamery ice cream scoops arranged in a holly wreath',
    eyebrow: 'Holiday orders are open',
    title: 'Make the holidays a little sweeter',
    copy: 'Ice cream cakes, party boxes, and pints for family gatherings and holiday parties, ready for pickup or local delivery in Missoula.',
    primary: { href: '/order?filter=Holiday', label: 'Order for the Holidays!' },
    secondary: { href: '/order?filter=Cakes', label: 'Build a Holiday Cake' }
  },
  newYear: {
    name: 'New Year’s',
    image: newYearClock,
    imageAlt: 'A clock at five minutes to midnight, with twelve Steel Barrel Creamery ice cream scoops for the hours',
    eyebrow: 'Happy New Year',
    title: 'Start the new year with a scoop',
    copy: 'Pints, party boxes, and custom ice cream cakes for ringing in the new year, ready for pickup or local delivery in Missoula.',
    primary: { href: '/order', label: 'Order for the New Year' },
    secondary: { href: '/order?filter=Party%20Boxes', label: 'Get a Party Box' }
  },
  winter: {
    name: 'Winter',
    image: winterSnowman,
    imageAlt: 'Three snowmen made of Steel Barrel Creamery ice cream scoops, in hats and scarves, on a snowy hill',
    eyebrow: 'Winter in Missoula',
    title: 'It’s always ice cream weather',
    copy: 'Stay in and stock the freezer: pints, custom ice cream cakes, and party boxes, ready for pickup or local delivery in Missoula.',
    primary: { href: '/order?filter=Prepackaged', label: 'Stock the Freezer' },
    secondary: { href: '/order?filter=Party%20Boxes', label: 'Get a Party Box' }
  },
  valentine: {
    name: 'Valentine’s Day',
    image: valentineHeart,
    imageAlt: 'Steel Barrel Creamery ice cream scoops arranged in a heart on a lace-edged valentine',
    eyebrow: "Valentine's Day",
    title: 'Say it with ice cream',
    copy: "Custom ice cream cakes with your own message, and pints of their favorite flavor, ready for pickup or local delivery in Missoula.",
    primary: { href: '/order?filter=Cakes', label: 'Build Their Cake' },
    secondary: { href: '/order?filter=Prepackaged', label: 'Pick Their Favorite Pint' }
  },
  stPatricks: {
    name: 'St. Patrick’s Day',
    image: stPatricksShamrock,
    imageAlt: 'Steel Barrel Creamery ice cream scoops arranged on a three-leaf shamrock',
    eyebrow: "St. Patrick's Day",
    title: "Lucky you, there's ice cream",
    copy: "Pints, party boxes, and custom ice cream cakes for your St. Patrick's Day get-together, ready for pickup or local delivery in Missoula.",
    primary: { href: '/order', label: 'Start Your Order' },
    secondary: { href: '/order?filter=Prepackaged', label: 'Pick a Pint' }
  },
  easter: {
    name: 'Easter',
    image: easterEgg,
    imageAlt: 'A decorated Easter egg striped with rows of Steel Barrel Creamery ice cream scoops',
    eyebrow: 'Easter',
    title: 'Bring dessert to Easter dinner',
    copy: 'Custom ice cream cakes, party boxes, and pints for the whole family, ready for pickup or local delivery in Missoula.',
    primary: { href: '/order?filter=Cakes', label: 'Build an Easter Cake' },
    secondary: { href: '/order?filter=Party%20Boxes', label: 'Get a Party Box' }
  },
  spring: {
    name: 'Spring',
    image: springUmbrella,
    imageAlt: 'An umbrella covered in Steel Barrel Creamery ice cream scoops in a spring rain, with a scoop in each rain boot',
    eyebrow: 'Spring in Missoula',
    title: 'Rain or shine, grab a scoop',
    copy: 'Pints for a rainy evening in, party boxes and custom cakes for the first sunny weekend, ready for pickup or local delivery in Missoula.',
    primary: { href: '/order', label: 'Start Your Order' },
    secondary: { href: '/scoop-shops', label: 'Hours & Location' }
  },
  mothersDay: {
    name: 'Mother’s Day',
    image: mothersDayBouquet,
    imageAlt: 'A bouquet of paper flowers with Steel Barrel Creamery ice cream scoops for centers',
    eyebrow: "Mother's Day",
    title: 'Flowers are nice. Bring ice cream',
    copy: 'A custom ice cream cake with your own message, or pints of her favorite flavors, ready for pickup or local delivery in Missoula.',
    primary: { href: '/order?filter=Cakes', label: "Build Mom's Cake" },
    secondary: { href: '/order?filter=Prepackaged', label: 'Pick Her Favorite Pint' }
  },
  memorialDay: {
    name: 'Memorial Day',
    image: memorialDayStar,
    imageAlt: 'Steel Barrel Creamery ice cream scoops arranged on a white star under red, white, and blue bunting',
    eyebrow: 'Memorial Day weekend',
    title: 'Remembering together',
    copy: 'However your family spends the day, we have pints, party boxes, and ice cream cakes to share, ready for pickup or local delivery in Missoula.',
    primary: { href: '/order', label: 'Start Your Order' },
    secondary: { href: '/order?filter=Party%20Boxes', label: 'Get a Party Box' }
  },
  fathersDay: {
    name: 'Father’s Day',
    image: fathersDayTie,
    imageAlt: 'A striped necktie lined with Steel Barrel Creamery ice cream scoops, with two more in the shirt pocket',
    eyebrow: "Father's Day",
    title: 'Better than another tie',
    copy: 'A custom ice cream cake with your own message, or pints of his favorite flavors, ready for pickup or local delivery in Missoula.',
    primary: { href: '/order?filter=Cakes', label: "Build Dad's Cake" },
    secondary: { href: '/order?filter=Prepackaged', label: 'Pick His Favorite Pint' }
  },
  july4: {
    name: 'July 4th',
    image: july4Flag,
    imageAlt: 'An American flag with stripes made of Steel Barrel Creamery ice cream scoops, with fireworks behind it',
    eyebrow: 'Fourth of July',
    title: 'Cool off before the fireworks',
    copy: 'Party boxes, ice cream cakes, and pints for the cookout, ready for pickup or local delivery in Missoula.',
    primary: { href: '/order?filter=Party%20Boxes', label: 'Get a Party Box' },
    secondary: { href: '/order?filter=Cakes', label: 'Build a Cake' }
  },
  summer: {
    name: 'Summer',
    image: summerSun,
    imageAlt: 'A smiling sun in sunglasses ringed with Steel Barrel Creamery ice cream scoops, over blue waves',
    eyebrow: 'Summer in Missoula',
    title: "It's ice cream weather",
    copy: 'Pints for the freezer, party boxes for the backyard, and custom cakes for summer birthdays, ready for pickup or local delivery in Missoula.',
    primary: { href: '/order', label: 'Start Your Order' },
    secondary: { href: '/scoop-shops', label: 'Hours & Location' }
  },
  laborDay: {
    name: 'Labor Day',
    image: laborDayCone,
    imageAlt: 'A waffle cone stacked with seven Steel Barrel Creamery scoops in front of a mountain sunset',
    eyebrow: 'Labor Day weekend',
    title: 'One more scoop of summer',
    copy: 'Party boxes, pints, and ice cream cakes for the long weekend, ready for pickup or local delivery in Missoula.',
    primary: { href: '/order?filter=Party%20Boxes', label: 'Get a Party Box' },
    secondary: { href: '/order?filter=Prepackaged', label: 'Pick a Pint' }
  },
  pumpkinSpice: {
    name: 'Pumpkin Spice',
    image: pumpkinSpiceMug,
    imageAlt: 'A big mug piled with scoops of Steel Barrel Creamery pumpkin spice ice cream, with cinnamon sticks and small pumpkins',
    eyebrow: 'Fall flavors',
    title: "It's pumpkin spice season",
    copy: 'Pumpkin ice cream with cinnamon, nutmeg, and fall spices, along with the rest of our fall flavors, ready for pickup or local delivery in Missoula.',
    primary: { href: '/order?filter=Seasonal', label: 'Shop Fall Flavors' },
    secondary: { href: '/order?filter=Cakes', label: 'Build a Cake' }
  },
  halloween: {
    name: 'Halloween',
    image: halloweenPail,
    imageAlt: 'A jack-o-lantern pail piled with Steel Barrel Creamery ice cream scoops under a full moon',
    eyebrow: 'Halloween',
    title: 'Skip the tricks, get the treats',
    copy: 'Party boxes, custom ice cream cakes, and pints for spooky get-togethers, ready for pickup or local delivery in Missoula.',
    primary: { href: '/order?filter=Party%20Boxes', label: 'Get a Party Box' },
    secondary: { href: '/order?filter=Cakes', label: 'Build a Halloween Cake' }
  },
  thanksgiving: {
    name: 'Thanksgiving',
    image: thanksgivingTurkey,
    imageAlt: 'A turkey made of Steel Barrel Creamery ice cream scoops, with a scoop on each tail feather',
    eyebrow: 'Thanksgiving',
    title: 'Save room for ice cream',
    copy: 'Pints to go with the pie, and ice cream cakes and party boxes for a full table, ready for pickup or local delivery in Missoula.',
    primary: { href: '/order?filter=Prepackaged', label: 'Order for Thanksgiving' },
    secondary: { href: '/order?filter=Cakes', label: 'Build a Cake' }
  }
};

// A saved picture: 'builtin:<banner id>' is one of the website's own.
export function bannerImage(ref) {
  const builtIn = String(ref || '').match(/^builtin:(\w+)$/);
  return builtIn ? BUILT_IN[builtIn[1]]?.image || BUILT_IN.standard.image : ref || '';
}

// A built-in banner's words and picture, in the shape the server keeps.
export function builtInContent(id) {
  const { image: _image, name: _name, ...content } = BUILT_IN[id];
  return { image: `builtin:${id}`, ...content };
}

// What a banner says now: the website's own words with staff's changes on top.
export function bannerContent(id, saved = []) {
  const change = saved.find((banner) => banner.id === id);
  if (change?.extra) return change.content;
  return { ...builtInContent(id), ...(change?.content || {}) };
}

// The built-in picture a banner shows, if it's one of ours (each has its own small
// animation, BannerMotion.jsx); an uploaded picture has none.
export const builtInPicture = (image) => Object.keys(BUILT_IN).find((id) => BUILT_IN[id].image === image) || '';

// Ready for <HeroBanner>.
export const toHero = (content) => ({ ...content, image: bannerImage(content.image) });

export function heroOn(date = new Date(), saved = []) {
  return toHero(bannerContent(bannerIdOn(date, saved), saved));
}
