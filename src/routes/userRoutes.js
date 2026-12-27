const express = require('express');
const {
  getMyProfile,
  updateMyProfile,
  deleteMyAccount,
} = require('../controllers/userController');
const { protect } = require('../middleware/authMiddleware');

const router = express.Router();

// Every user-profile endpoint requires authentication
router.use(protect);

router
  .route('/me')
  .get(getMyProfile)
  .put(updateMyProfile)
  .delete(deleteMyAccount);

module.exports = router;

