'use strict';
const router = require('express').Router();
const ctrl = require('../controllers/projectController');
const { mediaFiles, verifyFiles } = require('../middleware/upload');
const { requireAdmin } = require('../middleware/auth');
const { projectRules, handleValidation } = require('../middleware/validators');

// Public
router.get('/projects', ctrl.listProjects);
router.get('/projects/:id', ctrl.getProject);

// Admin — authentication runs before the upload is accepted
const upload = [requireAdmin, ...mediaFiles('media', 20), verifyFiles(), projectRules, handleValidation];
router.get('/admin/projects', requireAdmin, ctrl.adminListProjects);
router.get('/admin/projects/:id', requireAdmin, ctrl.adminGetProject);
router.post('/admin/projects', upload, ctrl.createProject);
router.put('/admin/projects/:id', upload, ctrl.updateProject);
router.delete('/admin/projects/:id', requireAdmin, ctrl.deleteProject);

module.exports = router;
