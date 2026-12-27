const express = require('express');
const {
  createComplaint,
  getComplaints,
  getComplaintById,
  updateComplaint,
  deleteComplaint,
  assignComplaint,
  updateComplaintStatus,
} = require('../controllers/complaintController');
const { protect, authorize } = require('../middleware/authMiddleware');
const validateObjectId = require('../middleware/validateObjectId');
const { ROLES } = require('../utils/constants');

const router = express.Router();

// Every complaint route requires authentication
router.use(protect);

// CRUD routes
router
  .route('/')
  .post(authorize(ROLES.STUDENT, ROLES.ADMIN), createComplaint)
  .get(getComplaints);

router
  .route('/:id')
  .get(validateObjectId('id'), getComplaintById)
  .put(validateObjectId('id'), authorize(ROLES.STUDENT, ROLES.ADMIN), updateComplaint)
  .delete(validateObjectId('id'), authorize(ROLES.STUDENT, ROLES.ADMIN), deleteComplaint);

// Workflow routes
router.put(
  '/:id/assign',
  validateObjectId('id'),
  authorize(ROLES.STAFF, ROLES.ADMIN),
  assignComplaint
);

router.put(
  '/:id/status',
  validateObjectId('id'),
  authorize(ROLES.STAFF, ROLES.ADMIN),
  updateComplaintStatus
);

module.exports = router;

