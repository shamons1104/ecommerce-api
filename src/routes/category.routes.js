'use strict';
const router = require('express').Router();
const ctrl = require('../controllers/category.controller');
const validate = require('../middlewares/validate');
const { authenticate, optionalAuth, authorize } = require('../middlewares/auth');
const { ROLES } = require('../models/constants');
const v = require('../validators/category.validator');

const adminOnly = [authenticate, authorize(ROLES.ADMIN)];

// public reads (admins additionally see inactive categories)
router.get('/tree', optionalAuth, validate(v.tree), ctrl.tree);
router.get('/', optionalAuth, validate(v.list), ctrl.list);
router.get('/:id', optionalAuth, validate(v.getById), ctrl.getById);

router.post('/', adminOnly, validate(v.create), ctrl.create);
router.patch('/:id', adminOnly, validate(v.update), ctrl.update);
router.delete('/:id', adminOnly, validate(v.getById), ctrl.remove);

module.exports = router;
