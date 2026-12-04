# Trabaho-Purok

Barangay micro-employment board built with Express, vanilla JavaScript, and Microsoft SQL Server.

## Setup

1. Create the `TrabahoPurokDB` database in SQL Server.
2. Run [`sql/schema.sql`](sql/schema.sql), then [`sql/seed.sql`](sql/seed.sql).
3. Add the barangay record for the deployment. Set `DEFAULT_BARANGAY_ID` in `.env` to its ID, or registration uses the first barangay record.
4. Copy `.env.example` to `.env` and set the SQL connection values. Generate a private `JWT_SECRET` with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` and place it in `.env`. Do not commit `.env`.
5. Install dependencies and start the app:

   ```sh
   npm install
   npm start
   ```

6. Create the initial staff account from a trusted terminal with `npm run create-staff`. Public registration intentionally allows only Worker and Employer accounts. Once signed in, staff can create and view additional staff accounts for their own barangay from **Staff accounts**.
7. Configure the `SMTP_*` settings and `PUBLIC_BASE_URL` to enable password reset emails.

The database schema is applied explicitly; the application does not modify the database automatically. Private verification uploads are stored under `uploads/private`, and job images under `uploads/jobs`; back up and protect these directories with the database.
When updating an existing database, rerun `sql/schema.sql` to apply schema updates, including making verification documents optional and the ID number nullable. New verification requests no longer collect ID numbers; any values from older requests are retained in the database but are no longer shown to staff.

## Staff sign-in

The first staff account is provisioned by an administrator; staff accounts cannot be created through public registration.

1. From the project folder, run `npm run create-staff` in a trusted terminal.
2. Enter the staff member’s first name, last name, email, and a password of at least 10 characters when prompted. The account is assigned to `DEFAULT_BARANGAY_ID` when configured, otherwise to the first barangay in the database.
3. Open the app and choose **Staff sign in** (or open `/auth.html?mode=login`). Sign in with the email and password used above. The app detects the `BarangayStaff` role and opens the monitoring dashboard.
4. To add more staff, open **Staff accounts** in the staff dashboard and create an account. New accounts are assigned to the signed-in staff member’s barangay; share the password securely.

## Structure

- `server.js`: Express setup, shared middleware, upload configuration, and job-expiration schedule.
- `routes/auth.js`: registration, login, profile, and password reset.
- `routes/worker.js`: worker skills, availability, applications, job progress, recommendations, and reviews.
- `routes/employer.js`: job posting, applicants, hiring, and worker search.
- `routes/staff.js`: verification moderation, complaints, account status, and dashboard.
- `routes/common.js`: job browsing, notifications, verification submission, and shared endpoints.
- `sql/`: database schema and initial categories/skills.
- `public/`: static registration/login pages and role-specific application UI.
