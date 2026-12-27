const mongoose = require('mongoose');
let connectionPromise = null;
let listenersRegistered = false;

/**
 * Establishes connection between the Express application and MongoDB using Mongoose.
 * Credentials are read from process.env.MONGO_URI (loaded via dotenv in server.js)
 * so secrets are never hard-coded inside source code.
 */
const connectDB = async () => {
  const mongoURI = process.env.MONGO_URI;

  if (!mongoURI) {
    throw new Error(
      'MONGO_URI is not defined in environment variables. Configure your MongoDB Atlas URI in .env.'
    );
  }

  if (/\s|--apiVersion|--username|--password/i.test(mongoURI)) {
    throw new Error(
      'MONGO_URI must contain only a MongoDB connection URI. Remove any MongoDB CLI options and provide a database name in the URI path.'
    );
  }

  if (mongoose.connection.readyState === 1) return mongoose.connection;
  if (connectionPromise) return connectionPromise;

  if (!listenersRegistered) {
    // Register connection lifecycle listeners once for clear observability in logs.
    mongoose.connection.on('connected', () => {
      console.log('MongoDB connected.');
    });

    mongoose.connection.on('error', (err) => {
      console.error(`MongoDB connection error: ${err.message}`);
    });

    mongoose.connection.on('disconnected', () => {
      connectionPromise = null;
      console.warn('MongoDB disconnected');
    });
    listenersRegistered = true;
  }

  connectionPromise = mongoose
    .connect(mongoURI, {
      serverSelectionTimeoutMS: 10000, // Fail fast if cluster is unreachable or IP is not whitelisted
    })
    .then(() => mongoose.connection)
    .catch((error) => {
      connectionPromise = null;
      throw error;
    });

  return connectionPromise;
};

module.exports = connectDB;

