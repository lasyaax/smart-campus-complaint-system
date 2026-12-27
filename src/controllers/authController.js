const User = require('../models/User');
const generateToken = require('../utils/generateToken');
const { ROLES } = require('../utils/constants');

/**
 * @desc    Register a new student account
 * @route   POST /api/auth/register
 * @access  Public
 *
 * Security note: Public registration always forces role = 'student'.
 * Ignoring any `role` field sent in req.body prevents privilege escalation
 * (an attacker cannot register themselves as an 'admin' or 'staff').
 */
const register = async (req, res, next) => {
  try {
    const { name, email, password, department } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Name, email, and password are required.',
      });
    }

    if (String(password).length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Password must be at least 6 characters long.',
      });
    }

    const normalizedEmail = String(email).trim().toLowerCase();

    const existingUser = await User.findOne({ email: normalizedEmail });
    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: 'An account with this email already exists.',
      });
    }

    // Password is automatically hashed by the pre('save') hook in User model
    const user = await User.create({
      name: String(name).trim(),
      email: normalizedEmail,
      password: String(password),
      role: ROLES.STUDENT,
      department: department ? String(department).trim() : 'General',
    });

    const token = generateToken(user);

    res.status(201).json({
      success: true,
      message: 'Registration successful.',
      token,
      user,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Authenticate user & return JWT token
 * @route   POST /api/auth/login
 * @access  Public
 */
const login = async (req, res, next) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Email and password are required.',
      });
    }

    const normalizedEmail = String(email).trim().toLowerCase();

    // Explicitly include password because schema sets `select: false`
    const user = await User.findOne({ email: normalizedEmail }).select('+password');

    // Return the same generic message whether email or password is wrong
    // to prevent user enumeration attacks.
    if (!user || !(await user.matchPassword(String(password)))) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.',
      });
    }

    const token = generateToken(user);

    res.status(200).json({
      success: true,
      message: 'Login successful.',
      token,
      user: user.toJSON(), // toJSON transform strips password hash & __v
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Get currently logged-in user's profile
 * @route   GET /api/auth/me
 * @access  Private (requires valid JWT)
 */
const getMe = async (req, res) => {
  res.status(200).json({
    success: true,
    user: req.user,
  });
};

module.exports = {
  register,
  login,
  getMe,
};

