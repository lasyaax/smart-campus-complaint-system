const mongoose = require('mongoose');
const Complaint = require('../models/Complaint');
const User = require('../models/User');
const {
  ROLES,
  STATUSES,
  STATUS_VALUES,
  STATUS_TRANSITIONS,
} = require('../utils/constants');
const { buildComplaintQuery } = require('../utils/complaintQuery');

// Consistent populate projections (never select password!)
const populateComplaint = (query) =>
  query
    .populate('studentId', 'name email department role')
    .populate('assignedStaff', 'name email department role')
    .populate('statusHistory.changedBy', 'name role');

/**
 * @desc    Create a new campus complaint
 * @route   POST /api/complaints
 * @access  Private (student, admin)
 */
const createComplaint = async (req, res, next) => {
  try {
    // Explicitly pick allowed fields (prevents mass assignment of status/studentId/assignedStaff)
    const { title, description, category, priority, location } = req.body;

    if (!title || !description || !category || !location || !priority) {
      return res.status(400).json({
        success: false,
        message: 'Title, description, category, location, and priority are required.',
      });
    }

    const complaint = await Complaint.create({
      title,
      description,
      category,
      priority: priority || 'Medium',
      location,
      status: STATUSES.PENDING,
      studentId: req.user._id, // Always derive ownership from the authenticated JWT user
      assignedStaff: null,
      statusHistory: [
        {
          status: STATUSES.PENDING,
          changedBy: req.user._id,
          note: 'Complaint submitted.',
        },
      ],
    });

    const populated = await populateComplaint(Complaint.findById(complaint._id));

    res.status(201).json({
      success: true,
      message: 'Complaint submitted successfully.',
      data: populated,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    List complaints scoped by the authenticated user's role
 *          - Student: only their own complaints
 *          - Staff:   their assignments and unassigned pending complaints
 *          - Admin:   all complaints
 *          Supports ?search=&category=&status=&priority=&startDate=&endDate=&sortBy=&order=&page=&limit=
 * @route   GET /api/complaints
 * @access  Private (student, staff, admin)
 */
const getComplaints = async (req, res, next) => {
  try {
    let baseFilter = {};

    if (req.user.role === ROLES.STUDENT) {
      baseFilter = { studentId: req.user._id };
    } else if (req.user.role === ROLES.STAFF) {
      // Staff can review their own assignments and claim unassigned pending work.
      // Keep this in $and so a search filter's $or cannot broaden staff visibility.
      baseFilter = {
        $and: [
          {
            $or: [
              { assignedStaff: req.user._id },
              { assignedStaff: null, status: STATUSES.PENDING },
            ],
          },
        ],
      };
    }

    const { filter, sort, page, limit, skip } = buildComplaintQuery(req.query, baseFilter);

    const [complaints, total] = await Promise.all([
      populateComplaint(Complaint.find(filter).sort(sort).skip(skip).limit(limit)),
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
 * @desc    Get a single complaint by ID (with ownership / assignment authorization)
 * @route   GET /api/complaints/:id
 * @access  Private (owner student, assigned/available staff, admin)
 */
const getComplaintById = async (req, res, next) => {
  try {
    const complaint = await populateComplaint(Complaint.findById(req.params.id));

    if (!complaint) {
      return res.status(404).json({
        success: false,
        message: 'Complaint not found.',
      });
    }

    const isOwner = Boolean(
      complaint.studentId && complaint.studentId._id.equals(req.user._id)
    );
    const isAssignedStaff = Boolean(
      complaint.assignedStaff && complaint.assignedStaff._id.equals(req.user._id)
    );
    const isAvailableToStaff =
      req.user.role === ROLES.STAFF &&
      !complaint.assignedStaff &&
      complaint.status === STATUSES.PENDING;
    const isAdmin = req.user.role === ROLES.ADMIN;

    if (!isOwner && !isAssignedStaff && !isAvailableToStaff && !isAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden. You do not have permission to view this complaint.',
      });
    }

    res.status(200).json({
      success: true,
      data: complaint,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Update complaint details (title, description, category, priority, location)
 *          Students can only edit their own complaint while it is still Pending.
 *          Admins can edit complaint details regardless of status.
 * @route   PUT /api/complaints/:id
 * @access  Private (owner student, admin)
 */
const updateComplaint = async (req, res, next) => {
  try {
    const complaint = await Complaint.findById(req.params.id);

    if (!complaint) {
      return res.status(404).json({
        success: false,
        message: 'Complaint not found.',
      });
    }

    const isOwner = complaint.studentId.equals(req.user._id);
    const isAdmin = req.user.role === ROLES.ADMIN;

    if (!isOwner && !isAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden. You can only update your own complaints.',
      });
    }

    if (req.user.role === ROLES.STUDENT && complaint.status !== STATUSES.PENDING) {
      return res.status(400).json({
        success: false,
        message: 'Only pending complaints can be edited by a student.',
      });
    }

    // Whitelist editable fields (status and assignedStaff have dedicated endpoints)
    const allowedFields = ['title', 'description', 'category', 'priority', 'location'];
    let updatedCount = 0;

    allowedFields.forEach((field) => {
      if (req.body[field] !== undefined) {
        complaint[field] = req.body[field];
        updatedCount += 1;
      }
    });

    if (updatedCount === 0) {
      return res.status(400).json({
        success: false,
        message: `Please provide at least one updatable field: ${allowedFields.join(', ')}.`,
      });
    }

    await complaint.save();
    const populated = await populateComplaint(Complaint.findById(complaint._id));

    res.status(200).json({
      success: true,
      message: 'Complaint updated successfully.',
      data: populated,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Delete a complaint
 *          Students can only delete their own complaint while it is Pending.
 *          Admins can delete any complaint.
 * @route   DELETE /api/complaints/:id
 * @access  Private (owner student, admin)
 */
const deleteComplaint = async (req, res, next) => {
  try {
    const complaint = await Complaint.findById(req.params.id);

    if (!complaint) {
      return res.status(404).json({
        success: false,
        message: 'Complaint not found.',
      });
    }

    const isOwner = complaint.studentId.equals(req.user._id);
    const isAdmin = req.user.role === ROLES.ADMIN;

    if (!isOwner && !isAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden. You can only delete your own complaints.',
      });
    }

    if (req.user.role === ROLES.STUDENT && complaint.status !== STATUSES.PENDING) {
      return res.status(400).json({
        success: false,
        message: 'Only pending complaints can be deleted by a student.',
      });
    }

    await complaint.deleteOne();

    res.status(200).json({
      success: true,
      message: 'Complaint deleted successfully.',
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Admin assigns a complaint, or staff atomically claims available work
 * @route   PUT /api/complaints/:id/assign
 * @access  Private (staff self-claim, admin assignment)
 */
const assignComplaint = async (req, res, next) => {
  try {
    const { staffId, note } = req.body;
    const isStaffClaim = req.user.role === ROLES.STAFF;
    const targetStaffId = isStaffClaim ? req.user._id.toString() : staffId;

    if (isStaffClaim) {
      const claimedComplaint = await Complaint.findOneAndUpdate(
        {
          _id: req.params.id,
          assignedStaff: null,
          status: STATUSES.PENDING,
        },
        {
          $set: {
            assignedStaff: req.user._id,
            status: STATUSES.ASSIGNED,
          },
          $push: {
            statusHistory: {
              status: STATUSES.ASSIGNED,
              changedBy: req.user._id,
              note: note ? String(note).trim() : `Claimed by ${req.user.name}.`,
            },
          },
        },
        { new: true, runValidators: true }
      );

      if (!claimedComplaint) {
        const existingComplaint = await Complaint.findById(req.params.id);
        if (!existingComplaint) {
          return res.status(404).json({ success: false, message: 'Complaint not found.' });
        }
        if (existingComplaint.assignedStaff && !existingComplaint.assignedStaff.equals(req.user._id)) {
          return res.status(403).json({
            success: false,
            message: 'This complaint is assigned to another staff member.',
          });
        }
        return res.status(409).json({
          success: false,
          message: existingComplaint.assignedStaff
            ? 'This complaint is already assigned to you.'
            : 'Only unassigned pending complaints can be claimed by staff.',
        });
      }

      const populatedClaim = await populateComplaint(Complaint.findById(claimedComplaint._id));
      return res.status(200).json({
        success: true,
        message: 'Complaint claimed and assigned to you.',
        data: populatedClaim,
      });
    }

    if (!targetStaffId || !mongoose.Types.ObjectId.isValid(targetStaffId)) {
      return res.status(400).json({
        success: false,
        message: 'A valid staffId is required.',
      });
    }

    const [complaint, staffMember] = await Promise.all([
      Complaint.findById(req.params.id),
      User.findById(targetStaffId).select('name email role department'),
    ]);

    if (!complaint) {
      return res.status(404).json({
        success: false,
        message: 'Complaint not found.',
      });
    }

    if (!staffMember || staffMember.role !== ROLES.STAFF) {
      return res.status(400).json({
        success: false,
        message: 'Target user must exist and have the role "staff".',
      });
    }

    if ([STATUSES.RESOLVED, STATUSES.REJECTED].includes(complaint.status)) {
      return res.status(400).json({
        success: false,
        message: `Cannot assign a complaint that is already ${complaint.status}.`,
      });
    }

    complaint.assignedStaff = staffMember._id;

    // Move Pending complaints automatically to Assigned
    if (complaint.status === STATUSES.PENDING) {
      complaint.status = STATUSES.ASSIGNED;
    }

    complaint.statusHistory.push({
      status: complaint.status,
      changedBy: req.user._id,
      note: note ? String(note).trim() : `Assigned to ${staffMember.name}.`,
    });

    await complaint.save();
    const populated = await populateComplaint(Complaint.findById(complaint._id));

    res.status(200).json({
      success: true,
      message: `Complaint assigned to ${staffMember.name}.`,
      data: populated,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Update complaint status (workflow transition + audit trail)
 *          - Staff: can only update complaints assigned to them (cannot Reject).
 *          - Admin: can update any complaint following workflow rules.
 * @route   PUT /api/complaints/:id/status
 * @access  Private (assigned staff, admin)
 */
const updateComplaintStatus = async (req, res, next) => {
  try {
    const { status, note } = req.body;

    if (!status || !STATUS_VALUES.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Valid status is required. Allowed values: ${STATUS_VALUES.join(', ')}.`,
      });
    }

    const complaint = await Complaint.findById(req.params.id);

    if (!complaint) {
      return res.status(404).json({
        success: false,
        message: 'Complaint not found.',
      });
    }

    const isAdmin = req.user.role === ROLES.ADMIN;
    const isAssignedStaff =
      req.user.role === ROLES.STAFF &&
      complaint.assignedStaff &&
      complaint.assignedStaff.equals(req.user._id);

    if (!isAdmin && !isAssignedStaff) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden. Only the assigned staff member or an admin can update status.',
      });
    }

    // Only admins may reject complaints or reopen already resolved complaints
    if (!isAdmin && status === STATUSES.REJECTED) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden. Only an admin can reject a complaint.',
      });
    }

    if (!isAdmin && complaint.status === STATUSES.RESOLVED) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden. Only an admin can reopen a resolved complaint.',
      });
    }

    if (complaint.status === status) {
      return res.status(400).json({
        success: false,
        message: `Complaint is already in '${status}' status.`,
      });
    }

    const allowedNext = STATUS_TRANSITIONS[complaint.status] || [];
    if (!allowedNext.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Invalid status transition from '${complaint.status}' to '${status}'. Allowed: ${allowedNext.join(', ') || 'none'}.`,
      });
    }

    complaint.status = status;

    if (status === STATUSES.RESOLVED) {
      complaint.resolvedAt = new Date();
      complaint.resolutionNote = note ? String(note).trim() : complaint.resolutionNote;
    } else if (complaint.resolvedAt) {
      // Clear resolvedAt if an admin reopens a resolved complaint
      complaint.resolvedAt = null;
    }

    complaint.statusHistory.push({
      status,
      changedBy: req.user._id,
      note: note ? String(note).trim() : `Status changed to ${status}.`,
    });

    await complaint.save();
    const populated = await populateComplaint(Complaint.findById(complaint._id));

    res.status(200).json({
      success: true,
      message: `Complaint status updated to '${status}'.`,
      data: populated,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  createComplaint,
  getComplaints,
  getComplaintById,
  updateComplaint,
  deleteComplaint,
  assignComplaint,
  updateComplaintStatus,
};

