'use strict';
// Website images the admin can manage. Everything else on the site stays in the HTML.
const HERO_MAX = 10;

const SINGLE_SLOTS = [
  { slot: 'about',                   title: 'About section image',                     fallback: '/image/images.png', widths: [480, 800, 1200] },
  { slot: 'team-managing-director',  title: 'Eng. DUSABEYEZU Vital — Managing Director', fallback: '/image/pas.jpg',    widths: [400, 800] },
  { slot: 'team-technical-director', title: 'Eng. Maurice NIZEYIMANA — Technical Director', fallback: '/image/pas1.jpg', widths: [400, 800] },
];
const HERO_FALLBACK = '/image/les.jpg';
const HERO_WIDTHS = [640, 1280, 1920];

module.exports = { HERO_MAX, SINGLE_SLOTS, HERO_FALLBACK, HERO_WIDTHS };
