require('dotenv').config();
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const cron = require('node-cron');
const nodemailer = require('nodemailer');
const { sql, getPool } = require('./db');

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  throw new Error('JWT_SECRET must be configured with at least 32 characters.');
}

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const uploadRoot = path.join(__dirname, 'uploads');
const privateUploadPath = path.join(uploadRoot, 'private');
const jobUploadPath = path.join(uploadRoot, 'jobs');
const profileUploadPath = path.join(uploadRoot, 'profiles');
fs.mkdirSync(privateUploadPath, { recursive: true });
fs.mkdirSync(jobUploadPath, { recursive: true });
fs.mkdirSync(profileUploadPath, { recursive: true });

const fileStorage = destination => multer.diskStorage({
  destination,
  filename: (req, file, callback) => {
    const extensions = {
      'image/jpeg': '.jpg',
      'image/png': '.png',
      'image/webp': '.webp',
      'application/pdf': '.pdf'
    };
    callback(null, `${crypto.randomUUID()}${extensions[file.mimetype] || '.bin'}`);
  }
});
const acceptedMimeTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
const upload = multer({
  storage: fileStorage(privateUploadPath),
  limits: { fileSize: 5 * 1024 * 1024, files: 2 },
  fileFilter: (req, file, callback) => {
    if (!acceptedMimeTypes.has(file.mimetype)) {
      return callback(Object.assign(new Error('Only JPEG, PNG, WebP, or PDF uploads are allowed.'), { status: 400 }));
    }
    callback(null, true);
  }
});
const jobUpload = multer({
  storage: fileStorage(jobUploadPath),
  limits: { fileSize: 5 * 1024 * 1024, files: 5 },
  fileFilter: (req, file, callback) => {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
      return callback(Object.assign(new Error('Job attachments must be JPEG, PNG, or WebP images.'), { status: 400 }));
    }
    callback(null, true);
  }
});
const profileUpload = multer({
  storage: fileStorage(profileUploadPath),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, callback) => {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
      return callback(Object.assign(new Error('Profile photos must be JPEG, PNG, or WebP images.'), { status: 400 }));
    }
    callback(null, true);
  }
});

app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

function isNonEmptyString(value, maxLength) {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= maxLength;
}

function validId(value) {
  return Number.isInteger(Number(value)) && Number(value) > 0;
}

function notify(request, userId, title, message, type, jobId = null) {
  return request
    .input('NotifyUserID', sql.Int, userId)
    .input('NotifyTitle', sql.NVarChar(200), title)
    .input('NotifyMessage', sql.NVarChar(1000), message)
    .input('NotifyType', sql.NVarChar(50), type)
    .input('NotifyJobID', sql.Int, jobId)
    .query(`
      INSERT INTO Notifications (UserID, NotificationTitle, NotificationMessage, NotificationType, RelatedJobID)
      VALUES (@NotifyUserID, @NotifyTitle, @NotifyMessage, @NotifyType, @NotifyJobID)
    `);
}

function updateWorkerProfileCompletion(request, userId) {
  return request
    .input('CompletionUserID', sql.Int, userId)
    .query(`
      UPDATE wp SET ProfileCompletion=CONVERT(tinyint, (
        100.0 * (
          CASE WHEN NULLIF(u.ProfilePicture, '') IS NOT NULL THEN 1 ELSE 0 END +
          CASE WHEN NULLIF(wp.Biography, '') IS NOT NULL THEN 1 ELSE 0 END +
          CASE WHEN wp.ExperienceYears > 0 THEN 1 ELSE 0 END +
          CASE WHEN wp.ExpectedDailyRate IS NOT NULL OR wp.ExpectedHourlyRate IS NOT NULL THEN 1 ELSE 0 END +
          CASE WHEN EXISTS (SELECT 1 FROM WorkerSkills ws WHERE ws.WorkerProfileID=wp.WorkerProfileID) THEN 1 ELSE 0 END +
          CASE WHEN EXISTS (SELECT 1 FROM WorkerAvailability wa WHERE wa.WorkerID=wp.UserID AND wa.IsAvailable=1) THEN 1 ELSE 0 END
        ) / 6.0
      ))
      FROM WorkerProfiles wp
      JOIN Users u ON u.UserID=wp.UserID
      WHERE wp.UserID=@CompletionUserID
    `);
}

async function authenticate(req, res, next) {
  const authorization = req.get('authorization') || '';
  const tokenMatch = authorization.match(/^Bearer (.+)$/i);
  if (!tokenMatch) return res.status(401).json({ message: 'Authentication required.' });

  try {
    const claims = jwt.verify(tokenMatch[1], process.env.JWT_SECRET);
    const pool = await getPool();
    const result = await pool.request()
      .input('UserID', sql.Int, claims.userId)
      .query(`
        SELECT UserID, FirstName, MiddleName, LastName, Email, ContactNumber, ProfilePicture,
               Role, AccountStatus, IsVerified, BarangayID
        FROM Users WHERE UserID = @UserID
      `);
    const user = result.recordset[0];
    if (!user || user.AccountStatus !== 'Active') {
      return res.status(401).json({ message: 'Your session is no longer active.' });
    }
    req.user = user;
    next();
  } catch (error) {
    if (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
      return res.status(401).json({ message: 'Your session is invalid or expired.' });
    }
    next(error);
  }
}

function allowRoles(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.Role)) {
      return res.status(403).json({ message: 'You do not have permission to perform this action.' });
    }
    next();
  };
}

function requireVerified(req, res, next) {
  if (!req.user.IsVerified) {
    return res.status(403).json({ message: 'Complete barangay verification before using this feature.' });
  }
  next();
}

const routeServices = {
  app, sql, getPool, crypto, fs, path, bcrypt, jwt, multer, nodemailer,
  authenticate, allowRoles, requireVerified, upload, jobUpload, profileUpload,
  privateUploadPath, jobUploadPath, profileUploadPath,
  notify, updateWorkerProfileCompletion, isNonEmptyString, validId
};

require('./routes/auth')(routeServices);
require('./routes/worker')(routeServices);
require('./routes/employer')(routeServices);
require('./routes/staff')(routeServices);
require('./routes/common')(routeServices);

async function expirePastDeadlineJobs() {
  const pool = await getPool();
  await pool.request().query(`
    DECLARE @Expired TABLE (JobID INT, EmployerID INT, PreviousStatus NVARCHAR(30));
    BEGIN TRANSACTION;
      UPDATE Jobs
      SET JobStatus='Expired', UpdatedAt=SYSUTCDATETIME()
      OUTPUT inserted.JobID, inserted.EmployerID, deleted.JobStatus
        INTO @Expired (JobID, EmployerID, PreviousStatus)
      WHERE JobStatus='Open' AND ApplicationDeadline<=SYSUTCDATETIME();

      INSERT INTO JobStatusHistory (JobID, ChangedBy, PreviousStatus, NewStatus, Remarks)
      SELECT e.JobID, e.EmployerID, e.PreviousStatus, 'Expired', 'Application deadline passed'
      FROM @Expired e;

      INSERT INTO Notifications (UserID, NotificationTitle, NotificationMessage, NotificationType, RelatedJobID)
      SELECT e.EmployerID, 'Job expired', 'Your job posting expired because its application deadline passed.',
        'job', e.JobID
      FROM @Expired e;
    COMMIT TRANSACTION;
  `);
}

app.use('/api', (req, res) => {
  res.status(404).json({ message: 'API endpoint not found.' });
});

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error instanceof multer.MulterError) {
    return res.status(400).json({ message: error.code === 'LIMIT_FILE_SIZE'
      ? 'Uploaded file exceeds the 5 MB limit.'
      : 'Invalid upload. Check the number and size of files.' });
  }
  if (error.status && error.status < 500) {
    return res.status(error.status).json({ message: error.message });
  }
  console.error('Request failed:', error.message);
  res.status(500).json({ message: 'An unexpected server error occurred.' });
});

if (require.main === module) {
  expirePastDeadlineJobs().catch(error => console.error('Initial job expiration check failed:', error.message));
  cron.schedule('*/5 * * * *', () => {
    expirePastDeadlineJobs().catch(error => {
      console.error('Job expiration task failed:', error.message);
    });
  });
  app.listen(PORT, () => {
    console.log(`Trabaho-Purok server listening on http://localhost:${PORT}`);
  });
}

module.exports = app;
