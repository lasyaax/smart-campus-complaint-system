/**
 * Centralized domain constants shared across Mongoose schemas, controllers, and validators.
 * Keeping enums in one file ensures consistency and makes changes easy to maintain.
 */

const ROLES = {
  STUDENT: 'STUDENT',
  STAFF: 'STAFF',
  ADMIN: 'ADMIN',
};

const ROLE_VALUES = Object.values(ROLES);
const normalizeRole = (role) => (typeof role === 'string' ? role.trim().toUpperCase() : role);

const CATEGORIES = [
  'Electrical',
  'Wi-Fi/Internet',
  'Classroom',
  'Hostel',
  'Cleaning',
  'Library',
  'Other',
];

const PRIORITIES = ['Low', 'Medium', 'High', 'Emergency'];

const STATUSES = {
  PENDING: 'Pending',
  ASSIGNED: 'Assigned',
  IN_PROGRESS: 'In Progress',
  RESOLVED: 'Resolved',
  REJECTED: 'Rejected',
};

const STATUS_VALUES = Object.values(STATUSES);

/**
 * Allowed status transitions to preserve a realistic complaint lifecycle.
 * Admin can also reopen a Resolved complaint or reconsider a Rejected one.
 */
const STATUS_TRANSITIONS = {
  [STATUSES.PENDING]: [STATUSES.ASSIGNED, STATUSES.IN_PROGRESS, STATUSES.REJECTED],
  [STATUSES.ASSIGNED]: [STATUSES.IN_PROGRESS, STATUSES.RESOLVED, STATUSES.REJECTED],
  [STATUSES.IN_PROGRESS]: [STATUSES.RESOLVED, STATUSES.REJECTED],
  [STATUSES.RESOLVED]: [STATUSES.IN_PROGRESS],
  [STATUSES.REJECTED]: [STATUSES.PENDING],
};

// Priority weight map useful when sorting by urgency
const PRIORITY_RANK = {
  Low: 1,
  Medium: 2,
  High: 3,
  Emergency: 4,
};

module.exports = {
  ROLES,
  ROLE_VALUES,
  normalizeRole,
  CATEGORIES,
  PRIORITIES,
  STATUSES,
  STATUS_VALUES,
  STATUS_TRANSITIONS,
  PRIORITY_RANK,
};

