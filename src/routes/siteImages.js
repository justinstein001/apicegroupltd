'use strict';
const router = require('express').Router();
const ctrl = require('../controllers/siteImageController');
const { mediaFiles, verifyFiles } = require('../middleware/upload');
const { requireAdmin } = require('../middleware/auth');
const { HERO_MAX } = require('../utils/siteImages');

const photos = (field, max) => [requireAdmin, ...mediaFiles(field, max), verifyFiles({ imagesOnly: true })];

router.get('/site-images', ctrl.publicImages);

router.get('/admin/site-images', requireAdmin, ctrl.adminImages);

// Hero slider
router.post('/admin/site-images/hero', photos('images', HERO_MAX), ctrl.addHero);
router.put('/admin/site-images/hero/:id', photos('image', 1), ctrl.replaceHero);
router.patch('/admin/site-images/hero/:id', requireAdmin, ctrl.updateHero);
router.delete('/admin/site-images/hero/:id', requireAdmin, ctrl.deleteHero);

// About image and team photos
router.put('/admin/site-images/:slot', photos('image', 1), ctrl.putSlot);
router.delete('/admin/site-images/:slot', requireAdmin, ctrl.deleteSlot);

module.exports = router;
