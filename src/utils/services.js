'use strict';
// The six services shown on the website. Titles/text live in the website itself;
// this list only defines which services can receive photos from the admin panel.
const SERVICES = [
  { key: 'construction',   title: 'Construction Services' },
  { key: 'design',         title: 'Engineering Design' },
  { key: 'supervision',    title: 'Project Supervision' },
  { key: 'management',     title: 'Project Management' },
  { key: 'consultancy',    title: 'Engineering Consultancy' },
  { key: 'infrastructure', title: 'Infrastructure Development' },
];
const SERVICE_KEYS = SERVICES.map(s => s.key);
const MAX_PHOTOS_PER_SERVICE = 4;   // the service window has room for one large image and up to three supporting ones
const MIN_PHOTOS_PER_SERVICE = 1;

module.exports = { SERVICES, SERVICE_KEYS, MAX_PHOTOS_PER_SERVICE, MIN_PHOTOS_PER_SERVICE };
