'use strict';
const router = require('express').Router();
const ctrl = require('../controllers/contactController');
const { requireAdmin } = require('../middleware/auth');
const { contactRules, handleValidation } = require('../middleware/validators');
const { contactLimiter } = require('../middleware/rateLimiter');

router.post('/contact', contactLimiter, contactRules, handleValidation, ctrl.submitContact);

router.get('/admin/dashboard', requireAdmin, ctrl.getDashboardStats);
router.get('/admin/messages', requireAdmin, ctrl.listMessages);
router.get('/admin/messages/:id', requireAdmin, ctrl.getMessage);
router.patch('/admin/messages/:id', requireAdmin, ctrl.updateMessage);
router.delete('/admin/messages/:id', requireAdmin, ctrl.deleteMessage);

module.exports = router;
