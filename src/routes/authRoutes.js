const express = require('express');
const { register, login, getMe } = require('../controllers/authController');
const { protect } = require('../middleware/authMiddleware');

const router = express.Router();

// Public routes (no token required)
router.post('/register', register);
router.post('/login', login);

// Protected route (requires valid Bearer JWT)
router.get('/me', protect, getMe);

module.exports = router;

