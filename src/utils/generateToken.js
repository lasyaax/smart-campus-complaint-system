const jwt = require('jsonwebtoken');
const { normalizeRole } = require('./constants');

/**
 * Signs a JSON Web Token (JWT) for an authenticated user.
 *
 * Payload contains minimal identifying data (`id`, `role`).
 * Never put sensitive fields like passwords inside a JWT because
 * JWT payloads are Base64URL-encoded (readable by anyone), NOT encrypted.
 * The server trusts the token only because the signature is verified using JWT_SECRET.
 */
const generateToken = (user) => {
  if (!process.env.JWT_SECRET) {
    throw new Error('JWT_SECRET is not defined in environment variables.');
  }

  return jwt.sign(
    {
      id: user._id.toString(),
      role: normalizeRole(user.role),
    },
    process.env.JWT_SECRET,
    {
      expiresIn: process.env.JWT_EXPIRES_IN || '7d',
    }
  );
};

module.exports = generateToken;

