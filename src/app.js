const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const mongoose = require('mongoose');
const connectDB = require('./config/db');

const authRoutes = require('./routes/authRoutes');
const userRoutes = require('./routes/userRoutes');
const complaintRoutes = require('./routes/complaintRoutes');
const adminRoutes = require('./routes/adminRoutes');
const { notFound, errorHandler } = require('./middleware/errorMiddleware');

const app = express();

// 1. Security headers (sets safe defaults like X-Content-Type-Options, hides X-Powered-By)
// Keep strict CSP in all environments; disable upgrade-insecure-requests in dev so
// local HTTP demos (e.g. http://192.168.x.x:5000) never fail to load CSS/JS.
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        upgradeInsecureRequests: process.env.NODE_ENV === 'production' ? [] : null,
      },
    },
  })
);

// 2. Cross-Origin Resource Sharing configuration
app.use(
  cors({
    origin: process.env.CLIENT_URL || '*',
  })
);

// 3. HTTP request logging (disabled in test mode to keep test output clean)
if (process.env.NODE_ENV !== 'test') {
  app.use(morgan('dev'));
}

// 4. Body parser with size limit to prevent overly large JSON payloads
app.use(express.json({ limit: '10kb' }));

// Local startup connects before listening. Vercel invokes the exported Express
// app directly, so ensure the database is ready for API requests in that runtime.
// The cached connector reuses warm-instance connections and coalesces concurrent
// cold-start requests. Unit tests intentionally skip this connection middleware.
if (process.env.NODE_ENV !== 'test') {
  app.use('/api', (req, res, next) => {
    if (!process.env.JWT_SECRET) {
      return res.status(503).json({
        success: false,
        code: 'AUTH_CONFIG_MISSING',
        message: 'Authentication is not configured for this deployment.',
      });
    }

    connectDB().then(() => next()).catch(next);
  });
}

// 5. Health-check endpoint (useful for evaluators & monitoring)
app.get('/api/health', (_req, res) => {
  const dbStates = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting',
  };

  res.status(200).json({
    success: true,
    service: 'Smart Campus Complaint and Service Management System API',
    database: dbStates[mongoose.connection.readyState] || 'unknown',
    timestamp: new Date().toISOString(),
  });
});

// 6. Feature API routes
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/complaints', complaintRoutes);
app.use('/api/admin', adminRoutes);

// 7. Serve static frontend (User Info & Complaint Portal) from /public
const publicDir = path.join(__dirname, '../public');
app.use(express.static(publicDir));

// Fallback for non-API GET routes so browser navigation loads index.html,
// while unknown /api/* routes still return clean JSON 404 from notFound.
app.get(/^\/(?!api(\/|$)).*/, (_req, res) => {
  res.sendFile(path.join(publicDir, 'index.html'));
});

// 8. Error handling middleware (must be registered AFTER all routes)
app.use(notFound);
app.use(errorHandler);

module.exports = app;

