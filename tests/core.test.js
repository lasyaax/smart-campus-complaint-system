process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_secret_for_unit_tests_only_1234567890';
process.env.BCRYPT_SALT_ROUNDS = '4'; // Faster hashing during unit tests

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

const app = require('../src/app');
const User = require('../src/models/User');
const { authorize } = require('../src/middleware/authMiddleware');
const validateObjectId = require('../src/middleware/validateObjectId');
const { errorHandler } = require('../src/middleware/errorMiddleware');
const Complaint = require('../src/models/Complaint');
const {
  createComplaint,
  getComplaintById,
  updateComplaintStatus,
  assignComplaint,
} = require('../src/controllers/complaintController');
const generateToken = require('../src/utils/generateToken');
const { escapeRegex, buildComplaintQuery } = require('../src/utils/complaintQuery');
const { ROLES, CATEGORIES, PRIORITIES, STATUS_VALUES } = require('../src/utils/constants');

// Helper to create mock Express res object for middleware unit tests
const createMockRes = () => {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  return res;
};

test('generateToken signs valid JWT containing id and role without password', () => {
  const fakeUser = {
    _id: new mongoose.Types.ObjectId(),
    role: ROLES.STUDENT,
    password: 'should_not_be_in_token',
  };

  const token = generateToken(fakeUser);
  const decoded = jwt.verify(token, process.env.JWT_SECRET);

  assert.equal(decoded.id, fakeUser._id.toString());
  assert.equal(decoded.role, ROLES.STUDENT);
  assert.equal(decoded.password, undefined);
});

test('User model hashes password on save hook and strips password in toJSON', async () => {
  const user = new User({
    name: 'Test Student',
    email: 'TEST@CAMPUS.EDU',
    password: 'Password@123',
  });

  // Run Mongoose schema pre-save hook directly without a live DB connection
  await new Promise((resolve, reject) => {
    user.schema.s.hooks.execPre('save', user, (err) => (err ? reject(err) : resolve()));
  });

  assert.equal(user.email, 'test@campus.edu');
  assert.equal(user.role, ROLES.STUDENT);
  assert.notEqual(user.password, 'Password@123');
  assert.equal(await user.matchPassword('Password@123'), true);
  assert.equal(await user.matchPassword('WrongPassword'), false);

  const json = user.toJSON();
  assert.equal(json.password, undefined);
  assert.equal(json.__v, undefined);
});

test('legacy lowercase user roles are exposed canonically in uppercase', () => {
  const legacyStaff = User.hydrate({
    _id: new mongoose.Types.ObjectId(),
    name: 'Legacy Staff',
    email: 'legacy.staff@campus.edu',
    role: 'staff',
  });

  assert.equal(legacyStaff.role, ROLES.STAFF);
  assert.equal(legacyStaff.toJSON().role, ROLES.STAFF);
});

test('authorize middleware enforces authentication (401) and RBAC (403)', () => {
  const adminOnly = authorize(ROLES.ADMIN);

  // Missing req.user -> 401
  const res401 = createMockRes();
  adminOnly({}, res401, () => assert.fail('next should not be called without req.user'));
  assert.equal(res401.statusCode, 401);

  // Wrong role -> 403
  const res403 = createMockRes();
  adminOnly(
    { user: { role: ROLES.STUDENT } },
    res403,
    () => assert.fail('next should not be called for student')
  );
  assert.equal(res403.statusCode, 403);

  // Allowed role -> calls next()
  let nextCalled = false;
  adminOnly({ user: { role: ROLES.ADMIN } }, createMockRes(), () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, true);
});

test('validateObjectId rejects invalid IDs with 400 and passes valid ObjectIds', () => {
  const mw = validateObjectId('id');

  const res = createMockRes();
  mw({ params: { id: 'not-an-id' } }, res, () => assert.fail('should reject invalid id'));
  assert.equal(res.statusCode, 400);

  let passed = false;
  mw({ params: { id: new mongoose.Types.ObjectId().toString() } }, createMockRes(), () => {
    passed = true;
  });
  assert.equal(passed, true);
});

test('buildComplaintQuery filters, escapes regex search, handles dates, and bounds pagination', () => {
  assert.equal(escapeRegex('Lab (204)?*'), 'Lab \\(204\\)\\?\\*');

  const result = buildComplaintQuery(
    {
      search: 'Lab (204)',
      category: CATEGORIES[0],
      status: STATUS_VALUES[0],
      priority: PRIORITIES[2],
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      page: '2',
      limit: '500', // should clamp to 100
      order: 'asc',
      sortBy: 'priority',
    },
    { studentId: 'student123' }
  );

  assert.equal(result.filter.studentId, 'student123');
  assert.equal(result.filter.category, 'Electrical');
  assert.equal(result.filter.status, 'Pending');
  assert.equal(result.filter.priority, 'High');
  assert.equal(result.filter.$or.length, 3);
  assert.equal(result.filter.createdAt.$gte.toISOString(), '2026-01-01T00:00:00.000Z');
  assert.equal(result.filter.createdAt.$lte.toISOString(), '2026-12-31T23:59:59.999Z');
  assert.equal(result.limit, 100);
  assert.equal(result.skip, 100);
  assert.deepEqual(result.sort, { priority: 1 });

  assert.throws(
    () => buildComplaintQuery({ category: 'InvalidCategory' }),
    (err) => err.statusCode === 400
  );
});

test('staff queue query keeps assigned and unassigned pending scope alongside search', () => {
  const staffId = new mongoose.Types.ObjectId();
  const scoped = buildComplaintQuery(
    { search: 'broken fan', status: 'Pending' },
    {
      $and: [
        {
          $or: [
            { assignedStaff: staffId },
            { assignedStaff: null, status: 'Pending' },
          ],
        },
      ],
    }
  ).filter;

  assert.equal(scoped.$and[0].$or[0].assignedStaff, staffId);
  assert.equal(scoped.$and[0].$or[1].assignedStaff, null);
  assert.equal(scoped.status, 'Pending');
  assert.equal(scoped.$or.length, 3);
});

test('errorHandler maps Mongoose/MongoDB errors to proper HTTP status codes', () => {
  const dupRes = createMockRes();
  errorHandler({ code: 11000, keyValue: { email: 'a@b.com' } }, {}, dupRes, () => {});
  assert.equal(dupRes.statusCode, 409);

  const castRes = createMockRes();
  errorHandler({ name: 'CastError', path: '_id', value: 'bad' }, {}, castRes, () => {});
  assert.equal(castRes.statusCode, 400);

  const valRes = createMockRes();
  errorHandler(
    { name: 'ValidationError', errors: { title: { message: 'Title is required' } } },
    {},
    valRes,
    () => {}
  );
  assert.equal(valRes.statusCode, 400);
  assert.deepEqual(valRes.body.errors, ['Title is required']);
});

test('staff cannot reopen a Resolved complaint (returns 403)', async () => {
  const staffId = new mongoose.Types.ObjectId();
  const originalFindById = Complaint.findById;

  Complaint.findById = async () => ({
    _id: new mongoose.Types.ObjectId(),
    status: 'Resolved',
    assignedStaff: staffId,
  });

  try {
    const res = createMockRes();
    await updateComplaintStatus(
      {
        params: { id: new mongoose.Types.ObjectId().toString() },
        user: { _id: staffId, role: ROLES.STAFF },
        body: { status: 'In Progress' },
      },
      res,
      (err) => assert.fail(`Unexpected error: ${err?.message}`)
    );
    assert.equal(res.statusCode, 403);
  } finally {
    Complaint.findById = originalFindById;
  }
});

test('staff claim assigns only the authenticated staff user', async () => {
  const staffId = new mongoose.Types.ObjectId();
  const attackerChosenStaffId = new mongoose.Types.ObjectId();
  const complaintId = new mongoose.Types.ObjectId();
  const originalFindOneAndUpdate = Complaint.findOneAndUpdate;
  const originalFindById = Complaint.findById;
  let capturedFilter;
  let capturedUpdate;

  Complaint.findOneAndUpdate = async (filter, update) => {
    capturedFilter = filter;
    capturedUpdate = update;
    return { _id: complaintId };
  };
  const populatedDoc = { _id: complaintId, assignedStaff: staffId, status: 'Assigned' };
  Complaint.findById = () => ({
    populate() { return this; },
    then(resolve, reject) { return Promise.resolve(populatedDoc).then(resolve, reject); },
  });

  try {
    const res = createMockRes();
    await assignComplaint(
      {
        params: { id: complaintId.toString() },
        user: { _id: staffId, role: ROLES.STAFF, name: 'Assigned Staff' },
        body: { staffId: attackerChosenStaffId.toString(), note: 'Taking this request.' },
      },
      res,
      (err) => assert.fail(`Unexpected error: ${err?.message}`)
    );

    assert.equal(res.statusCode, 200);
    assert.equal(capturedFilter.assignedStaff, null);
    assert.equal(capturedFilter.status, 'Pending');
    assert.equal(capturedUpdate.$set.assignedStaff, staffId);
    assert.equal(capturedUpdate.$set.status, 'Assigned');
    assert.equal(capturedUpdate.$push.statusHistory.changedBy, staffId);
    assert.notEqual(capturedUpdate.$set.assignedStaff, attackerChosenStaffId);
  } finally {
    Complaint.findOneAndUpdate = originalFindOneAndUpdate;
    Complaint.findById = originalFindById;
  }
});

test('complaint creation rejects a missing required priority before database write', async () => {
  const originalCreate = Complaint.create;
  Complaint.create = async () => assert.fail('database write must not happen for invalid input');

  try {
    const res = createMockRes();
    await createComplaint(
      {
        user: { _id: new mongoose.Types.ObjectId(), role: ROLES.STUDENT },
        body: {
          title: 'Broken classroom fan',
          description: 'The ceiling fan is not working in the lecture room.',
          category: 'Classroom',
          location: 'Building A, Room 12',
        },
      },
      res,
      (err) => assert.fail(`Unexpected error: ${err?.message}`)
    );
    assert.equal(res.statusCode, 400);
    assert.match(res.body.message, /priority/i);
  } finally {
    Complaint.create = originalCreate;
  }
});

test('student cannot read another student complaint by ID', async () => {
  const ownerId = new mongoose.Types.ObjectId();
  const otherStudentId = new mongoose.Types.ObjectId();
  const complaintId = new mongoose.Types.ObjectId();
  const originalFindById = Complaint.findById;
  const complaint = {
    _id: complaintId,
    studentId: { _id: ownerId, equals: (id) => ownerId.equals(id) },
    assignedStaff: null,
    status: 'Pending',
  };
  Complaint.findById = () => ({
    populate() { return this; },
    then(resolve, reject) { return Promise.resolve(complaint).then(resolve, reject); },
  });

  try {
    const res = createMockRes();
    await getComplaintById(
      { params: { id: complaintId.toString() }, user: { _id: otherStudentId, role: ROLES.STUDENT } },
      res,
      (err) => assert.fail(`Unexpected error: ${err?.message}`)
    );
    assert.equal(res.statusCode, 403);
  } finally {
    Complaint.findById = originalFindById;
  }
});

test('Express app serves health endpoint, 404s, and blocks unauthenticated protected routes', async () => {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const uiRes = await fetch(`${baseUrl}/`);
    const uiHtml = await uiRes.text();
    assert.equal(uiRes.status, 200);
    assert.match(uiHtml, /Smart Campus/);
    assert.doesNotMatch(
      uiRes.headers.get('content-security-policy') || '',
      /upgrade-insecure-requests/
    );

    const spaRes = await fetch(`${baseUrl}/profile`);
    const spaHtml = await spaRes.text();
    assert.equal(spaRes.status, 200);
    assert.match(spaHtml, /Smart Campus/);

    const healthRes = await fetch(`${baseUrl}/api/health`);
    const healthBody = await healthRes.json();
    assert.equal(healthRes.status, 200);
    assert.equal(healthBody.success, true);

    const userMeRes = await fetch(`${baseUrl}/api/users/me`);
    assert.equal(userMeRes.status, 401);

    const complaintsRes = await fetch(`${baseUrl}/api/complaints`);
    assert.equal(complaintsRes.status, 401);

    const adminRes = await fetch(`${baseUrl}/api/admin/dashboard`);
    assert.equal(adminRes.status, 401);

    const notFoundRes = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(notFoundRes.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

