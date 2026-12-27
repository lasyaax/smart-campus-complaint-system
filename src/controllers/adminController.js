const Complaint = require('../models/Complaint');
const User = require('../models/User');
const {
  CATEGORIES,
  PRIORITIES,
  ROLES,
  ROLE_VALUES,
  STATUSES,
  STATUS_VALUES,
  normalizeRole,
} = require('../utils/constants');
const { buildComplaintQuery } = require('../utils/complaintQuery');

/**
 * Helper to turn MongoDB $group output ([{ _id, count }]) into a complete
 * key-value map with zeros for missing enum values.
 */
const toCountMap = (rows, allowedKeys) => {
  const map = {};
  allowedKeys.forEach((key) => {
    map[key] = 0;
  });
  rows.forEach((row) => {
    if (row._id !== null && row._id !== undefined) {
      map[row._id] = row.count;
    }
  });
  return map;
};

/**
 * @desc    Admin dashboard analytics using MongoDB Aggregation Pipeline ($facet + $group)
 * @route   GET /api/admin/dashboard
 * @access  Private (admin only)
 */
const getDashboardStats = async (_req, res, next) => {
  try {
    // $facet executes multiple aggregation pipelines over the same collection in one DB query
    const [stats] = await Complaint.aggregate([
      {
        $facet: {
          total: [{ $count: 'count' }],
          byStatus: [{ $group: { _id: '$status', count: { $sum: 1 } } }],
          byCategory: [
            { $group: { _id: '$category', count: { $sum: 1 } } },
            { $sort: { count: -1 } },
          ],
          byPriority: [{ $group: { _id: '$priority', count: { $sum: 1 } } }],
          byAssignedStaff: [
            { $match: { assignedStaff: { $ne: null } } },
            { $group: { _id: '$assignedStaff', count: { $sum: 1 } } },
          ],
        },
      },
    ]);

    const recentComplaints = await Complaint.find()
      .sort({ createdAt: -1 })
      .limit(5)
      .populate('studentId', 'name email department')
      .populate('assignedStaff', 'name email department');

    const totalComplaints = stats.total[0]?.count || 0;
    const statusBreakdown = toCountMap(stats.byStatus, STATUS_VALUES);
    const categoryBreakdown = toCountMap(stats.byCategory, CATEGORIES);
    const priorityBreakdown = toCountMap(stats.byPriority, PRIORITIES);

    const userCounts = await User.aggregate([
      { $group: { _id: '$role', count: { $sum: 1 } } },
    ]);
    const usersByRole = Object.fromEntries(ROLE_VALUES.map((role) => [role, 0]));
    userCounts.forEach((row) => {
      const role = normalizeRole(row._id);
      if (Object.hasOwn(usersByRole, role)) usersByRole[role] += row.count;
    });

    res.status(200).json({
      success: true,
      data: {
        summary: {
          totalComplaints,
          pendingComplaints: statusBreakdown[STATUSES.PENDING],
          assignedComplaints: statusBreakdown[STATUSES.ASSIGNED],
          inProgressComplaints: statusBreakdown[STATUSES.IN_PROGRESS],
          resolvedComplaints: statusBreakdown[STATUSES.RESOLVED],
          rejectedComplaints: statusBreakdown[STATUSES.REJECTED],
        },
        byStatus: statusBreakdown,
        byCategory: categoryBreakdown,
        byPriority: priorityBreakdown,
        usersByRole,
        staffAssignments: stats.byAssignedStaff.map((row) => ({
          staffId: row._id.toString(),
          count: row.count,
        })),
        recentComplaints,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Admin view of all complaints with search, filters, sorting, and pagination
 * @route   GET /api/admin/complaints
 * @access  Private (admin only)
 */
const getAllComplaints = async (req, res, next) => {
  try {
    const { filter, sort, page, limit, skip } = buildComplaintQuery(req.query);

    const [complaints, total] = await Promise.all([
      Complaint.find(filter)
        .sort(sort)
        .skip(skip)
        .limit(limit)
        .populate('studentId', 'name email department role')
        .populate('assignedStaff', 'name email department role'),
      Complaint.countDocuments(filter),
    ]);

    res.status(200).json({
      success: true,
      count: complaints.length,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      },
      data: complaints,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    List users (supports ?role=staff or ?role=student for assignment dropdowns)
 * @route   GET /api/admin/users
 * @access  Private (admin only)
 */
const getAllUsers = async (req, res, next) => {
  try {
    const filter = {};

    if (req.query.role) {
      if (!ROLE_VALUES.includes(req.query.role)) {
        return res.status(400).json({
          success: false,
          message: `Invalid role filter. Allowed values: ${ROLE_VALUES.join(', ')}.`,
        });
      }
      filter.role = { $in: [req.query.role, req.query.role.toLowerCase()] };
    }

    const users = await User.find(filter).select('-password').sort({ createdAt: -1 });

    res.status(200).json({
      success: true,
      count: users.length,
      data: users,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Promote/update a user's role (e.g., student -> staff)
 * @route   PATCH /api/admin/users/:id/role
 * @access  Private (admin only)
 */
const updateUserRole = async (req, res, next) => {
  try {
    const { role } = req.body;

    if (!role || !ROLE_VALUES.includes(role)) {
      return res.status(400).json({
        success: false,
        message: `Valid role is required. Allowed values: ${ROLE_VALUES.join(', ')}.`,
      });
    }

    if (req.params.id === req.user._id.toString() && role !== ROLES.ADMIN) {
      return res.status(400).json({
        success: false,
        message: 'Admins cannot demote their own account.',
      });
    }

    const existingUser = await User.findById(req.params.id).select('role');
    if (!existingUser) {
      return res.status(404).json({
        success: false,
        message: 'User not found.',
      });
    }

    // If demoting a staff member, unassign their open complaints so none stay assigned to a non-staff user
    if (existingUser.role === ROLES.STAFF && role !== ROLES.STAFF) {
      await Promise.all([
        Complaint.updateMany(
          { assignedStaff: existingUser._id, status: STATUSES.ASSIGNED },
          { $set: { assignedStaff: null, status: STATUSES.PENDING } }
        ),
        Complaint.updateMany(
          { assignedStaff: existingUser._id, status: STATUSES.IN_PROGRESS },
          { $set: { assignedStaff: null } }
        ),
      ]);
    }

    const user = await User.findByIdAndUpdate(
      req.params.id,
      { role },
      { new: true, runValidators: true }
    ).select('-password');

    res.status(200).json({
      success: true,
      message: `User role updated to '${role}'.`,
      data: user,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Delete a user account (admin cannot delete themselves)
 * @route   DELETE /api/admin/users/:id
 * @access  Private (admin only)
 */
const deleteUser = async (req, res, next) => {
  try {
    if (req.params.id === req.user._id.toString()) {
      return res.status(400).json({
        success: false,
        message: 'Admins cannot delete their own account from this endpoint.',
      });
    }

    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found.',
      });
    }

    if (user.role === ROLES.STAFF) {
      await Promise.all([
        Complaint.updateMany(
          { assignedStaff: user._id, status: STATUSES.ASSIGNED },
          { $set: { assignedStaff: null, status: STATUSES.PENDING } }
        ),
        Complaint.updateMany(
          { assignedStaff: user._id, status: { $ne: STATUSES.ASSIGNED } },
          { $set: { assignedStaff: null } }
        ),
      ]);
    } else if (user.role === ROLES.STUDENT) {
      await Complaint.deleteMany({ studentId: user._id });
    }

    await user.deleteOne();

    res.status(200).json({
      success: true,
      message: `User '${user.email}' deleted successfully.`,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getDashboardStats,
  getAllComplaints,
  getAllUsers,
  updateUserRole,
  deleteUser,
};

