/**
 * Seed script for demo/testing.
 * Creates sample Admin, Staff, and Student accounts plus example campus complaints.
 *
 * Usage:
 *   npm run seed            # Inserts missing seed users & adds sample complaints if DB is empty
 *   npm run seed -- --reset # Deletes existing Users & Complaints first, then re-seeds
 */
require('dotenv').config();
const mongoose = require('mongoose');
const connectDB = require('../src/config/db');
const User = require('../src/models/User');
const Complaint = require('../src/models/Complaint');
const { ROLES, STATUSES } = require('../src/utils/constants');

const seedDemoPassword = process.env.SEED_DEMO_PASSWORD;

const SEED_USERS = [
  {
    name: 'Campus Admin',
    email: 'admin@campus.edu',
    password: seedDemoPassword,
    role: ROLES.ADMIN,
    department: 'Administration',
  },
  {
    name: 'Rajesh Kumar',
    email: 'rajesh.staff@campus.edu',
    password: seedDemoPassword,
    role: ROLES.STAFF,
    department: 'Electrical & HVAC',
  },
  {
    name: 'Priya Nair',
    email: 'priya.staff@campus.edu',
    password: seedDemoPassword,
    role: ROLES.STAFF,
    department: 'IT & Network',
  },
  {
    name: 'Aarav Sharma',
    email: 'aarav.student@campus.edu',
    password: seedDemoPassword,
    role: ROLES.STUDENT,
    department: 'Computer Science',
  },
  {
    name: 'Meera Patel',
    email: 'meera.student@campus.edu',
    password: seedDemoPassword,
    role: ROLES.STUDENT,
    department: 'Electronics',
  },
];

const seed = async () => {
  try {
    if (!seedDemoPassword) {
      throw new Error('SEED_DEMO_PASSWORD must be configured in local .env before seeding.');
    }

    await connectDB();

    // Migrate legacy lowercase role labels in place without changing user credentials.
    await Promise.all(
      Object.values(ROLES).map((role) =>
        User.collection.updateMany(
          { role: role.toLowerCase() },
          { $set: { role } }
        )
      )
    );

    if (process.argv.includes('--reset')) {
      console.log('Reset flag detected: clearing Users and Complaints collections...');
      await Promise.all([Complaint.deleteMany({}), User.deleteMany({})]);
    }

    const userMap = {};
    for (const userData of SEED_USERS) {
      let user = await User.findOne({ email: userData.email });
      if (!user) {
        user = await User.create(userData);
        console.log(`Created ${user.role}: ${user.email}`);
      } else {
        if (user.role !== userData.role) {
          user.role = userData.role;
          await user.save();
          console.log(`Updated demo account role: ${user.email}`);
        }
        console.log(`Skipped existing user: ${user.email}`);
      }
      userMap[user.email] = user;
    }

    const existingComplaints = await Complaint.countDocuments();
    if (existingComplaints === 0) {
      const admin = userMap['admin@campus.edu'];
      const elecStaff = userMap['rajesh.staff@campus.edu'];
      const itStaff = userMap['priya.staff@campus.edu'];
      const student1 = userMap['aarav.student@campus.edu'];
      const student2 = userMap['meera.student@campus.edu'];

      const sampleComplaints = [
        {
          title: 'AC not working in Lab 204',
          description: 'The split AC unit in Lab 204 has stopped cooling since morning lecture.',
          category: 'Electrical',
          priority: 'High',
          location: 'Academic Block A - Lab 204',
          status: STATUSES.PENDING,
          studentId: student1._id,
          statusHistory: [
            {
              status: STATUSES.PENDING,
              changedBy: student1._id,
              note: 'Complaint submitted.',
            },
          ],
        },
        {
          title: 'Wi-Fi dropping repeatedly in Library',
          description: 'Campus Wi-Fi disconnects every 5 minutes on the second floor reading area.',
          category: 'Wi-Fi/Internet',
          priority: 'Medium',
          location: 'Central Library - 2nd Floor',
          status: STATUSES.ASSIGNED,
          studentId: student2._id,
          assignedStaff: itStaff._id,
          statusHistory: [
            { status: STATUSES.PENDING, changedBy: student2._id, note: 'Complaint submitted.' },
            {
              status: STATUSES.ASSIGNED,
              changedBy: admin._id,
              note: `Assigned to ${itStaff.name}.`,
            },
          ],
        },
        {
          title: 'Water leakage in Hostel Block B',
          description: 'Continuous pipe leakage near the washroom corridor on the 3rd floor.',
          category: 'Hostel',
          priority: 'Emergency',
          location: 'Hostel Block B - 3rd Floor',
          status: STATUSES.IN_PROGRESS,
          studentId: student1._id,
          assignedStaff: elecStaff._id,
          statusHistory: [
            { status: STATUSES.PENDING, changedBy: student1._id, note: 'Complaint submitted.' },
            {
              status: STATUSES.ASSIGNED,
              changedBy: admin._id,
              note: `Assigned to ${elecStaff.name}.`,
            },
            {
              status: STATUSES.IN_PROGRESS,
              changedBy: elecStaff._id,
              note: 'Shut off valve and inspecting pipe joint.',
            },
          ],
        },
        {
          title: 'Projector flickering in Room 108',
          description: 'HDMI output flickers green during presentations in Room 108.',
          category: 'Classroom',
          priority: 'Medium',
          location: 'Academic Block C - Room 108',
          status: STATUSES.RESOLVED,
          studentId: student2._id,
          assignedStaff: itStaff._id,
          resolutionNote: 'Replaced damaged HDMI cable and tested with laptop.',
          resolvedAt: new Date(),
          statusHistory: [
            { status: STATUSES.PENDING, changedBy: student2._id, note: 'Complaint submitted.' },
            {
              status: STATUSES.ASSIGNED,
              changedBy: admin._id,
              note: `Assigned to ${itStaff.name}.`,
            },
            {
              status: STATUSES.IN_PROGRESS,
              changedBy: itStaff._id,
              note: 'Testing projector input cables.',
            },
            {
              status: STATUSES.RESOLVED,
              changedBy: itStaff._id,
              note: 'Replaced damaged HDMI cable and tested with laptop.',
            },
          ],
        },
        {
          title: 'Washroom cleaning missed on Ground Floor',
          description: 'Ground floor east wing washroom was not cleaned after lunch break.',
          category: 'Cleaning',
          priority: 'Low',
          location: 'Academic Block B - Ground Floor',
          status: STATUSES.PENDING,
          studentId: student2._id,
          statusHistory: [
            { status: STATUSES.PENDING, changedBy: student2._id, note: 'Complaint submitted.' },
          ],
        },
      ];

      await Complaint.insertMany(sampleComplaints);
      console.log(`Inserted ${sampleComplaints.length} sample complaints.`);
    } else {
      console.log(`Complaints collection already has ${existingComplaints} document(s); skipping sample complaints.`);
    }

    console.log('\nSeed complete! Demo account passwords are read from local environment configuration.');
    console.log('  Admin:   admin@campus.edu');
    console.log('  Staff:   rajesh.staff@campus.edu, priya.staff@campus.edu');
    console.log('  Student: aarav.student@campus.edu, meera.student@campus.edu');
  } catch (error) {
    console.error(`Seed failed: ${error.message}`);
    process.exitCode = 1;
  } finally {
    await mongoose.connection.close();
  }
};

seed();

