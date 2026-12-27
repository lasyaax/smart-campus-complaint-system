const jwt = require('jsonwebtoken');
const User = require('../models/User');

/**
 * Authentication middleware (`protect`).
 *
 * Verifies the Bearer JWT from the `Authorization` header:
 *   Authorization: Bearer <token>
 *
 * On success, attaches the authenticated user document (without password)
 * to `req.user` so downstream controllers and authorization middleware can use it.
 * On failure, returns 401 Unauthorized.
 */
const protect = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        message: 'Access denied. No authentication token provided.',
      });
    }

    const token = authHeader.split(' ')[1];

    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Access denied. Token is missing.',
      });
    }

    // Verify signature and expiration using the server's secret key
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // Confirm user still exists in MongoDB (handles deleted accounts cleanly)
    const user = await User.findById(decoded.id).select('-password');

    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Authentication failed. User account no longer exists.',
      });
    }

    req.user = user;
    next();
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({
        success: false,
        message: 'Session expired. Please log in again.',
      });
    }

    if (error.name === 'JsonWebTokenError') {
      return res.status(401).json({
        success: false,
        message: 'Invalid authentication token.',
      });
    }

    next(error);
  }
};

/**
 * Role-Based Access Control (RBAC) middleware (`authorize`).
 *
 * Must be placed AFTER `protect` so `req.user` is already populated.
 * Returns 403 Forbidden if the authenticated user's role is not permitted.
 *
 * Example:
 *   router.get('/dashboard', protect, authorize('admin'), getDashboard);
 */
const authorize = (...allowedRoles) => (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({
      success: false,
      message: 'Authentication required before checking permissions.',
    });
  }

  if (!allowedRoles.includes(req.user.role)) {
    return res.status(403).json({
      success: false,
      message: `Forbidden. Role '${req.user.role}' is not authorized to access this resource.`,
    });
  }

  next();
};

module.exports = {
  protect,
  authorize,
};

