'use strict';
const router = require('express').Router();
const ctrl = require('../controllers/auth.controller');
const validate = require('../middlewares/validate');
const v = require('../validators/auth.validator');
const { authLimiter } = require('../middlewares/rateLimit');

router.post('/register', authLimiter, validate(v.register), ctrl.register);
router.post('/login', authLimiter, validate(v.login), ctrl.login);

module.exports = router;
