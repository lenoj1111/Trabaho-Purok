module.exports = function registerEmployerRoutes({ app, sql, getPool, path, authenticate, allowRoles, requireVerified, jobUpload, jobUploadPath, notify, isNonEmptyString, validId }) {
  app.get('/api/employer/jobs', authenticate, allowRoles('Employer'), async (req, res, next) => {
    try {
      const pool = await getPool();
      const result = await pool.request()
        .input('EmployerID', sql.Int, req.user.UserID)
        .query(`
          SELECT j.JobID, j.JobTitle, j.Purok, j.SpecificLocation, j.Budget, j.Urgency,
                 j.WorkSchedule, j.ApplicationDeadline, j.JobStatus, j.CreatedAt,
                 j.WorkerCompletedAt, j.EmployerConfirmedAt, c.CategoryName,
                 (SELECT COUNT(*) FROM JobApplications a
                  WHERE a.JobID=j.JobID AND a.ApplicationStatus='Pending') AS PendingApplicants,
                 (SELECT COUNT(*) FROM JobAttachments ja WHERE ja.JobID=j.JobID) AS AttachmentCount,
                 (SELECT TOP (1) a.WorkerID FROM JobApplications a
                  WHERE a.JobID=j.JobID AND a.ApplicationStatus='Accepted') AS HiredWorkerID,
                 (SELECT TOP (1) CONCAT(w.FirstName, ' ', w.LastName) FROM JobApplications a
                  JOIN Users w ON w.UserID=a.WorkerID
                  WHERE a.JobID=j.JobID AND a.ApplicationStatus='Accepted') AS HiredWorkerName,
                 CONVERT(bit, CASE WHEN EXISTS (
                   SELECT 1 FROM Reviews r WHERE r.JobID=j.JobID AND r.ReviewerID=@EmployerID
                 ) THEN 1 ELSE 0 END) AS HasReviewed
          FROM Jobs j
          JOIN JobCategories c ON c.CategoryID=j.CategoryID
          WHERE j.EmployerID=@EmployerID ORDER BY j.CreatedAt DESC
        `);
      res.json({ jobs: result.recordset });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/workers', authenticate, allowRoles('Employer'), requireVerified, async (req, res, next) => {
    const { skillId, availability, availableDate } = req.query;
    const parsedDate = availableDate ? new Date(`${availableDate}T00:00:00.000Z`) : null;
    const validAvailableDate = !availableDate || (
      /^\d{4}-\d{2}-\d{2}$/.test(availableDate) &&
      Number.isFinite(parsedDate.getTime()) &&
      parsedDate.toISOString().slice(0, 10) === availableDate
    );
    if ((skillId && !validId(skillId)) ||
        (availability && !['Available', 'Currently Working', 'Unavailable'].includes(availability)) ||
        !validAvailableDate) {
      return res.status(400).json({ message: 'Invalid worker filter.' });
    }
    try {
      const pool = await getPool();
      const result = await pool.request()
        .input('BarangayID', sql.Int, req.user.BarangayID)
        .input('SkillID', sql.Int, skillId ? Number(skillId) : null)
        .input('Availability', sql.NVarChar(30), availability || null)
        .input('AvailableDate', sql.Date, availableDate || null)
        .query(`
          SELECT u.UserID, u.FirstName, u.LastName, u.ProfilePicture, CONVERT(bit, u.IsVerified) AS IsVerified,
                 wp.Biography, wp.ExperienceYears, wp.ExpectedDailyRate, wp.ExpectedHourlyRate,
                 wp.AvailabilityStatus, wp.AverageRating, wp.CompletedJobs,
                 (SELECT STRING_AGG(s.SkillName, ', ') FROM WorkerSkills ws
                  JOIN Skills s ON s.SkillID=ws.SkillID WHERE ws.WorkerProfileID=wp.WorkerProfileID) AS Skills
          FROM Users u JOIN WorkerProfiles wp ON wp.UserID=u.UserID
          WHERE u.BarangayID=@BarangayID AND u.IsVerified=1 AND u.AccountStatus='Active'
            AND u.Role='Worker' AND (@Availability IS NULL OR wp.AvailabilityStatus=@Availability)
            AND (@SkillID IS NULL OR EXISTS (
              SELECT 1 FROM WorkerSkills ws WHERE ws.WorkerProfileID=wp.WorkerProfileID AND ws.SkillID=@SkillID
            ))
            AND (@AvailableDate IS NULL OR EXISTS (
              SELECT 1 FROM WorkerAvailability wa
              WHERE wa.WorkerID=u.UserID AND wa.AvailableDate=@AvailableDate AND wa.IsAvailable=1
            ))
          ORDER BY wp.AverageRating DESC, wp.CompletedJobs DESC
        `);
      res.json({ workers: result.recordset });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/jobs', authenticate, allowRoles('Employer'), requireVerified, async (req, res, next) => {
    const { categoryId, jobTitle, jobDescription, purok, specificLocation, budget,
      urgency, workSchedule, applicationDeadline } = req.body || {};
    const deadline = new Date(applicationDeadline);
    if (!validId(categoryId) || !isNonEmptyString(jobTitle, 200) ||
        !isNonEmptyString(jobDescription, 12000) || !isNonEmptyString(purok, 100) ||
        !isNonEmptyString(specificLocation, 300) ||
        !Number.isFinite(Number(budget)) || Number(budget) < 0 ||
        !['Urgent', 'Scheduled', 'Flexible'].includes(urgency) ||
        !isNonEmptyString(workSchedule, 500) || !Number.isFinite(deadline.getTime()) ||
        deadline <= new Date()) {
      return res.status(400).json({ message: 'Provide valid job details and a future application deadline.' });
    }
    try {
      const pool = await getPool();
      const result = await pool.request()
        .input('EmployerID', sql.Int, req.user.UserID)
        .input('BarangayID', sql.Int, req.user.BarangayID)
        .input('CategoryID', sql.Int, Number(categoryId))
        .input('JobTitle', sql.NVarChar(200), jobTitle.trim())
        .input('JobDescription', sql.NVarChar(sql.MAX), jobDescription.trim())
        .input('Purok', sql.NVarChar(100), purok.trim())
        .input('Location', sql.NVarChar(300), specificLocation.trim())
        .input('Budget', sql.Decimal(12, 2), Number(budget))
        .input('Urgency', sql.NVarChar(30), urgency)
        .input('WorkSchedule', sql.NVarChar(500), workSchedule.trim())
        .input('Deadline', sql.DateTime2, deadline)
        .query(`
          INSERT INTO Jobs (EmployerID, BarangayID, CategoryID, JobTitle, JobDescription, Purok,
            SpecificLocation, Budget, Urgency, WorkSchedule, ApplicationDeadline)
          OUTPUT INSERTED.JobID
          SELECT @EmployerID, @BarangayID, c.CategoryID, @JobTitle, @JobDescription, @Purok,
            @Location, @Budget, @Urgency, @WorkSchedule, @Deadline
          FROM JobCategories c WHERE c.CategoryID=@CategoryID AND c.IsActive=1
        `);
      if (!result.recordset.length) return res.status(400).json({ message: 'The selected category is unavailable.' });
      const jobId = result.recordset[0].JobID;
      await pool.request()
        .input('JobID', sql.Int, jobId)
        .input('UserID', sql.Int, req.user.UserID)
        .input('NewStatus', sql.NVarChar(30), 'Open')
        .input('Remarks', sql.NVarChar(1000), 'Job posted')
        .query(`
          INSERT INTO JobStatusHistory (JobID, ChangedBy, PreviousStatus, NewStatus, Remarks)
          VALUES (@JobID, @UserID, NULL, @NewStatus, @Remarks)
        `);
      res.status(201).json({ message: 'Job posted.', jobId });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/jobs/:id/attachments', authenticate, allowRoles('Employer'), requireVerified,
    jobUpload.array('attachments', 5), async (req, res, next) => {
      if (!validId(req.params.id) || !req.files || !req.files.length) {
        return res.status(400).json({ message: 'Upload at least one valid image attachment.' });
      }
      try {
        const pool = await getPool();
        const owned = await pool.request()
          .input('JobID', sql.Int, Number(req.params.id))
          .input('EmployerID', sql.Int, req.user.UserID)
          .query("SELECT JobID FROM Jobs WHERE JobID=@JobID AND EmployerID=@EmployerID AND JobStatus='Open'");
        if (!owned.recordset.length) return res.status(404).json({ message: 'Open job not found.' });
        for (const file of req.files) {
          await pool.request()
            .input('JobID', sql.Int, Number(req.params.id))
            .input('FilePath', sql.NVarChar(500), file.filename)
            .query('INSERT INTO JobAttachments (JobID, FilePath) VALUES (@JobID, @FilePath)');
        }
        res.status(201).json({ message: 'Attachments uploaded.', count: req.files.length });
      } catch (error) {
        next(error);
      }
    });

  app.get('/api/jobs/:id/applications', authenticate, allowRoles('Employer'), async (req, res, next) => {
    if (!validId(req.params.id)) return res.status(400).json({ message: 'Invalid job ID.' });
    try {
      const pool = await getPool();
      const result = await pool.request()
        .input('JobID', sql.Int, Number(req.params.id))
        .input('EmployerID', sql.Int, req.user.UserID)
        .query(`
          SELECT a.ApplicationID, a.ApplicationMessage, a.ApplicationStatus, a.AppliedAt,
                 u.UserID AS WorkerID, u.FirstName, u.LastName, u.ProfilePicture,
                 CONVERT(bit, u.IsVerified) AS IsVerified,
                 wp.Biography, wp.ExperienceYears, wp.ExpectedDailyRate, wp.ExpectedHourlyRate,
                 wp.AvailabilityStatus, wp.AverageRating, wp.CompletedJobs, wp.ProfileCompletion,
                 (SELECT STRING_AGG(s.SkillName, ', ') FROM WorkerSkills ws
                  JOIN Skills s ON s.SkillID=ws.SkillID WHERE ws.WorkerProfileID=wp.WorkerProfileID) AS Skills
          FROM JobApplications a
          JOIN Jobs j ON j.JobID=a.JobID
          JOIN Users u ON u.UserID=a.WorkerID
          LEFT JOIN WorkerProfiles wp ON wp.UserID=u.UserID
          WHERE a.JobID=@JobID AND j.EmployerID=@EmployerID
          ORDER BY a.AppliedAt
        `);
      if (!result.recordset.length) {
        const owned = await pool.request()
          .input('JobID', sql.Int, Number(req.params.id))
          .input('EmployerID', sql.Int, req.user.UserID)
          .query('SELECT JobID FROM Jobs WHERE JobID=@JobID AND EmployerID=@EmployerID');
        if (!owned.recordset.length) return res.status(404).json({ message: 'Job not found.' });
      }
      res.json({ applications: result.recordset });
    } catch (error) {
      next(error);
    }
  });

  app.patch('/api/applications/:id/status', authenticate, allowRoles('Employer'), async (req, res, next) => {
    if (!validId(req.params.id)) return res.status(400).json({ message: 'Invalid application ID.' });
    const { status, agreedBudget, agreedSchedule } = req.body || {};
    if (!['Accepted', 'Rejected'].includes(status)) {
      return res.status(400).json({ message: 'Status must be Accepted or Rejected.' });
    }
    if (status === 'Accepted') {
      if (agreedBudget !== undefined && (!Number.isFinite(Number(agreedBudget)) || Number(agreedBudget) < 0)) {
        return res.status(400).json({ message: 'Agreed payment must be a non-negative number.' });
      }
      if (agreedSchedule !== undefined && !isNonEmptyString(agreedSchedule, 500)) {
        return res.status(400).json({ message: 'Agreed work schedule must be 500 characters or fewer.' });
      }
    }
    try {
      const pool = await getPool();
      const transaction = new sql.Transaction(pool);
      await transaction.begin();
      try {
        const result = await new sql.Request(transaction)
          .input('ApplicationID', sql.Int, Number(req.params.id))
          .input('EmployerID', sql.Int, req.user.UserID)
          .query(`
            SELECT a.JobID, a.WorkerID, a.ApplicationStatus, j.JobStatus, j.Budget, j.WorkSchedule
            FROM JobApplications a WITH (UPDLOCK, HOLDLOCK)
            JOIN Jobs j WITH (UPDLOCK, HOLDLOCK) ON j.JobID=a.JobID
            WHERE a.ApplicationID=@ApplicationID AND j.EmployerID=@EmployerID
          `);
        const application = result.recordset[0];
        if (!application || application.ApplicationStatus !== 'Pending' ||
            (status === 'Accepted' && application.JobStatus !== 'Open')) {
          await transaction.rollback();
          return res.status(409).json({ message: 'Application or job is no longer available for this decision.' });
        }
        let finalBudget = application.Budget;
        let finalSchedule = application.WorkSchedule;
        if (status === 'Accepted') {
          const alreadyAccepted = await new sql.Request(transaction)
            .input('JobID', sql.Int, application.JobID)
            .query("SELECT ApplicationID FROM JobApplications WHERE JobID=@JobID AND ApplicationStatus='Accepted'");
          if (alreadyAccepted.recordset.length) {
            await transaction.rollback();
            return res.status(409).json({ message: 'A worker has already been selected for this job.' });
          }
          finalBudget = agreedBudget !== undefined ? Number(agreedBudget) : Number(application.Budget);
          finalSchedule = agreedSchedule !== undefined ? agreedSchedule.trim() : application.WorkSchedule;
          const rejected = await new sql.Request(transaction)
            .input('JobID', sql.Int, application.JobID)
            .input('ApplicationID', sql.Int, Number(req.params.id))
            .query(`
              UPDATE JobApplications SET ApplicationStatus='Rejected', UpdatedAt=SYSUTCDATETIME()
              OUTPUT inserted.WorkerID
              WHERE JobID=@JobID AND ApplicationStatus='Pending' AND ApplicationID<>@ApplicationID
            `);
          for (const applicant of rejected.recordset) {
            await notify(new sql.Request(transaction), applicant.WorkerID,
              'Application not selected', 'Another worker was selected for this job.',
              'application', application.JobID);
          }
          await new sql.Request(transaction)
            .input('ApplicationID', sql.Int, Number(req.params.id))
            .query(`
              UPDATE JobApplications SET ApplicationStatus='Accepted', UpdatedAt=SYSUTCDATETIME()
              WHERE ApplicationID=@ApplicationID
            `);
          const changed = await new sql.Request(transaction)
            .input('JobID', sql.Int, application.JobID)
            .input('ChangedBy', sql.Int, req.user.UserID)
            .input('Budget', sql.Decimal(12, 2), finalBudget)
            .input('WorkSchedule', sql.NVarChar(500), finalSchedule)
            .query(`
              UPDATE Jobs SET JobStatus='Assigned', Budget=@Budget, WorkSchedule=@WorkSchedule, UpdatedAt=SYSUTCDATETIME()
              OUTPUT deleted.JobStatus
              WHERE JobID=@JobID AND JobStatus='Open'
            `);
          if (!changed.recordset.length) throw Object.assign(new Error('Job is no longer open.'), { status: 409 });
          const hireRemarks = `Worker hired — Agreed payment: PHP ${finalBudget.toFixed(2)}; Schedule: ${finalSchedule}`.slice(0, 1000);
          await new sql.Request(transaction)
            .input('JobID', sql.Int, application.JobID)
            .input('ChangedBy', sql.Int, req.user.UserID)
            .input('PreviousStatus', sql.NVarChar(30), changed.recordset[0].JobStatus)
            .input('Remarks', sql.NVarChar(1000), hireRemarks)
            .query(`
              INSERT INTO JobStatusHistory (JobID, ChangedBy, PreviousStatus, NewStatus, Remarks)
              VALUES (@JobID, @ChangedBy, @PreviousStatus, 'Assigned', @Remarks)
            `);
        } else {
          await new sql.Request(transaction)
            .input('ApplicationID', sql.Int, Number(req.params.id))
            .query(`
              UPDATE JobApplications SET ApplicationStatus='Rejected', UpdatedAt=SYSUTCDATETIME()
              WHERE ApplicationID=@ApplicationID
            `);
        }
        await notify(new sql.Request(transaction), application.WorkerID,
          `Application ${status.toLowerCase()}`,
          status === 'Accepted'
            ? `Your application was accepted (PHP ${finalBudget.toFixed(2)} · ${finalSchedule}). You can now contact the employer.`
            : 'Your application was not selected.',
          'application', application.JobID);
        await transaction.commit();
        res.json({ message: `Application ${status.toLowerCase()}.` });
      } catch (error) {
        await transaction.rollback();
        if (error.number === 2601 || error.number === 2627) {
          return res.status(409).json({ message: 'A worker has already been selected for this job.' });
        }
        throw error;
      }
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/jobs/:id/contact', authenticate, async (req, res, next) => {
    if (!validId(req.params.id)) return res.status(400).json({ message: 'Invalid job ID.' });
    try {
      const pool = await getPool();
      const result = await pool.request()
        .input('JobID', sql.Int, Number(req.params.id))
        .input('UserID', sql.Int, req.user.UserID)
        .query(`
          SELECT employer.UserID AS EmployerID, employer.FirstName AS EmployerFirstName,
                 employer.LastName AS EmployerLastName, employer.Email AS EmployerEmail,
                 employer.ContactNumber AS EmployerContactNumber,
                 worker.UserID AS WorkerID, worker.FirstName AS WorkerFirstName,
                 worker.LastName AS WorkerLastName, worker.Email AS WorkerEmail,
                 worker.ContactNumber AS WorkerContactNumber
          FROM Jobs j
          JOIN JobApplications a ON a.JobID=j.JobID AND a.ApplicationStatus='Accepted'
          JOIN Users employer ON employer.UserID=j.EmployerID
          JOIN Users worker ON worker.UserID=a.WorkerID
          WHERE j.JobID=@JobID AND (j.EmployerID=@UserID OR a.WorkerID=@UserID)
        `);
      if (!result.recordset.length) return res.status(403).json({ message: 'Contact details are available only to the employer and hired worker.' });
      const contact = result.recordset[0];
      res.json({
        employer: {
          userId: contact.EmployerID,
          name: `${contact.EmployerFirstName} ${contact.EmployerLastName}`,
          email: contact.EmployerEmail,
          contactNumber: contact.EmployerContactNumber
        },
        worker: {
          userId: contact.WorkerID,
          name: `${contact.WorkerFirstName} ${contact.WorkerLastName}`,
          email: contact.WorkerEmail,
          contactNumber: contact.WorkerContactNumber
        }
      });
    } catch (error) {
      next(error);
    }
  });


  app.patch('/api/jobs/:id', authenticate, allowRoles('Employer'), requireVerified, async (req, res, next) => {
    if (!validId(req.params.id)) return res.status(400).json({ message: 'Invalid job ID.' });
    const { categoryId, jobTitle, jobDescription, purok, specificLocation, budget,
      urgency, workSchedule, applicationDeadline } = req.body || {};
    if ((categoryId !== undefined && !validId(categoryId)) ||
        (jobTitle !== undefined && !isNonEmptyString(jobTitle, 200)) ||
        (jobDescription !== undefined && !isNonEmptyString(jobDescription, 12000)) ||
        (purok !== undefined && !isNonEmptyString(purok, 100)) ||
        (specificLocation !== undefined && !isNonEmptyString(specificLocation, 300)) ||
        (budget !== undefined && (!Number.isFinite(Number(budget)) || Number(budget) < 0)) ||
        (urgency !== undefined && !['Urgent', 'Scheduled', 'Flexible'].includes(urgency)) ||
        (workSchedule !== undefined && !isNonEmptyString(workSchedule, 500)) ||
        (applicationDeadline !== undefined && (!Number.isFinite(new Date(applicationDeadline).getTime()) ||
          new Date(applicationDeadline) <= new Date()))) {
      return res.status(400).json({ message: 'One or more job fields are invalid.' });
    }
    try {
      const pool = await getPool();
      const result = await pool.request()
        .input('JobID', sql.Int, Number(req.params.id))
        .input('EmployerID', sql.Int, req.user.UserID)
        .input('CategoryID', sql.Int, categoryId === undefined ? null : Number(categoryId))
        .input('JobTitle', sql.NVarChar(200), jobTitle === undefined ? null : jobTitle.trim())
        .input('JobDescription', sql.NVarChar(sql.MAX), jobDescription === undefined ? null : jobDescription.trim())
        .input('Purok', sql.NVarChar(100), purok === undefined ? null : purok.trim())
        .input('Location', sql.NVarChar(300), specificLocation === undefined ? null : specificLocation.trim())
        .input('Budget', sql.Decimal(12, 2), budget === undefined ? null : Number(budget))
        .input('Urgency', sql.NVarChar(30), urgency === undefined ? null : urgency)
        .input('WorkSchedule', sql.NVarChar(500), workSchedule === undefined ? null : workSchedule.trim())
        .input('Deadline', sql.DateTime2, applicationDeadline === undefined ? null : new Date(applicationDeadline))
        .query(`
          UPDATE j SET
            CategoryID=COALESCE(@CategoryID, CategoryID),
            JobTitle=COALESCE(@JobTitle, JobTitle),
            JobDescription=COALESCE(@JobDescription, JobDescription),
            Purok=COALESCE(@Purok, Purok),
            SpecificLocation=COALESCE(@Location, SpecificLocation),
            Budget=COALESCE(@Budget, Budget),
            Urgency=COALESCE(@Urgency, Urgency),
            WorkSchedule=COALESCE(@WorkSchedule, WorkSchedule),
            ApplicationDeadline=COALESCE(@Deadline, ApplicationDeadline),
            UpdatedAt=SYSUTCDATETIME()
          FROM Jobs j
          WHERE j.JobID=@JobID AND j.EmployerID=@EmployerID AND j.JobStatus='Open'
            AND (@CategoryID IS NULL OR EXISTS (SELECT 1 FROM JobCategories c WHERE c.CategoryID=@CategoryID AND c.IsActive=1))
        `);
      if (!result.rowsAffected[0]) return res.status(404).json({ message: 'Open job not found or category unavailable.' });
      res.json({ message: 'Job updated.' });
    } catch (error) {
      next(error);
    }
  });

  app.delete('/api/jobs/:id', authenticate, allowRoles('Employer'), async (req, res, next) => {
    if (!validId(req.params.id)) return res.status(400).json({ message: 'Invalid job ID.' });
    try {
      const pool = await getPool();
      const transaction = new sql.Transaction(pool);
      await transaction.begin();
      try {
        const request = new sql.Request(transaction)
          .input('JobID', sql.Int, Number(req.params.id))
          .input('EmployerID', sql.Int, req.user.UserID)
          .input('ChangedBy', sql.Int, req.user.UserID);
        const result = await request.query(`
          UPDATE Jobs SET JobStatus='Cancelled', UpdatedAt=SYSUTCDATETIME()
          OUTPUT deleted.JobStatus
          WHERE JobID=@JobID AND EmployerID=@EmployerID AND JobStatus IN ('Open', 'Assigned', 'In Progress')
        `);
        if (!result.recordset.length) {
          await transaction.rollback();
          return res.status(404).json({ message: 'Active job not found.' });
        }
        const previousStatus = result.recordset[0].JobStatus;
        await new sql.Request(transaction)
          .input('JobID', sql.Int, Number(req.params.id))
          .input('ChangedBy', sql.Int, req.user.UserID)
          .input('PreviousStatus', sql.NVarChar(30), previousStatus)
          .query(`
            INSERT INTO JobStatusHistory (JobID, ChangedBy, PreviousStatus, NewStatus, Remarks)
            VALUES (@JobID, @ChangedBy, @PreviousStatus, 'Cancelled', 'Cancelled by employer')
          `);
        const affectedApplications = await new sql.Request(transaction)
          .input('JobID', sql.Int, Number(req.params.id))
          .query(`
            UPDATE JobApplications
            SET ApplicationStatus=CASE WHEN ApplicationStatus='Accepted' THEN 'Withdrawn' ELSE 'Rejected' END,
              UpdatedAt=SYSUTCDATETIME()
            OUTPUT inserted.WorkerID, inserted.ApplicationStatus
            WHERE JobID=@JobID AND ApplicationStatus IN ('Pending', 'Accepted')
          `);
        for (const application of affectedApplications.recordset) {
          await notify(new sql.Request(transaction), application.WorkerID,
            'Job cancelled',
            application.ApplicationStatus === 'Withdrawn'
              ? 'The employer cancelled the job you were hired for.'
              : 'The job was cancelled before your application was reviewed.',
            'job', Number(req.params.id));
        }
        await transaction.commit();
        res.json({ message: 'Job cancelled.' });
      } catch (error) {
        await transaction.rollback();
        throw error;
      }
    } catch (error) {
      next(error);
    }
  });
  };
