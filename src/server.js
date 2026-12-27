// Load environment variables from .env BEFORE importing app/db configs
require('dotenv').config();

const connectDB = require('./config/db');
const app = require('./app');

const PORT = parseInt(process.env.PORT, 10) || 5000;

/**
 * Application entry point.
 * Connects to MongoDB first so the server never accepts requests
 * while the database is unavailable.
 */
const startServer = async () => {
  try {
    if (!process.env.JWT_SECRET) {
      throw new Error(
        'JWT_SECRET is not defined in environment variables. Copy .env.example to .env and configure JWT_SECRET.'
      );
    }

    await connectDB();

    const server = app.listen(PORT, () => {
      console.log(
        `Server running in ${process.env.NODE_ENV || 'development'} mode on http://localhost:${PORT}`
      );
    });

    // Graceful shutdown when process is stopped (Ctrl+C or SIGTERM)
    const shutdown = (signal) => {
      console.log(`\n${signal} received. Closing server...`);
      server.close(async () => {
        const mongoose = require('mongoose');
        await mongoose.connection.close();
        console.log('Server and MongoDB connection closed cleanly.');
        process.exit(0);
      });
    };

    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
  } catch (error) {
    console.error(`Startup failed: ${error.message}`);
    process.exit(1);
  }
};

startServer();

