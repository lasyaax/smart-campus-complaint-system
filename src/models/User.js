const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { ROLES, ROLE_VALUES, normalizeRole } = require('../utils/constants');

/**
 * User Schema
 * Stores campus users (students, maintenance staff, and admins).
 * Passwords are NEVER stored in plain text — they are salted & hashed
 * with bcryptjs inside the pre('save') middleware below.
 */
const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Name is required'],
      trim: true,
      minlength: [2, 'Name must be at least 2 characters long'],
      maxlength: [80, 'Name cannot exceed 80 characters'],
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
        'Please provide a valid email address',
      ],
    },
    password: {
      type: String,
      required: [true, 'Password is required'],
      minlength: [6, 'Password must be at least 6 characters long'],
      // select: false prevents password hash from being returned in normal queries
      // Login explicitly opts in using .select('+password')
      select: false,
    },
    role: {
      type: String,
      enum: {
        values: ROLE_VALUES,
        message: `Role must be one of: ${ROLE_VALUES.join(', ')}`,
      },
      default: ROLES.STUDENT,
      get: normalizeRole,
    },
    department: {
      type: String,
      trim: true,
      maxlength: [80, 'Department cannot exceed 80 characters'],
      default: 'General',
    },
  },
  {
    timestamps: true, // Automatically manages createdAt and updatedAt
  }
);

/**
 * Pre-save hook: hashes the password whenever it is newly set or modified.
 * Skipping when !isModified('password') prevents double-hashing on profile updates.
 */
userSchema.pre('save', async function hashPassword(next) {
  if (!this.isModified('password')) {
    return next();
  }

  const saltRounds = parseInt(process.env.BCRYPT_SALT_ROUNDS, 10) || 10;
  const salt = await bcrypt.genSalt(saltRounds);
  this.password = await bcrypt.hash(this.password, salt);
  next();
});

/**
 * Instance method to verify a plain-text login password against the stored bcrypt hash.
 */
userSchema.methods.matchPassword = async function matchPassword(enteredPassword) {
  return bcrypt.compare(enteredPassword, this.password);
};

/**
 * Customize JSON serialization so password hash and internal __v
 * are never accidentally leaked in API responses.
 */
userSchema.set('toJSON', {
  transform: (_doc, ret) => {
    ret.role = normalizeRole(ret.role);
    delete ret.password;
    delete ret.__v;
    return ret;
  },
});

module.exports = mongoose.model('User', userSchema);

