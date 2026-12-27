const mongoose = require('mongoose');
const {
  CATEGORIES,
  PRIORITIES,
  STATUSES,
  STATUS_VALUES,
} = require('../utils/constants');

/**
 * Embedded subdocument capturing an audit trail entry whenever
 * a complaint is created, assigned, or changes status.
 */
const statusHistorySchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: STATUS_VALUES,
      required: true,
    },
    changedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    note: {
      type: String,
      trim: true,
      maxlength: [300, 'Status note cannot exceed 300 characters'],
      default: '',
    },
    changedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

/**
 * Complaint Schema
 * Links to the reporting student (`studentId`) and optionally to the
 * assigned maintenance staff member (`assignedStaff`) via ObjectId refs.
 */
const complaintSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, 'Complaint title is required'],
      trim: true,
      minlength: [5, 'Title must be at least 5 characters long'],
      maxlength: [120, 'Title cannot exceed 120 characters'],
    },
    description: {
      type: String,
      required: [true, 'Complaint description is required'],
      trim: true,
      minlength: [10, 'Description must be at least 10 characters long'],
      maxlength: [1500, 'Description cannot exceed 1500 characters'],
    },
    category: {
      type: String,
      required: [true, 'Category is required'],
      enum: {
        values: CATEGORIES,
        message: `Category must be one of: ${CATEGORIES.join(', ')}`,
      },
    },
    priority: {
      type: String,
      enum: {
        values: PRIORITIES,
        message: `Priority must be one of: ${PRIORITIES.join(', ')}`,
      },
      default: 'Medium',
    },
    location: {
      type: String,
      required: [true, 'Location is required (e.g., Lab 204, Hostel Block B)'],
      trim: true,
      maxlength: [120, 'Location cannot exceed 120 characters'],
    },
    status: {
      type: String,
      enum: {
        values: STATUS_VALUES,
        message: `Status must be one of: ${STATUS_VALUES.join(', ')}`,
      },
      default: STATUSES.PENDING,
    },
    studentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Reporting student ID is required'],
    },
    assignedStaff: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    resolutionNote: {
      type: String,
      trim: true,
      maxlength: [500, 'Resolution note cannot exceed 500 characters'],
      default: '',
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
    statusHistory: {
      type: [statusHistorySchema],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

// Indexes optimize filtering, dashboards, and role-scoped list queries
complaintSchema.index({ studentId: 1, createdAt: -1 });
complaintSchema.index({ assignedStaff: 1, status: 1 });
complaintSchema.index({ category: 1, status: 1 });
complaintSchema.index({ status: 1, priority: 1, createdAt: -1 });

complaintSchema.set('toJSON', {
  transform: (_doc, ret) => {
    delete ret.__v;
    return ret;
  },
});

module.exports = mongoose.model('Complaint', complaintSchema);

