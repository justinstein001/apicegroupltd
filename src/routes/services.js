'use strict';
const router = require('express').Router();
const ctrl = require('../controllers/serviceController');
const { mediaFiles, verifyFiles } = require('../middleware/upload');
const { requireAdmin } = require('../middleware/auth');
const { MAX_PHOTOS_PER_SERVICE } = require('../utils/services');

router.get('/services', ctrl.publicServices);

router.get('/admin/services', requireAdmin, ctrl.adminServices);
router.post('/admin/services/:key/photos', requireAdmin, ...mediaFiles('photos', MAX_PHOTOS_PER_SERVICE), verifyFiles({ imagesOnly: true }), ctrl.uploadServicePhotos);
router.put('/admin/services/:key/photos/:id', requireAdmin, ...mediaFiles('photo', 1), verifyFiles({ imagesOnly: true }), ctrl.replaceServicePhoto);
router.patch('/admin/services/:key/photos/:id/primary', requireAdmin, ctrl.makePrimary);
router.delete('/admin/services/:key/photos/:id', requireAdmin, ctrl.deleteServicePhoto);

module.exports = router;
