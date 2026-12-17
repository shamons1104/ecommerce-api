'use strict';
const router = require('express').Router();
const ctrl = require('../controllers/user.controller');
const validate = require('../middlewares/validate');
const { authenticate, authorize } = require('../middlewares/auth');
const { ROLES } = require('../models/constants');
const v = require('../validators/user.validator');

router.use(authenticate);

// own profile (any authenticated user) — declared before "/:id"
router.get('/me', ctrl.getMe);
router.patch('/me', validate(v.updateProfile), ctrl.updateMe);
router.patch('/me/password', validate(v.changePassword), ctrl.changePassword);

// admin only
router.use(authorize(ROLES.ADMIN));
router.get('/', validate(v.list), ctrl.list);
router.get('/:id', validate(v.getById), ctrl.getById);
router.patch('/:id/status', validate(v.setStatus), ctrl.setStatus);
router.patch('/:id/role', validate(v.setRole), ctrl.setRole);

module.exports = router;
