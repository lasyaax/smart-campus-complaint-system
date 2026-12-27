# Smart Campus Complaint & Service Management Portal

## Overview

A web-based campus complaint and service management system where students submit and track issues, staff review and resolve complaints, and administrators manage users and monitor service activity.

## Features

- Student registration and login with JWT authentication
- Role-based access control for `STUDENT`, `STAFF`, and `ADMIN`
- Complaint creation, tracking, and editing while Pending
- Staff complaint review, claim/assignment, and status updates
- Resolution notes and complaint status history
- Admin dashboard, complaint oversight, user management, and role changes
- MongoDB persistence through Mongoose
- REST APIs and responsive HTML/CSS/JavaScript frontend

## Roles

### Student
- Register and sign in
- Create and view personal complaints
- Edit or delete complaints while Pending
- Track status and resolution information

### Staff
- View assigned complaints and available Pending complaints
- Claim available work
- Update assigned complaint status and resolution details

### Admin
- View dashboard statistics and all complaints
- Assign complaints and manage status
- View users and update roles
- Delete user accounts subject to backend rules

## Technology Stack

- HTML, CSS, JavaScript
- Node.js and Express.js
- MongoDB and Mongoose
- JWT authentication
- bcryptjs password hashing

## Requirements

- Node.js and npm
- A MongoDB Atlas database or compatible MongoDB deployment

## Environment Setup

Copy `.env.example` to `.env` and set the values privately. Use your own MongoDB connection string and a long random JWT secret. Keep `.env` out of Git.

`SEED_DEMO_PASSWORD` is used only when creating demo accounts with the seed script. Set it privately if you run the seed command. The same value is used for the seeded demo users; existing users are not assigned a new password by a normal seed run.

## Running Locally

```powershell
Copy-Item .env.example .env
npm.cmd install
npm.cmd start
```

The server listens on `http://localhost:5000`. In PowerShell, use `npm.cmd` if the `npm.ps1` execution policy blocks `npm`.

To seed missing demo accounts and sample complaints:

```powershell
npm.cmd run seed
```

The normal seed command does not reset collections. Do not pass `--reset` unless you intend to clear existing users and complaints.

## API

Base URL: `http://localhost:5000`

Health:

- `GET /api/health`

Authentication:

- `POST /api/auth/register`
- `POST /api/auth/login`
- `GET /api/auth/me`

User profile:

- `GET /api/users/me`
- `PUT /api/users/me`
- `DELETE /api/users/me`

Complaints:

- `POST /api/complaints`
- `GET /api/complaints`
- `GET /api/complaints/:id`
- `PUT /api/complaints/:id`
- `DELETE /api/complaints/:id`
- `PUT /api/complaints/:id/assign`
- `PUT /api/complaints/:id/status`

Admin:

- `GET /api/admin/dashboard`
- `GET /api/admin/complaints`
- `GET /api/admin/users`
- `PATCH /api/admin/users/:id/role`
- `DELETE /api/admin/users/:id`

Protected APIs require `Authorization: Bearer <JWT>`. Public registration always creates a `STUDENT` account. Complaint list endpoints support search, category, status, priority, date range, sorting, and pagination filters.

## Testing

Run the existing Node test suite:

```powershell
npm.cmd test
```

For live API checks, import the collection and local environment under `postman/`. Set seeded account passwords privately in Postman before running the collection.

## Project Structure

```text
src/          Express app, server, routes, controllers, models, middleware, and utilities
public/       Frontend HTML, CSS, and JavaScript
scripts/      Database seed script
postman/      Postman API collection and local environment template
tests/        Node test suite
```

## Security

Never commit `.env`, database credentials, JWT secrets, tokens, or private passwords. `.env.example` contains placeholders only.