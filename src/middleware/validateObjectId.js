const mongoose = require('mongoose');

/**
 * Validates that a route parameter (default: `id`) is a valid MongoDB ObjectId
 * before hitting the database, returning a clean 400 Bad Request instead of a CastError.
 */
const validateObjectId = (paramName = 'id') => (req, res, next) => {
  const value = req.params[paramName];

  if (!mongoose.Types.ObjectId.isValid(value)) {
    return res.status(400).json({
      success: false,
      message: `Invalid ${paramName} format: '${value}' is not a valid ID.`,
    });
  }

  next();
};

module.exports = validateObjectId;

