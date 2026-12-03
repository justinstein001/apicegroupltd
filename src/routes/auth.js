'use strict';
const router = require('express').Router();
const ctrl = require('../controllers/authController');
const { requireAdmin } = require('../middleware/auth');
const { loginRules, handleValidation } = require('../middleware/validators');
const { authLimiter } = require('../middleware/rateLimiter');

router.post('/login', authLimiter, loginRules, handleValidation, ctrl.login);
router.post('/logout', ctrl.logout);
router.get('/me', requireAdmin, ctrl.me);
router.post('/change-password', requireAdmin, ctrl.changePassword);

module.exports = router;
