module.exports = function registerStaffRoutes({ app, sql, getPool, bcrypt, authenticate, allowRoles, notify, validId, isNonEmptyString }) {
  app.get('/api/staff/team', authenticate, allowRoles('BarangayStaff'), async (req, res, next) => {
    try {
      const pool = await getPool();
      const result = await pool.request()
        .input('BarangayID', sql.Int, req.user.BarangayID)
        .query(`
          SELECT UserID, FirstName, LastName, Email, CreatedAt
          FROM Users
          WHERE BarangayID=@BarangayID AND Role='BarangayStaff'
          ORDER BY CreatedAt, UserID
        `);
      res.json({ staff: result.recordset });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/staff/team', authenticate, allowRoles('BarangayStaff'), async (req, res, next) => {
    const { firstName, lastName, email, password } = req.body || {};
    if (!isNonEmptyString(firstName, 100) || !isNonEmptyString(lastName, 100) ||
        !isNonEmptyString(email, 255) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        typeof password !== 'string' || password.length < 10 || password.length > 200) {
      return res.status(400).json({ message: 'Provide valid names, email, and a password between 10 and 200 characters.' });
    }

    try {
      const pool = await getPool();
      const passwordHash = await bcrypt.hash(password, 12);
      const result = await pool.request()
        .input('BarangayID', sql.Int, req.user.BarangayID)
        .input('FirstName', sql.NVarChar(100), firstName.trim())
        .input('LastName', sql.NVarChar(100), lastName.trim())
        .input('Email', sql.NVarChar(255), email.trim().toLowerCase())
        .input('PasswordHash', sql.NVarChar(255), passwordHash)
        .query(`
          INSERT INTO Users (BarangayID, FirstName, LastName, Email, PasswordHash, Role, IsVerified)
          OUTPUT INSERTED.UserID
          VALUES (@BarangayID, @FirstName, @LastName, @Email, @PasswordHash, 'BarangayStaff', 1)
        `);
      res.status(201).json({ message: 'Staff account created.', userId: result.recordset[0].UserID });
    } catch (error) {
      if (error.number === 2627 || error.number === 2601) {
        return res.status(409).json({ message: 'That email address is already registered.' });
      }
      next(error);
    }
  });

  app.get('/api/staff/verifications', authenticate, allowRoles('BarangayStaff'), async (req, res, next) => {
    const status = req.query.status || 'Pending';
    if (!['Pending', 'Verified', 'Rejected', 'All'].includes(status)) {
      return res.status(400).json({ message: 'Invalid verification status filter.' });
    }
    try {
      const pool = await getPool();
      const result = await pool.request()
        .input('BarangayID', sql.Int, req.user.BarangayID)
        .input('Status', sql.NVarChar(30), status === 'All' ? null : status)
        .query(`
          SELECT v.VerificationID, v.UserID, v.IDType, v.IDImage, v.ProofOfResidency,
                 v.VerificationStatus, v.ReviewRemarks, v.SubmittedAt, v.ReviewedAt,
                 u.FirstName, u.LastName, u.Email, u.Role,
                 reviewer.FirstName AS ReviewerFirstName, reviewer.LastName AS ReviewerLastName
          FROM VerificationRequests v
          JOIN Users u ON u.UserID=v.UserID
          LEFT JOIN Users reviewer ON reviewer.UserID=v.ReviewedBy
          WHERE u.BarangayID=@BarangayID AND (@Status IS NULL OR v.VerificationStatus=@Status)
          ORDER BY CASE v.VerificationStatus WHEN 'Pending' THEN 0 WHEN 'Verified' THEN 1 ELSE 2 END,
                   v.SubmittedAt DESC
        `);
      res.json({ requests: result.recordset });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/staff/complaints', authenticate, allowRoles('BarangayStaff'), async (req, res, next) => {
    try {
      const pool = await getPool();
      const result = await pool.request()
        .input('BarangayID', sql.Int, req.user.BarangayID)
        .query(`
          SELECT c.*, reporter.FirstName AS ReporterFirstName, reporter.LastName AS ReporterLastName,
                 reported.FirstName AS ReportedFirstName, reported.LastName AS ReportedLastName,
                 j.JobTitle
          FROM Complaints c
          JOIN Users reporter ON reporter.UserID=c.ReportedBy
          LEFT JOIN Users reported ON reported.UserID=c.ReportedUserID
          LEFT JOIN Jobs j ON j.JobID=c.JobID
          WHERE reporter.BarangayID=@BarangayID
          ORDER BY CASE c.ComplaintStatus WHEN 'Pending' THEN 0 WHEN 'Under Review' THEN 1 ELSE 2 END,
            c.CreatedAt
        `);
      res.json({ complaints: result.recordset });
    } catch (error) {
      next(error);
    }
  });

  app.patch('/api/staff/complaints/:id', authenticate, allowRoles('BarangayStaff'), async (req, res, next) => {
    if (!validId(req.params.id)) return res.status(400).json({ message: 'Invalid complaint ID.' });
    const { status, remarks, suspendReportedUser } = req.body || {};
    if (!['Under Review', 'Resolved', 'Dismissed'].includes(status) ||
        (remarks !== undefined && (typeof remarks !== 'string' || remarks.length > 1000)) ||
        (suspendReportedUser !== undefined && typeof suspendReportedUser !== 'boolean')) {
      return res.status(400).json({ message: 'Invalid complaint update.' });
    }
    try {
      const pool = await getPool();
      const transaction = new sql.Transaction(pool);
      await transaction.begin();
      try {
        const updated = await new sql.Request(transaction)
          .input('ComplaintID', sql.Int, Number(req.params.id))
          .input('BarangayID', sql.Int, req.user.BarangayID)
          .input('Status', sql.NVarChar(30), status)
          .input('ReviewedBy', sql.Int, req.user.UserID)
          .input('Remarks', sql.NVarChar(1000), remarks || null)
          .query(`
            UPDATE c SET ComplaintStatus=@Status, ReviewedBy=@ReviewedBy, AdminRemarks=@Remarks,
              ResolvedAt=CASE WHEN @Status IN ('Resolved', 'Dismissed') THEN SYSUTCDATETIME() ELSE NULL END
            OUTPUT inserted.ReportedBy, inserted.ReportedUserID
            FROM Complaints c JOIN Users u ON u.UserID=c.ReportedBy
            WHERE c.ComplaintID=@ComplaintID AND u.BarangayID=@BarangayID
          `);
        if (!updated.recordset.length) {
          await transaction.rollback();
          return res.status(404).json({ message: 'Complaint not found.' });
        }
        const { ReportedBy, ReportedUserID } = updated.recordset[0];
        if (suspendReportedUser && ReportedUserID) {
          const suspended = await new sql.Request(transaction)
            .input('UserID', sql.Int, ReportedUserID)
            .input('BarangayID', sql.Int, req.user.BarangayID)
            .input('StaffID', sql.Int, req.user.UserID)
            .query(`
              UPDATE Users SET AccountStatus='Suspended', UpdatedAt=SYSUTCDATETIME()
              OUTPUT inserted.UserID
              WHERE UserID=@UserID AND BarangayID=@BarangayID AND UserID<>@StaffID AND Role<>'BarangayStaff'
            `);
          if (suspended.recordset.length) {
            await notify(new sql.Request(transaction), ReportedUserID,
              'Account suspended', 'Your account was suspended by barangay staff. Contact the barangay office for details.',
              'account');
          }
        }
        await notify(new sql.Request(transaction), ReportedBy, 'Complaint update',
          `Your complaint is now ${status.toLowerCase()}.`, 'complaint');
        await transaction.commit();
        res.json({ message: 'Complaint updated.' });
      } catch (error) {
        await transaction.rollback();
        throw error;
      }
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/staff/dashboard', authenticate, allowRoles('BarangayStaff'), async (req, res, next) => {
    try {
      const pool = await getPool();
      const counts = await pool.request()
        .input('BarangayID', sql.Int, req.user.BarangayID)
        .query(`
          SELECT
            (SELECT COUNT(*) FROM Users WHERE BarangayID=@BarangayID AND Role='Worker') AS TotalWorkers,
            (SELECT COUNT(*) FROM Users WHERE BarangayID=@BarangayID AND Role='Employer') AS TotalEmployers,
            (SELECT COUNT(*) FROM Users WHERE BarangayID=@BarangayID AND IsVerified=1 AND Role IN ('Worker','Employer')) AS VerifiedAccounts,
            (SELECT COUNT(*) FROM Users WHERE BarangayID=@BarangayID AND IsVerified=0 AND Role IN ('Worker','Employer')) AS UnverifiedAccounts,
            (SELECT COUNT(*) FROM Jobs WHERE BarangayID=@BarangayID AND JobStatus='Open' AND ApplicationDeadline>SYSUTCDATETIME()) AS OpenJobs,
            (SELECT COUNT(*) FROM Jobs WHERE BarangayID=@BarangayID AND JobStatus IN ('Assigned', 'In Progress')) AS InProgressJobs,
            (SELECT COUNT(*) FROM Jobs WHERE BarangayID=@BarangayID AND JobStatus='Completed') AS CompletedJobs,
            (SELECT COUNT(*) FROM Jobs WHERE BarangayID=@BarangayID AND JobStatus='Expired') AS ExpiredJobs,
            (SELECT COUNT(*) FROM Jobs WHERE BarangayID=@BarangayID AND JobStatus='Cancelled') AS CancelledJobs,
            (SELECT COUNT(*) FROM VerificationRequests v JOIN Users u ON u.UserID=v.UserID
              WHERE u.BarangayID=@BarangayID AND v.VerificationStatus='Pending') AS PendingVerifications,
            (SELECT COUNT(*) FROM Complaints c JOIN Users u ON u.UserID=c.ReportedBy
              WHERE u.BarangayID=@BarangayID AND c.ComplaintStatus IN ('Pending', 'Under Review')) AS OpenComplaints,
            (SELECT COUNT(DISTINCT a.WorkerID) FROM JobApplications a JOIN Jobs j ON j.JobID=a.JobID
              WHERE j.BarangayID=@BarangayID AND j.JobStatus='Completed' AND a.ApplicationStatus='Accepted') AS ResidentsEmployed
        `);
      const skills = await pool.request()
        .input('BarangayID', sql.Int, req.user.BarangayID)
        .query(`
          SELECT TOP (10) s.SkillName, COUNT(*) AS WorkerCount
          FROM WorkerSkills ws
          JOIN Skills s ON s.SkillID=ws.SkillID
          JOIN WorkerProfiles wp ON wp.WorkerProfileID=ws.WorkerProfileID
          JOIN Users u ON u.UserID=wp.UserID
          WHERE u.BarangayID=@BarangayID AND u.IsVerified=1
          GROUP BY s.SkillName ORDER BY COUNT(*) DESC, s.SkillName
        `);
      const categories = await pool.request()
        .input('BarangayID', sql.Int, req.user.BarangayID)
        .query(`
          SELECT TOP (8) c.CategoryName, COUNT(*) AS JobCount
          FROM Jobs j
          JOIN JobCategories c ON c.CategoryID=j.CategoryID
          WHERE j.BarangayID=@BarangayID
          GROUP BY c.CategoryName ORDER BY COUNT(*) DESC, c.CategoryName
        `);
      const puroks = await pool.request()
        .input('BarangayID', sql.Int, req.user.BarangayID)
        .query(`
          SELECT TOP (8) j.Purok, COUNT(*) AS JobCount
          FROM Jobs j
          WHERE j.BarangayID=@BarangayID
          GROUP BY j.Purok ORDER BY COUNT(*) DESC, j.Purok
        `);
      res.json({
        statistics: counts.recordset[0],
        mostRequestedSkills: skills.recordset,
        jobDemandByCategory: categories.recordset,
        jobsByPurok: puroks.recordset
      });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/staff/users', authenticate, allowRoles('BarangayStaff'), async (req, res, next) => {
    const { q, role, status, verified } = req.query;
    if ((role && !['Worker', 'Employer'].includes(role)) ||
        (status && !['Active', 'Suspended', 'Deactivated'].includes(status)) ||
        (verified !== undefined && !['0', '1', ''].includes(verified))) {
      return res.status(400).json({ message: 'Invalid resident filter.' });
    }
    try {
      const pool = await getPool();
      const result = await pool.request()
        .input('BarangayID', sql.Int, req.user.BarangayID)
        .input('Search', sql.NVarChar(200), q ? `%${String(q).slice(0, 100)}%` : null)
        .input('Role', sql.NVarChar(30), role || null)
        .input('Status', sql.NVarChar(30), status || null)
        .input('Verified', sql.Bit, verified === '1' ? 1 : verified === '0' ? 0 : null)
        .query(`
          SELECT u.UserID, u.FirstName, u.LastName, u.Email, u.ContactNumber, u.Role,
                 u.AccountStatus, CONVERT(bit, u.IsVerified) AS IsVerified, u.CreatedAt,
                 wp.CompletedJobs, wp.AverageRating, wp.AvailabilityStatus,
                 (SELECT COUNT(*) FROM Jobs j WHERE j.EmployerID=u.UserID) AS PostedJobs
          FROM Users u
          LEFT JOIN WorkerProfiles wp ON wp.UserID=u.UserID
          WHERE u.BarangayID=@BarangayID AND u.Role IN ('Worker', 'Employer')
            AND (@Search IS NULL OR u.FirstName LIKE @Search OR u.LastName LIKE @Search OR u.Email LIKE @Search)
            AND (@Role IS NULL OR u.Role=@Role)
            AND (@Status IS NULL OR u.AccountStatus=@Status)
            AND (@Verified IS NULL OR u.IsVerified=@Verified)
          ORDER BY u.CreatedAt DESC
        `);
      res.json({ users: result.recordset });
    } catch (error) {
      next(error);
    }
  });

  app.patch('/api/staff/users/:id/status', authenticate, allowRoles('BarangayStaff'), async (req, res, next) => {
    if (!validId(req.params.id)) return res.status(400).json({ message: 'Invalid user ID.' });
    const { status, remarks } = req.body || {};
    if (!['Active', 'Suspended', 'Deactivated'].includes(status) ||
        (remarks !== undefined && (typeof remarks !== 'string' || remarks.length > 1000))) {
      return res.status(400).json({ message: 'Invalid account status or remarks.' });
    }
    try {
      const pool = await getPool();
      const result = await pool.request()
        .input('UserID', sql.Int, Number(req.params.id))
        .input('BarangayID', sql.Int, req.user.BarangayID)
        .input('StaffID', sql.Int, req.user.UserID)
        .input('Status', sql.NVarChar(30), status)
        .query(`
          UPDATE Users SET AccountStatus=@Status, UpdatedAt=SYSUTCDATETIME()
          OUTPUT inserted.UserID
          WHERE UserID=@UserID AND BarangayID=@BarangayID AND UserID<>@StaffID AND Role<>'BarangayStaff'
        `);
      if (!result.recordset.length) return res.status(404).json({ message: 'Resident account not found.' });
      await pool.request()
        .input('UserID', sql.Int, Number(req.params.id))
        .input('Status', sql.NVarChar(30), status)
        .input('Remarks', sql.NVarChar(1000), remarks || null)
        .query(`
          INSERT INTO Notifications (UserID, NotificationTitle, NotificationMessage, NotificationType)
          VALUES (@UserID, 'Account status update', CONCAT('Your account status is now ', @Status,
            CASE WHEN @Remarks IS NULL THEN '.' ELSE CONCAT('. ', @Remarks) END), 'account')
        `);
      res.json({ message: `Account ${status.toLowerCase()}.` });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/staff/verifications/:id/review', authenticate, allowRoles('BarangayStaff'), async (req, res, next) => {
    const { status, remarks } = req.body || {};
    if (!validId(req.params.id) || !['Verified', 'Rejected'].includes(status) ||
        (remarks !== undefined && typeof remarks !== 'string')) {
      return res.status(400).json({ message: 'Choose Verified or Rejected and provide valid remarks.' });
    }
    try {
      const pool = await getPool();
      const transaction = new sql.Transaction(pool);
      await transaction.begin();
      try {
        const request = new sql.Request(transaction)
          .input('VerificationID', sql.Int, Number(req.params.id))
          .input('StaffID', sql.Int, req.user.UserID)
          .input('Status', sql.NVarChar(30), status)
          .input('Remarks', sql.NVarChar(1000), remarks || null)
          .input('BarangayID', sql.Int, req.user.BarangayID);
        const result = await request.query(`
          UPDATE v SET VerificationStatus=@Status, ReviewedBy=@StaffID, ReviewRemarks=@Remarks,
            ReviewedAt=SYSUTCDATETIME()
          OUTPUT inserted.UserID
          FROM VerificationRequests v
          JOIN Users u ON u.UserID=v.UserID
          WHERE v.VerificationID=@VerificationID AND v.VerificationStatus='Pending'
            AND u.BarangayID=@BarangayID
        `);
        if (!result.recordset.length) {
          await transaction.rollback();
          return res.status(404).json({ message: 'Pending verification request not found.' });
        }
        const userId = result.recordset[0].UserID;
        await new sql.Request(transaction)
          .input('UserID', sql.Int, userId)
          .input('Verified', sql.Bit, status === 'Verified')
          .query('UPDATE Users SET IsVerified=@Verified, UpdatedAt=SYSUTCDATETIME() WHERE UserID=@UserID');
        await notify(new sql.Request(transaction), userId, 'Verification update',
          status === 'Verified' ? 'Your barangay verification was approved.' : `Your verification was rejected${remarks ? `: ${remarks}` : '.'}`,
          'verification');
        await transaction.commit();
        res.json({ message: `Verification ${status.toLowerCase()}.` });
      } catch (error) {
        await transaction.rollback();
        throw error;
      }
    } catch (error) {
      next(error);
    }
  });
  };
