# Viva & Evaluation Guide

Use this guide to prepare for your backend evaluation. Every concept below maps directly to real code in this repository.

---

## 1. Request Lifecycle (How Everything Connects)

```text
Client (Postman)
   │
   ▼
src/server.js        (loads .env via dotenv → calls connectDB() → starts HTTP server)
   │
   ▼
src/app.js           (helmet → cors → morgan → express.json → mounts /api/* routes)
   │
   ▼
src/routes/*.js      (matches URL + runs middleware chain: protect → authorize → validateObjectId)
   │
   ▼
src/controllers/*.js (business logic, ownership checks, query building, aggregation)
   │
   ▼
src/models/*.js      (Mongoose schemas, bcrypt pre-save hook, validation, indexes)
   │
   ▼
MongoDB Atlas        (persists documents in `users` and `complaints` collections)
   │
   ▼
errorMiddleware.js   (catches any forwarded error via next(err) → clean JSON response)
```

---

## 2. Suggested Team Contribution Division (for 3–4 members)

> **Important:** Adjust this to match what **you personally** coded and practiced explaining.

- **Member 1 — Database & Core Setup:** `src/config/db.js`, `src/models/User.js`, `src/models/Complaint.js`, `src/utils/constants.js`, `scripts/seed.js`, MongoDB Atlas cluster setup & `.env` management.
- **Member 2 — Authentication & Security Middleware:** `src/controllers/authController.js`, `src/routes/authRoutes.js`, `src/middleware/authMiddleware.js`, `src/utils/generateToken.js`, `src/middleware/errorMiddleware.js`, `src/middleware/validateObjectId.js`.
- **Member 3 — Complaint CRUD & Workflow:** `src/controllers/complaintController.js`, `src/routes/complaintRoutes.js`, `src/utils/complaintQuery.js` (ownership rules, assignment, status transitions, search/filter/pagination).
- **Member 4 — Admin Analytics & Testing:** `src/controllers/adminController.js`, `src/routes/adminRoutes.js` (MongoDB `$facet`/`$group` aggregation), `tests/core.test.js`, `postman/SmartCampus.postman_collection.json`.

---

## 3. High-Probability Viva Questions & Model Answers

### Q1. How is MongoDB connected to your application?
- In `src/server.js`, `require('dotenv').config()` loads `MONGO_URI` from `.env` into `process.env`.
- Before calling `app.listen()`, `startServer()` awaits `connectDB()` from `src/config/db.js`.
- `connectDB()` calls `mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 })` and attaches `connected`, `error`, and `disconnected` event listeners.
- Connecting *before* listening guarantees the API doesn't accept requests while the database is down.

### Q2. How are database credentials configured and kept safe?
- Real credentials live only in `.env`, which is listed in `.gitignore` so it is never committed to Git.
- Only `.env.example` (with placeholder values) is committed so teammates know which variables to set.
- Code reads `process.env.MONGO_URI` and `process.env.JWT_SECRET` instead of hard-coding secrets.

### Q3. How are passwords securely stored?
- In `src/models/User.js`, a Mongoose `pre('save')` hook checks `if (!this.isModified('password')) return next();` (avoids double-hashing on profile edits).
- It generates a random salt using `bcrypt.genSalt(saltRounds)` and hashes with `bcrypt.hash(this.password, salt)`.
- Because bcrypt is a salted, one-way, slow cryptographic hash, even identical passwords produce different hashes and cannot be reversed.
- `select: false` hides the password hash from normal queries, and `toJSON` deletes `password` and `__v` from API responses.

### Q4. How do registration and login work?
- **Register (`POST /api/auth/register`):** validates inputs, lowercases email, checks for duplicates (`409`), forces `role: 'student'` (prevents attackers from registering as `admin`), creates user (pre-save hook hashes password), signs and returns JWT.
- **Login (`POST /api/auth/login`):** queries user with `.select('+password')`, compares plain password against stored hash via `user.matchPassword()` (`bcrypt.compare`), returns generic `"Invalid email or password"` (`401`) on mismatch to avoid email enumeration, and returns a signed JWT on success.

### Q5. What is the difference between Authentication and Authorization?
- **Authentication (`protect` middleware):** verifies *who you are* by checking the `Authorization: Bearer <token>` header with `jwt.verify(token, process.env.JWT_SECRET)` and loading the user from MongoDB. Failure returns **`401 Unauthorized`**.
- **Authorization (`authorize(...roles)` + ownership checks):** verifies *what you are allowed to do*. For example, only `admin` can call `/api/admin/dashboard` or `/assign`; a `student` can only edit/delete their own `Pending` complaint; a `staff` member can only update status on complaints assigned to them. Failure returns **`403 Forbidden`**.

### Q6. Why did you implement custom middleware instead of checking tokens inside every controller?
- Middleware (`protect`, `authorize`, `validateObjectId`, `errorHandler`) follows the **DRY (Don't Repeat Yourself)** principle, keeps controllers focused purely on business logic, and guarantees routes cannot accidentally forget an auth or ID-format check.

### Q7. How do you protect user/complaint information from common attacks?
- **No privilege escalation:** `/api/auth/register` ignores any `role` field in `req.body`.
- **No mass assignment:** `createComplaint` and `updateComplaint` explicitly whitelist allowed fields; `studentId` always comes from `req.user._id`.
- **Data scoping:** `GET /api/complaints` filters by `studentId` for students and `assignedStaff` for staff.
- **Safe search:** `escapeRegex()` escapes user search input before building a RegExp.
- **Request hardening:** `helmet()` sets security headers, `express.json({ limit: '10kb' })` caps payload size, and `errorHandler` hides stack traces in production.

### Q8. How does the Admin Dashboard work internally?
- `GET /api/admin/dashboard` runs a **MongoDB Aggregation Pipeline** using `$facet` and `$group` inside `src/controllers/adminController.js`.
- In a single database query, MongoDB computes total complaints, counts by status, counts by category (sorted descending), and counts by priority. `toCountMap()` ensures every enum key appears with `0` if empty.

### Q9. Why did you structure the folders this way?
- Separation of concerns (**Config / Models / Middleware / Controllers / Routes / Utils**) makes the codebase easy to read, debug, test, and divide across team members.
- `app.js` is separated from `server.js` so automated tests (`tests/core.test.js`) can import the Express app without immediately opening a database connection or binding a fixed port.

---

## 4. 5-Minute Live Postman Demo Script

1. **`GET /api/health`** → show server running & MongoDB `connected`.
2. **`POST /api/auth/login` (Student)** → show JWT returned & auto-saved.
3. **`POST /api/complaints`** → report `"Ceiling fan sparking in Lab 302"` (show `status: "Pending"` and `statusHistory` entry #1).
4. **Show RBAC:** call **`GET /api/admin/dashboard`** using the Student token → show **`403 Forbidden`**.
5. **`POST /api/auth/login` (Admin)** → call **`GET /api/admin/users?role=staff`** & **`PUT /api/complaints/:id/assign`** → status becomes `"Assigned"`.
6. **`POST /api/auth/login` (Staff)** → call **`PUT /api/complaints/:id/status`** with `"In Progress"`, then `"Resolved"` → show updated `resolvedAt`, `resolutionNote`, and full `statusHistory` audit trail.
7. **`GET /api/admin/dashboard`** (Admin token) → show live MongoDB aggregation counts updated!
8. **Show MongoDB Atlas** → refresh `users` collection to prove passwords are stored as `$2a$10$...` bcrypt hashes, never plain text.

