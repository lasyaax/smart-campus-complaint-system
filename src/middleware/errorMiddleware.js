/**
 * Middleware for unmatched routes (404 Not Found).
 */
const notFound = (req, res, _next) => {
  res.status(404).json({
    success: false,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
};

/**
 * Centralized error-handling middleware (Express recognizes 4 arguments).
 * Converts Mongoose, MongoDB, and JWT errors into clean JSON HTTP responses
 * and hides internal stack traces when NODE_ENV === 'production'.
 */
// eslint-disable-next-line no-unused-vars
const errorHandler = (err, _req, res, _next) => {
  let statusCode = err.statusCode || 500;
  let message = err.message || 'Internal Server Error';
  let errors;
  let publicCode;

  if (err.code === 'DATABASE_CONFIG_MISSING') {
    statusCode = 503;
    publicCode = 'DATABASE_CONFIG_MISSING';
    message = 'Database is not configured for this deployment.';
  }

  // Mongoose invalid ObjectId
  if (err.name === 'CastError') {
    statusCode = 400;
    message = `Invalid ${err.path}: ${err.value}`;
  }

  // MongoDB duplicate key (e.g., registering an already-existing email)
  if (err.code === 11000) {
    statusCode = 409;
    const duplicateFields = Object.keys(err.keyValue || {});
    message = duplicateFields.length
      ? `Duplicate value for field(s): ${duplicateFields.join(', ')}. Please use a different value.`
      : 'Resource already exists.';
  }

  // Mongoose schema validation error
  if (err.name === 'ValidationError') {
    statusCode = 400;
    errors = Object.values(err.errors).map((e) => e.message);
    message = errors.join('. ');
  }

  // Malformed JSON body sent by client
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    statusCode = 400;
    message = 'Invalid JSON payload in request body.';
  }

  const response = {
    success: false,
    message,
  };

  if (publicCode) response.code = publicCode;

  if (errors) {
    response.errors = errors;
  }

  if (process.env.NODE_ENV !== 'production' && statusCode === 500) {
    response.stack = err.stack;
  }

  res.status(statusCode).json(response);
};

module.exports = {
  notFound,
  errorHandler,
};

