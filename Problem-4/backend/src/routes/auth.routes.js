const express = require('express');
const router = express.Router();

const {
  register,
  login,
  getMe,
  getAgencyUsers,
} = require('../controllers/auth.controller');
const validate = require('../middleware/validate.middleware');
const authenticate = require('../middleware/auth.middleware');
const {
  registerSchema,
  loginSchema,
} = require('../validations/auth.validation');

router.post('/register', validate(registerSchema), register);
router.post('/login', validate(loginSchema), login);
router.get('/me', authenticate, getMe);
router.get('/users', authenticate, getAgencyUsers);

module.exports = router;
