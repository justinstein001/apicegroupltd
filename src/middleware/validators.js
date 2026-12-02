'use strict';
const { body, validationResult } = require('express-validator');

function handleValidation(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    const first = errors.array()[0];
    return res.status(422).json({ error: first.msg || 'Validation failed', details: errors.array() });
  }
  next();
}

const projectRules = [
  body('name').trim().notEmpty().withMessage('Project name is required').isLength({ max: 255 }).withMessage('Project name is too long'),
  body('description').optional().trim().isLength({ max: 10000 }).withMessage('Description is too long'),
  body('category').optional().trim().isIn(['residential', 'commercial', 'institutional', 'infrastructure', 'general']).withMessage('Invalid category'),
];

const contactRules = [
  body('name').trim().notEmpty().withMessage('Name is required').isLength({ max: 255 }),
  body('email').trim().toLowerCase().isEmail().withMessage('Valid email is required'),
  body('phone').optional().trim().isLength({ max: 50 }),
  body('subject').optional().trim().isLength({ max: 255 }),
  body('message').trim().notEmpty().withMessage('Message is required').isLength({ min: 10, max: 5000 }).withMessage('Message must be 10–5000 characters'),
];

const loginRules = [
  body('email').trim().toLowerCase().isEmail().withMessage('Valid email is required'),
  body('password').notEmpty().withMessage('Password is required'),
];

module.exports = { handleValidation, projectRules, contactRules, loginRules };
