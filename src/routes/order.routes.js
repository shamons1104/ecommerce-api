'use strict';
const router = require('express').Router();
const ctrl = require('../controllers/order.controller');
const validate = require('../middlewares/validate');
const { authenticate, authorize } = require('../middlewares/auth');
const { ROLES } = require('../models/constants');
const v = require('../validators/order.validator');

router.use(authenticate);

router.post('/', authorize(ROLES.CUSTOMER), validate(v.create), ctrl.create);
router.get('/', validate(v.list), ctrl.list); // customer: own orders, admin: all
router.get('/:id', validate(v.getById), ctrl.getById);
router.post('/:id/cancel', authorize(ROLES.CUSTOMER), validate(v.cancel), ctrl.cancel);
router.patch('/:id/status', authorize(ROLES.ADMIN), validate(v.updateStatus), ctrl.updateStatus);

module.exports = router;
