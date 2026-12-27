const express = require('express');
const {
  getDashboardStats,
  getAllComplaints,
  getAllUsers,
  updateUserRole,
  deleteUser,
} = require('../controllers/adminController');
const { protect, authorize } = require('../middleware/authMiddleware');
const validateObjectId = require('../middleware/validateObjectId');
const { ROLES } = require('../utils/constants');

const router = express.Router();

// All admin routes require BOTH authentication (protect) and admin role (authorize)
router.use(protect, authorize(ROLES.ADMIN));

router.get('/dashboard', getDashboardStats);
router.get('/complaints', getAllComplaints);
router.get('/users', getAllUsers);
router.patch('/users/:id/role', validateObjectId('id'), updateUserRole);
router.delete('/users/:id', validateObjectId('id'), deleteUser);

module.exports = router;

