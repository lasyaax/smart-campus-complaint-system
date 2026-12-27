/**
 * Utility helpers for building safe MongoDB filter and pagination queries.
 */

const { CATEGORIES, PRIORITIES, STATUS_VALUES } = require('./constants');

/**
 * Escapes special RegExp characters in user-supplied search strings
 * to prevent regex injection or catastrophic backtracking (ReDoS).
 */
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Builds a MongoDB filter object and pagination/sort settings from req.query.
 * Reused by both GET /api/complaints and GET /api/admin/complaints.
 */
const buildComplaintQuery = (queryParams = {}, baseFilter = {}) => {
  const filter = { ...baseFilter };

  // Filter by category (whitelist check against known enum)
  if (queryParams.category) {
    if (!CATEGORIES.includes(queryParams.category)) {
      const err = new Error(`Invalid category filter. Allowed values: ${CATEGORIES.join(', ')}`);
      err.statusCode = 400;
      throw err;
    }
    filter.category = queryParams.category;
  }

  // Filter by status
  if (queryParams.status) {
    if (!STATUS_VALUES.includes(queryParams.status)) {
      const err = new Error(`Invalid status filter. Allowed values: ${STATUS_VALUES.join(', ')}`);
      err.statusCode = 400;
      throw err;
    }
    filter.status = queryParams.status;
  }

  // Filter by priority
  if (queryParams.priority) {
    if (!PRIORITIES.includes(queryParams.priority)) {
      const err = new Error(`Invalid priority filter. Allowed values: ${PRIORITIES.join(', ')}`);
      err.statusCode = 400;
      throw err;
    }
    filter.priority = queryParams.priority;
  }

  // Full-text-like partial search across title, description, and location
  if (queryParams.search && String(queryParams.search).trim()) {
    const safePattern = new RegExp(escapeRegex(String(queryParams.search).trim()), 'i');
    filter.$or = [
      { title: safePattern },
      { description: safePattern },
      { location: safePattern },
    ];
  }

  // Date range filter on createdAt (ISO date strings like 2026-12-01)
  if (queryParams.startDate || queryParams.endDate) {
    filter.createdAt = {};

    if (queryParams.startDate) {
      const start = new Date(queryParams.startDate);
      if (Number.isNaN(start.getTime())) {
        const err = new Error('Invalid startDate format. Use YYYY-MM-DD or ISO-8601.');
        err.statusCode = 400;
        throw err;
      }
      filter.createdAt.$gte = start;
    }

    if (queryParams.endDate) {
      const end = new Date(queryParams.endDate);
      if (Number.isNaN(end.getTime())) {
        const err = new Error('Invalid endDate format. Use YYYY-MM-DD or ISO-8601.');
        err.statusCode = 400;
        throw err;
      }
      // If user passes date-only string (YYYY-MM-DD), include the entire end day
      if (/^\d{4}-\d{2}-\d{2}$/.test(String(queryParams.endDate).trim())) {
        end.setUTCHours(23, 59, 59, 999);
      }
      filter.createdAt.$lte = end;
    }
  }

  // Whitelisted sort fields to avoid arbitrary property sorting
  const allowedSortFields = ['createdAt', 'updatedAt', 'priority', 'status', 'title'];
  const sortBy = allowedSortFields.includes(queryParams.sortBy)
    ? queryParams.sortBy
    : 'createdAt';
  const order = queryParams.order === 'asc' ? 1 : -1;
  const sort = { [sortBy]: order };

  // Safe pagination bounds (default page 1, limit 10, max limit 100)
  const page = Math.max(1, parseInt(queryParams.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(queryParams.limit, 10) || 10));
  const skip = (page - 1) * limit;

  return { filter, sort, page, limit, skip };
};

module.exports = {
  escapeRegex,
  buildComplaintQuery,
};

