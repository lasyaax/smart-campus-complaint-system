const User = require('../models/User');
const Complaint = require('../models/Complaint');
const { ROLES, STATUSES } = require('../utils/constants');

/**
 * @desc    Get current user profile along with basic complaint statistics
 * @route   GET /api/users/me
 * @access  Private (any authenticated user)
 */
const getMyProfile = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id).select('-password');
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User account not found.',
      });
    }

    let stats = {};

    if (user.role === ROLES.STUDENT) {
      const [total, pending, inProgress, resolved] = await Promise.all([
        Complaint.countDocuments({ studentId: user._id }),
        Complaint.countDocuments({ studentId: user._id, status: STATUSES.PENDING }),
        Complaint.countDocuments({
          studentId: user._id,
          status: { $in: [STATUSES.ASSIGNED, STATUSES.IN_PROGRESS] },
        }),
        Complaint.countDocuments({ studentId: user._id, status: STATUSES.RESOLVED }),
      ]);
      stats = {
        label1: 'Total Submitted',
        value1: total,
        label2: 'Pending',
        value2: pending,
        label3: 'Active',
        value3: inProgress,
        label4: 'Resolved',
        value4: resolved,
      };
    } else if (user.role === ROLES.STAFF) {
      const [total, assigned, inProgress, resolved] = await Promise.all([
        Complaint.countDocuments({ assignedStaff: user._id }),
        Complaint.countDocuments({ assignedStaff: user._id, status: STATUSES.ASSIGNED }),
        Complaint.countDocuments({ assignedStaff: user._id, status: STATUSES.IN_PROGRESS }),
        Complaint.countDocuments({ assignedStaff: user._id, status: STATUSES.RESOLVED }),
      ]);
      stats = {
        label1: 'Total Assigned',
        value1: total,
        label2: 'Assigned',
        value2: assigned,
        label3: 'In Progress',
        value3: inProgress,
        label4: 'Resolved',
        value4: resolved,
      };
    } else {
      const [totalComplaints, totalUsers, pending, resolved] = await Promise.all([
        Complaint.countDocuments(),
        User.countDocuments(),
        Complaint.countDocuments({ status: STATUSES.PENDING }),
        Complaint.countDocuments({ status: STATUSES.RESOLVED }),
      ]);
      stats = {
        label1: 'All Complaints',
        value1: totalComplaints,
        label2: 'Total Users',
        value2: totalUsers,
        label3: 'Pending',
        value3: pending,
        label4: 'Resolved',
        value4: resolved,
      };
    }

    res.status(200).json({
      success: true,
      user,
      stats,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Update logged-in user's profile (name, department, or password)
 * @route   PUT /api/users/me
 * @access  Private (any authenticated user)
 *
 * Security note: Role changes are NOT allowed here to prevent privilege escalation.
 * Changing the password requires verifying `currentPassword` first.
 */
const updateMyProfile = async (req, res, next) => {
  try {
    const { name, department, currentPassword, newPassword } = req.body;

    // Fetch user with password only if a password change is requested
    const query = User.findById(req.user._id);
    if (newPassword !== undefined) {
      query.select('+password');
    }
    const user = await query;

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User account not found.',
      });
    }

    let changed = false;

    if (name !== undefined) {
      if (typeof name !== 'string' || name.trim().length < 2) {
        return res.status(400).json({
          success: false,
          message: 'Name must be a string at least 2 characters long.',
        });
      }
      user.name = name.trim();
      changed = true;
    }

    if (department !== undefined) {
      if (typeof department !== 'string') {
        return res.status(400).json({
          success: false,
          message: 'Department must be a text value.',
        });
      }
      user.department = department.trim() || 'General';
      changed = true;
    }

    if (newPassword !== undefined && String(newPassword).length > 0) {
      if (!currentPassword) {
        return res.status(400).json({
          success: false,
          message: 'Current password is required to set a new password.',
        });
      }

      const isMatch = await user.matchPassword(String(currentPassword));
      if (!isMatch) {
        return res.status(401).json({
          success: false,
          message: 'Current password is incorrect.',
        });
      }

      if (String(newPassword).length < 6) {
        return res.status(400).json({
          success: false,
          message: 'New password must be at least 6 characters long.',
        });
      }

      // Assigning plain text triggers the pre('save') bcrypt hook automatically
      user.password = String(newPassword);
      changed = true;
    }

    if (!changed) {
      return res.status(400).json({
        success: false,
        message: 'Please provide name, department, or password fields to update.',
      });
    }

    await user.save();

    res.status(200).json({
      success: true,
      message: 'Profile updated successfully.',
      user: user.toJSON(),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Delete logged-in user's own account (requires password confirmation)
 * @route   DELETE /api/users/me
 * @access  Private (any authenticated user)
 */
const deleteMyAccount = async (req, res, next) => {
  try {
    const { password } = req.body;

    if (!password) {
      return res.status(400).json({
        success: false,
        message: 'Password is required to confirm account deletion.',
      });
    }

    const user = await User.findById(req.user._id).select('+password');
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User account not found.',
      });
    }

    const isMatch = await user.matchPassword(String(password));
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: 'Incorrect password. Account deletion cancelled.',
      });
    }

    // Prevent leaving orphaned staff assignments or stuck Assigned complaints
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
      message: 'Your account has been permanently deleted.',
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getMyProfile,
  updateMyProfile,
  deleteMyAccount,
};

