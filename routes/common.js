module.exports = function registerCommonRoutes({ app, sql, getPool, fs, path, authenticate, upload, privateUploadPath, jobUploadPath, profileUploadPath, notify, isNonEmptyString, validId }) {
  async function cleanupFiles(files) {
    for (const file of files) {
      if (file && file.path) {
        await fs.promises.unlink(file.path).catch(() => {});
      }
    }
  }
  app.get('/api/categories', async (req, res, next) => {
    try {
      const pool = await getPool();
      const result = await pool.request().query(
        'SELECT CategoryID, CategoryName, Description FROM JobCategories WHERE IsActive=1 ORDER BY CategoryName'
      );
      res.json({ categories: result.recordset });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/skills', async (req, res, next) => {
    try {
      const pool = await getPool();
      const result = await pool.request().query(
        'SELECT SkillID, SkillName, Description FROM Skills WHERE IsActive=1 ORDER BY SkillName'
      );
      res.json({ skills: result.recordset });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/verification', authenticate, upload.fields([
    { name: 'idImage', maxCount: 1 },
    { name: 'proofOfResidency', maxCount: 1 }
  ]), async (req, res, next) => {
    const { idType } = req.body || {};
    const idImage = req.files && req.files.idImage && req.files.idImage[0];
    const proof = req.files && req.files.proofOfResidency && req.files.proofOfResidency[0];
    const allowedIdTypes = [
      'National ID', "Driver's License", 'Passport', 'UMID', "Voter's ID",
      'PhilHealth ID', 'Postal ID', 'PRC ID', 'Barangay ID', 'Senior Citizen ID', 'Other'
    ];
    if (!allowedIdTypes.includes(idType) || (!idImage && !proof)) {
      await cleanupFiles([idImage, proof]);
      return res.status(400).json({ message: 'Choose a valid ID type and upload at least one document.' });
    }
    try {
      const pool = await getPool();
      const pending = await pool.request()
        .input('UserID', sql.Int, req.user.UserID)
        .query("SELECT TOP (1) VerificationID FROM VerificationRequests WHERE UserID=@UserID AND VerificationStatus='Pending'");
      if (pending.recordset.length) {
        await cleanupFiles([idImage, proof]);
        return res.status(409).json({ message: 'A verification request is already pending.' });
      }
      await pool.request()
        .input('UserID', sql.Int, req.user.UserID)
        .input('IDType', sql.NVarChar(100), idType.trim())
        .input('IDImage', sql.NVarChar(500), idImage ? idImage.filename : null)
        .input('Proof', sql.NVarChar(500), proof ? proof.filename : null)
        .query(`
          INSERT INTO VerificationRequests (UserID, IDType, IDNumber, IDImage, ProofOfResidency)
          VALUES (@UserID, @IDType, NULL, @IDImage, @Proof)
        `);
      const staffResult = await pool.request()
        .input('BarangayID', sql.Int, req.user.BarangayID)
        .query("SELECT UserID FROM Users WHERE BarangayID=@BarangayID AND Role='BarangayStaff' AND AccountStatus='Active'");
      for (const staff of staffResult.recordset) {
        await notify(pool.request(), staff.UserID, 'New verification request',
          `${req.user.FirstName} ${req.user.LastName} submitted a barangay verification request.`, 'verification');
      }
      res.status(201).json({ message: 'Verification request submitted.' });
    } catch (error) {
      await cleanupFiles([idImage, proof]);
      next(error);
    }
  });

  app.get('/api/verification/mine', authenticate, async (req, res, next) => {
    try {
      const pool = await getPool();
      const result = await pool.request()
        .input('UserID', sql.Int, req.user.UserID)
        .query(`
          SELECT TOP (1) VerificationID, IDType, VerificationStatus, ReviewRemarks, SubmittedAt, ReviewedAt
          FROM VerificationRequests WHERE UserID=@UserID ORDER BY SubmittedAt DESC
        `);
      res.json({ verification: result.recordset[0] || null });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/private-files/:fileName', authenticate, async (req, res, next) => {
    const fileName = path.basename(req.params.fileName);
    if (fileName !== req.params.fileName) return res.sendStatus(400);
    try {
      const pool = await getPool();
      const request = pool.request()
        .input('FileName', sql.NVarChar(500), fileName)
        .input('UserID', sql.Int, req.user.UserID)
        .input('BarangayID', sql.Int, req.user.BarangayID)
        .input('IsStaff', sql.Bit, req.user.Role === 'BarangayStaff');
      const result = await request.query(`
        SELECT TOP (1) v.UserID
        FROM VerificationRequests v
        JOIN Users u ON u.UserID=v.UserID
        WHERE (v.IDImage=@FileName OR v.ProofOfResidency=@FileName)
          AND (v.UserID=@UserID OR u.BarangayID=@BarangayID AND @IsStaff=1)
      `);
      if (!result.recordset.length) return res.sendStatus(404);
      res.sendFile(path.join(privateUploadPath, fileName), error => {
        if (error && !res.headersSent) next(error);
      });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/complaint-options', authenticate, async (req, res, next) => {
    try {
      const pool = await getPool();
      const [users, jobs] = await Promise.all([
        pool.request()
          .input('BarangayID', sql.Int, req.user.BarangayID)
          .input('CurrentUserID', sql.Int, req.user.UserID)
          .query(`
            SELECT UserID, FirstName, LastName, Role
            FROM Users
            WHERE BarangayID=@BarangayID AND UserID<>@CurrentUserID
              AND Role IN ('Worker', 'Employer')
            ORDER BY FirstName, LastName, UserID
          `),
        pool.request()
          .input('BarangayID', sql.Int, req.user.BarangayID)
          .query(`
            SELECT JobID, JobTitle
            FROM Jobs
            WHERE BarangayID=@BarangayID
            ORDER BY CreatedAt DESC, JobID DESC
          `)
      ]);
      res.json({ users: users.recordset, jobs: jobs.recordset });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/complaints', authenticate, async (req, res, next) => {
    const { reportedUserId, jobId, complaintType, description } = req.body || {};
    if ((reportedUserId != null && !validId(reportedUserId)) ||
        (jobId != null && !validId(jobId)) ||
        !isNonEmptyString(complaintType, 100) || !isNonEmptyString(description, 3000) ||
        Number(reportedUserId) === req.user.UserID) {
      return res.status(400).json({ message: 'Provide a valid complaint type and description, and do not report yourself.' });
    }
    try {
      const pool = await getPool();
      const result = await pool.request()
        .input('ReportedBy', sql.Int, req.user.UserID)
        .input('ReportedUserID', sql.Int, reportedUserId == null ? null : Number(reportedUserId))
        .input('JobID', sql.Int, jobId == null ? null : Number(jobId))
        .input('ComplaintType', sql.NVarChar(100), complaintType.trim())
        .input('Description', sql.NVarChar(3000), description.trim())
        .input('BarangayID', sql.Int, req.user.BarangayID)
        .query(`
          INSERT INTO Complaints (ReportedBy, ReportedUserID, JobID, ComplaintType, Description)
          OUTPUT INSERTED.ComplaintID
          SELECT @ReportedBy, @ReportedUserID, @JobID, @ComplaintType, @Description
          WHERE (@ReportedUserID IS NULL OR EXISTS (
            SELECT 1 FROM Users
            WHERE UserID=@ReportedUserID AND BarangayID=@BarangayID AND Role IN ('Worker', 'Employer')
          )) AND (@JobID IS NULL OR EXISTS (
            SELECT 1 FROM Jobs WHERE JobID=@JobID AND BarangayID=@BarangayID
          ))
        `);
      if (!result.recordset.length) return res.status(400).json({ message: 'Reported user or job is not in your barangay.' });
      const staffResult = await pool.request()
        .input('BarangayID', sql.Int, req.user.BarangayID)
        .query("SELECT UserID FROM Users WHERE BarangayID=@BarangayID AND Role='BarangayStaff' AND AccountStatus='Active'");
      for (const staff of staffResult.recordset) {
        await notify(pool.request(), staff.UserID, 'New complaint filed',
          `${req.user.FirstName} ${req.user.LastName} filed a ${complaintType.trim()} report.`,
          'complaint', jobId == null ? null : Number(jobId));
      }
      res.status(201).json({ message: 'Complaint submitted for review.', complaintId: result.recordset[0].ComplaintID });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/notifications', authenticate, async (req, res, next) => {
    try {
      const pool = await getPool();
      const result = await pool.request()
        .input('UserID', sql.Int, req.user.UserID)
        .query(`
          SELECT TOP (100) NotificationID, NotificationTitle, NotificationMessage, NotificationType,
            RelatedJobID, IsRead, CreatedAt
          FROM Notifications WHERE UserID=@UserID ORDER BY CreatedAt DESC
        `);
      res.json({ notifications: result.recordset });
    } catch (error) {
      next(error);
    }
  });

  app.patch('/api/notifications/read-all', authenticate, async (req, res, next) => {
    try {
      const pool = await getPool();
      await pool.request()
        .input('UserID', sql.Int, req.user.UserID)
        .query('UPDATE Notifications SET IsRead=1 WHERE UserID=@UserID AND IsRead=0');
      res.json({ message: 'All notifications marked as read.' });
    } catch (error) {
      next(error);
    }
  });

  app.patch('/api/notifications/:id/read', authenticate, async (req, res, next) => {
    if (!validId(req.params.id)) return res.status(400).json({ message: 'Invalid notification ID.' });
    try {
      const pool = await getPool();
      const result = await pool.request()
        .input('NotificationID', sql.Int, Number(req.params.id))
        .input('UserID', sql.Int, req.user.UserID)
        .query('UPDATE Notifications SET IsRead=1 WHERE NotificationID=@NotificationID AND UserID=@UserID');
      if (!result.rowsAffected[0]) return res.status(404).json({ message: 'Notification not found.' });
      res.json({ message: 'Notification marked as read.' });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/jobs/:id/status-history', authenticate, async (req, res, next) => {
    if (!validId(req.params.id)) return res.status(400).json({ message: 'Invalid job ID.' });
    try {
      const pool = await getPool();
      const result = await pool.request()
        .input('JobID', sql.Int, Number(req.params.id))
        .input('UserID', sql.Int, req.user.UserID)
        .input('BarangayID', sql.Int, req.user.BarangayID)
        .query(`
          SELECT h.PreviousStatus, h.NewStatus, h.Remarks, h.ChangedAt,
                 u.FirstName AS ChangedByFirstName, u.LastName AS ChangedByLastName
          FROM JobStatusHistory h
          JOIN Jobs j ON j.JobID=h.JobID
          JOIN Users u ON u.UserID=h.ChangedBy
          WHERE h.JobID=@JobID AND (j.BarangayID=@BarangayID OR j.EmployerID=@UserID
            OR EXISTS (SELECT 1 FROM JobApplications a WHERE a.JobID=j.JobID AND a.WorkerID=@UserID))
          ORDER BY h.ChangedAt
        `);
      res.json({ history: result.recordset });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/users/:id/reviews', async (req, res, next) => {
    if (!validId(req.params.id)) return res.status(400).json({ message: 'Invalid user ID.' });
    try {
      const pool = await getPool();
      const result = await pool.request()
        .input('RevieweeID', sql.Int, Number(req.params.id))
        .query(`
          SELECT r.ReviewID, r.Rating, r.Comment, r.CreatedAt, r.JobID,
                 u.FirstName AS ReviewerFirstName, u.LastName AS ReviewerLastName,
                 j.JobTitle
          FROM Reviews r
          JOIN Users u ON u.UserID=r.ReviewerID
          LEFT JOIN Jobs j ON j.JobID=r.JobID
          WHERE r.RevieweeID=@RevieweeID
          ORDER BY r.CreatedAt DESC
        `);
      const reviews = result.recordset;
      const reviewCount = reviews.length;
      const averageRating = reviewCount
        ? Number((reviews.reduce((sum, item) => sum + Number(item.Rating), 0) / reviewCount).toFixed(2))
        : 0;
      res.json({ reviews, averageRating, reviewCount });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/profile-photos/:fileName', async (req, res, next) => {
    const fileName = path.basename(req.params.fileName);
    if (fileName !== req.params.fileName) return res.sendStatus(400);
    try {
      const pool = await getPool();
      const result = await pool.request()
        .input('ProfilePicture', sql.NVarChar(500), fileName)
        .query("SELECT UserID FROM Users WHERE ProfilePicture=@ProfilePicture AND AccountStatus='Active'");
      if (!result.recordset.length) return res.sendStatus(404);
      res.sendFile(path.join(profileUploadPath, fileName), error => {
        if (error && !res.headersSent) next(error);
      });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/jobs', async (req, res, next) => {
    const { q, categoryId, purok, minBudget, maxBudget, urgency, barangayId } = req.query;
    if ((categoryId && !validId(categoryId)) ||
        (barangayId && !validId(barangayId)) ||
        (minBudget !== undefined && (!Number.isFinite(Number(minBudget)) || Number(minBudget) < 0)) ||
        (maxBudget !== undefined && (!Number.isFinite(Number(maxBudget)) || Number(maxBudget) < 0)) ||
        (urgency && !['Urgent', 'Scheduled', 'Flexible'].includes(urgency))) {
      return res.status(400).json({ message: 'Invalid job filter.' });
    }
    try {
      const pool = await getPool();
      const request = pool.request()
        .input('Search', sql.NVarChar(400), q ? `%${String(q).slice(0, 200)}%` : null)
        .input('CategoryID', sql.Int, categoryId ? Number(categoryId) : null)
        .input('Purok', sql.NVarChar(100), purok ? String(purok).slice(0, 100) : null)
        .input('MinBudget', sql.Decimal(12, 2), minBudget === undefined ? null : Number(minBudget))
        .input('MaxBudget', sql.Decimal(12, 2), maxBudget === undefined ? null : Number(maxBudget))
        .input('Urgency', sql.NVarChar(30), urgency || null)
        .input('BarangayID', sql.Int, barangayId ? Number(barangayId) : null);
      const result = await request.query(`
        SELECT j.JobID, j.JobTitle, j.JobDescription, j.Purok, j.SpecificLocation, j.Budget,
               j.Urgency, j.WorkSchedule, j.ApplicationDeadline, j.CreatedAt,
               c.CategoryID, c.CategoryName, e.UserID AS EmployerID, e.FirstName AS EmployerFirstName,
               e.LastName AS EmployerLastName, e.ProfilePicture AS EmployerProfilePicture,
               CONVERT(bit, e.IsVerified) AS EmployerVerified,
               (SELECT COUNT(*) FROM JobApplications a WHERE a.JobID=j.JobID AND a.ApplicationStatus='Pending') AS ApplicantCount,
               (SELECT COUNT(*) FROM JobAttachments ja WHERE ja.JobID=j.JobID) AS AttachmentCount,
               (SELECT CAST(AVG(CAST(r.Rating AS DECIMAL(4,2))) AS DECIMAL(3,2)) FROM Reviews r WHERE r.RevieweeID=e.UserID) AS EmployerAverageRating
        FROM Jobs j
        JOIN JobCategories c ON c.CategoryID=j.CategoryID
        JOIN Users e ON e.UserID=j.EmployerID
        WHERE j.JobStatus='Open' AND j.ApplicationDeadline>SYSUTCDATETIME()
          AND (@Search IS NULL OR j.JobTitle LIKE @Search OR j.JobDescription LIKE @Search OR c.CategoryName LIKE @Search)
          AND (@CategoryID IS NULL OR j.CategoryID=@CategoryID)
          AND (@Purok IS NULL OR LOWER(j.Purok) LIKE '%' + LOWER(@Purok) + '%')
          AND (@MinBudget IS NULL OR j.Budget>=@MinBudget)
          AND (@MaxBudget IS NULL OR j.Budget<=@MaxBudget)
          AND (@Urgency IS NULL OR j.Urgency=@Urgency)
          AND (@BarangayID IS NULL OR j.BarangayID=@BarangayID)
        ORDER BY CASE j.Urgency WHEN 'Urgent' THEN 0 WHEN 'Scheduled' THEN 1 ELSE 2 END, j.CreatedAt DESC
      `);
      res.json({ jobs: result.recordset });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/jobs/:id', async (req, res, next) => {
    if (!validId(req.params.id)) return res.status(400).json({ message: 'Invalid job ID.' });
    try {
      const pool = await getPool();
      const result = await pool.request()
        .input('JobID', sql.Int, Number(req.params.id))
        .query(`
          SELECT j.*, c.CategoryName, e.FirstName AS EmployerFirstName, e.LastName AS EmployerLastName,
                 e.ProfilePicture AS EmployerProfilePicture, CONVERT(bit, e.IsVerified) AS EmployerVerified,
                 ep.BusinessName, ep.EmployerType,
                 (SELECT CAST(AVG(CAST(r.Rating AS DECIMAL(4,2))) AS DECIMAL(3,2)) FROM Reviews r WHERE r.RevieweeID=e.UserID) AS EmployerAverageRating,
                 (SELECT COUNT(*) FROM Reviews r WHERE r.RevieweeID=e.UserID) AS EmployerReviewCount,
                 (SELECT FilePath FROM JobAttachments a WHERE a.JobID=j.JobID FOR JSON PATH) AS Attachments
          FROM Jobs j
          JOIN JobCategories c ON c.CategoryID=j.CategoryID
          JOIN Users e ON e.UserID=j.EmployerID
          LEFT JOIN EmployerProfiles ep ON ep.UserID=e.UserID
          WHERE j.JobID=@JobID
        `);
      const job = result.recordset[0];
      if (!job) return res.status(404).json({ message: 'Job not found.' });
      delete job.BarangayID;
      delete job.Attachments;
      const fileResult = await pool.request()
        .input('JobID', sql.Int, Number(req.params.id))
        .query('SELECT AttachmentID, FilePath, UploadedAt FROM JobAttachments WHERE JobID=@JobID');
      job.attachments = fileResult.recordset.map(file => ({
        attachmentId: file.AttachmentID,
        url: `/api/jobs/${req.params.id}/attachments/${file.AttachmentID}`,
        uploadedAt: file.UploadedAt
      }));
      res.json({ job });
    } catch (error) {
      next(error);
    }
  });





  app.get('/api/jobs/:id/attachments/:attachmentId', async (req, res, next) => {
    if (!validId(req.params.id) || !validId(req.params.attachmentId)) return res.sendStatus(400);
    try {
      const pool = await getPool();
      const result = await pool.request()
        .input('JobID', sql.Int, Number(req.params.id))
        .input('AttachmentID', sql.Int, Number(req.params.attachmentId))
        .query('SELECT FilePath FROM JobAttachments WHERE JobID=@JobID AND AttachmentID=@AttachmentID');
      if (!result.recordset.length) return res.sendStatus(404);
      res.sendFile(path.join(jobUploadPath, path.basename(result.recordset[0].FilePath)), error => {
        if (error && !res.headersSent) next(error);
      });
    } catch (error) {
      next(error);
    }
  });
  };
