module.exports = function registerWorkerRoutes({ app, sql, getPool, authenticate, allowRoles, requireVerified, notify, updateWorkerProfileCompletion, validId }) {
  app.get('/api/worker/skills', authenticate, allowRoles('Worker'), async (req, res, next) => {
    try {
      const pool = await getPool();
      const result = await pool.request()
        .input('UserID', sql.Int, req.user.UserID)
        .query(`
          SELECT s.SkillID, s.SkillName
          FROM WorkerProfiles wp
          JOIN WorkerSkills ws ON ws.WorkerProfileID=wp.WorkerProfileID
          JOIN Skills s ON s.SkillID=ws.SkillID AND s.IsActive=1
          WHERE wp.UserID=@UserID ORDER BY s.SkillName
        `);
      res.json({ skills: result.recordset });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/jobs/:id/start', authenticate, allowRoles('Worker'), async (req, res, next) => {
    if (!validId(req.params.id)) return res.status(400).json({ message: 'Invalid job ID.' });
    try {
      const pool = await getPool();
      const transaction = new sql.Transaction(pool);
      await transaction.begin();
      try {
        const result = await new sql.Request(transaction)
          .input('JobID', sql.Int, Number(req.params.id))
          .input('WorkerID', sql.Int, req.user.UserID)
          .query(`
            UPDATE j SET JobStatus='In Progress', UpdatedAt=SYSUTCDATETIME()
            OUTPUT deleted.JobStatus, inserted.EmployerID
            FROM Jobs j
            WHERE j.JobID=@JobID AND j.JobStatus='Assigned'
              AND EXISTS (SELECT 1 FROM JobApplications a WHERE a.JobID=j.JobID
                AND a.WorkerID=@WorkerID AND a.ApplicationStatus='Accepted')
          `);
        if (!result.recordset.length) {
          await transaction.rollback();
          return res.status(409).json({ message: 'Only the hired worker can start an assigned job.' });
        }
        await new sql.Request(transaction)
          .input('JobID', sql.Int, Number(req.params.id))
          .input('WorkerID', sql.Int, req.user.UserID)
          .input('PreviousStatus', sql.NVarChar(30), result.recordset[0].JobStatus)
          .query(`
            INSERT INTO JobStatusHistory (JobID, ChangedBy, PreviousStatus, NewStatus, Remarks)
            VALUES (@JobID, @WorkerID, @PreviousStatus, 'In Progress', 'Work started')
          `);
        await notify(new sql.Request(transaction), result.recordset[0].EmployerID,
          'Work started', 'The hired worker marked the job in progress.', 'job', Number(req.params.id));
        await transaction.commit();
        res.json({ message: 'Job marked in progress.' });
      } catch (error) {
        await transaction.rollback();
        throw error;
      }
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/jobs/:id/complete', authenticate, async (req, res, next) => {
    if (!validId(req.params.id)) return res.status(400).json({ message: 'Invalid job ID.' });
    try {
      const pool = await getPool();
      const transaction = new sql.Transaction(pool);
      await transaction.begin();
      try {
        let result;
        if (req.user.Role === 'Worker') {
          result = await new sql.Request(transaction)
            .input('JobID', sql.Int, Number(req.params.id))
            .input('WorkerID', sql.Int, req.user.UserID)
            .query(`
              UPDATE j SET WorkerCompletedAt=SYSUTCDATETIME(), UpdatedAt=SYSUTCDATETIME()
              OUTPUT inserted.EmployerID
              FROM Jobs j
              WHERE j.JobID=@JobID AND j.JobStatus='In Progress' AND j.WorkerCompletedAt IS NULL
                AND EXISTS (SELECT 1 FROM JobApplications a WHERE a.JobID=j.JobID
                  AND a.WorkerID=@WorkerID AND a.ApplicationStatus='Accepted')
            `);
          if (!result.recordset.length) {
            await transaction.rollback();
            return res.status(409).json({ message: 'Only the hired worker can request completion for an in-progress job.' });
          }
          await notify(new sql.Request(transaction), result.recordset[0].EmployerID,
            'Completion requested', 'The worker marked the job complete. Confirm completion or report a problem.',
            'job', Number(req.params.id));
          await transaction.commit();
          return res.json({ message: 'Completion request sent to the employer.' });
        }
        if (req.user.Role !== 'Employer') {
          await transaction.rollback();
          return res.status(403).json({ message: 'Only the employer can confirm completion.' });
        }
        result = await new sql.Request(transaction)
          .input('JobID', sql.Int, Number(req.params.id))
          .input('EmployerID', sql.Int, req.user.UserID)
          .query(`
            UPDATE j SET JobStatus='Completed', EmployerConfirmedAt=SYSUTCDATETIME(), UpdatedAt=SYSUTCDATETIME()
            OUTPUT deleted.JobStatus, a.WorkerID
            FROM Jobs j
            JOIN JobApplications a ON a.JobID=j.JobID AND a.ApplicationStatus='Accepted'
            WHERE j.JobID=@JobID AND j.EmployerID=@EmployerID AND j.JobStatus='In Progress'
              AND j.WorkerCompletedAt IS NOT NULL AND j.EmployerConfirmedAt IS NULL
          `);
        if (!result.recordset.length) {
          await transaction.rollback();
          return res.status(409).json({ message: 'There is no pending completion request for this job.' });
        }
        const workerId = result.recordset[0].WorkerID;
        await new sql.Request(transaction)
          .input('JobID', sql.Int, Number(req.params.id))
          .input('EmployerID', sql.Int, req.user.UserID)
          .input('PreviousStatus', sql.NVarChar(30), result.recordset[0].JobStatus)
          .query(`
            INSERT INTO JobStatusHistory (JobID, ChangedBy, PreviousStatus, NewStatus, Remarks)
            VALUES (@JobID, @EmployerID, @PreviousStatus, 'Completed', 'Employer confirmed completion')
          `);
        await new sql.Request(transaction)
          .input('WorkerID', sql.Int, workerId)
          .query('UPDATE WorkerProfiles SET CompletedJobs=CompletedJobs+1 WHERE UserID=@WorkerID');
        await notify(new sql.Request(transaction), workerId,
          'Job completed', 'The employer confirmed the job is complete. You can now leave a review.',
          'job', Number(req.params.id));
        await transaction.commit();
        res.json({ message: 'Job completion confirmed.' });
      } catch (error) {
        await transaction.rollback();
        throw error;
      }
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/jobs/:id/reviews', authenticate, async (req, res, next) => {
    if (!validId(req.params.id)) return res.status(400).json({ message: 'Invalid job ID.' });
    const { rating, comment } = req.body || {};
    if (!Number.isInteger(rating) || rating < 1 || rating > 5 ||
        (comment !== undefined && (typeof comment !== 'string' || comment.length > 2000))) {
      return res.status(400).json({ message: 'Rating must be 1–5 and comment must be 2,000 characters or fewer.' });
    }
    try {
      const pool = await getPool();
      const transaction = new sql.Transaction(pool);
      await transaction.begin();
      try {
        const participant = await new sql.Request(transaction)
          .input('JobID', sql.Int, Number(req.params.id))
          .input('UserID', sql.Int, req.user.UserID)
          .query(`
            SELECT j.EmployerID, a.WorkerID
            FROM Jobs j JOIN JobApplications a ON a.JobID=j.JobID AND a.ApplicationStatus='Accepted'
            WHERE j.JobID=@JobID AND j.JobStatus='Completed'
              AND (j.EmployerID=@UserID OR a.WorkerID=@UserID)
          `);
        if (!participant.recordset.length) {
          await transaction.rollback();
          return res.status(403).json({ message: 'Only participants in a completed job can review each other.' });
        }
        const { EmployerID, WorkerID } = participant.recordset[0];
        const revieweeId = req.user.UserID === EmployerID ? WorkerID : EmployerID;
        await new sql.Request(transaction)
          .input('JobID', sql.Int, Number(req.params.id))
          .input('ReviewerID', sql.Int, req.user.UserID)
          .input('RevieweeID', sql.Int, revieweeId)
          .input('Rating', sql.TinyInt, rating)
          .input('Comment', sql.NVarChar(2000), comment ? comment.trim() : null)
          .query(`
            INSERT INTO Reviews (JobID, ReviewerID, RevieweeID, Rating, Comment)
            VALUES (@JobID, @ReviewerID, @RevieweeID, @Rating, @Comment)
          `);
        await new sql.Request(transaction)
          .input('RevieweeID', sql.Int, revieweeId)
          .query(`
            UPDATE WorkerProfiles SET AverageRating=(
              SELECT CAST(AVG(CAST(Rating AS DECIMAL(4,2))) AS DECIMAL(3,2))
              FROM Reviews WHERE RevieweeID=@RevieweeID
            ) WHERE UserID=@RevieweeID
          `);
        await notify(new sql.Request(transaction), revieweeId,
          'New review', 'You received a new rating and review.', 'review', Number(req.params.id));
        await transaction.commit();
        res.status(201).json({ message: 'Review submitted.' });
      } catch (error) {
        await transaction.rollback();
        if (error.number === 2627 || error.number === 2601) {
          return res.status(409).json({ message: 'You have already reviewed this job.' });
        }
        throw error;
      }
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/recommendations', authenticate, allowRoles('Worker'), requireVerified, async (req, res, next) => {
    try {
      const pool = await getPool();
      const statusResult = await pool.request()
        .input('WorkerID', sql.Int, req.user.UserID)
        .query('SELECT AvailabilityStatus FROM WorkerProfiles WHERE UserID=@WorkerID');
      const availabilityStatus = statusResult.recordset[0] ? statusResult.recordset[0].AvailabilityStatus : 'Available';
      const result = await pool.request()
        .input('WorkerID', sql.Int, req.user.UserID)
        .input('BarangayID', sql.Int, req.user.BarangayID)
        .query(`
          SELECT TOP (20) j.JobID, j.JobTitle, j.JobDescription, j.Purok, j.SpecificLocation, j.Budget, j.Urgency,
            j.WorkSchedule, j.ApplicationDeadline, j.CreatedAt, c.CategoryID, c.CategoryName,
            e.UserID AS EmployerID, e.FirstName AS EmployerFirstName, e.LastName AS EmployerLastName,
            e.ProfilePicture AS EmployerProfilePicture, CONVERT(bit, e.IsVerified) AS EmployerVerified,
            (SELECT COUNT(*) FROM JobApplications a2 WHERE a2.JobID=j.JobID AND a2.ApplicationStatus='Pending') AS ApplicantCount,
            (SELECT COUNT(*) FROM JobAttachments ja WHERE ja.JobID=j.JobID) AS AttachmentCount,
            COUNT(DISTINCT CASE
              WHEN s.SkillID IS NOT NULL AND (
                j.JobTitle LIKE '%' + s.SkillName + '%' OR
                j.JobDescription LIKE '%' + s.SkillName + '%' OR
                c.CategoryName LIKE '%' + s.SkillName + '%'
              ) THEN ws.SkillID END) AS MatchingSkills
          FROM Jobs j
          JOIN JobCategories c ON c.CategoryID=j.CategoryID
          JOIN Users e ON e.UserID=j.EmployerID
          JOIN WorkerProfiles wp ON wp.UserID=@WorkerID
          LEFT JOIN WorkerSkills ws ON ws.WorkerProfileID=wp.WorkerProfileID
          LEFT JOIN Skills s ON s.SkillID=ws.SkillID
          WHERE j.BarangayID=@BarangayID AND j.JobStatus='Open'
            AND j.ApplicationDeadline>SYSUTCDATETIME() AND e.IsVerified=1
            AND wp.AvailabilityStatus='Available'
            AND NOT EXISTS (SELECT 1 FROM JobApplications a WHERE a.JobID=j.JobID AND a.WorkerID=@WorkerID)
          GROUP BY j.JobID, j.JobTitle, j.JobDescription, j.Purok, j.SpecificLocation, j.Budget, j.Urgency,
            j.WorkSchedule, j.ApplicationDeadline, j.CreatedAt, c.CategoryID, c.CategoryName,
            e.UserID, e.FirstName, e.LastName, e.ProfilePicture, e.IsVerified
          ORDER BY MatchingSkills DESC,
            CASE WHEN j.Purok IN (
              SELECT TOP (1) j2.Purok FROM Jobs j2 WHERE j2.BarangayID=@BarangayID
                AND j2.JobStatus='Open' GROUP BY j2.Purok ORDER BY COUNT(*) DESC
            ) THEN 0 ELSE 1 END,
            CASE j.Urgency WHEN 'Urgent' THEN 0 WHEN 'Scheduled' THEN 1 ELSE 2 END,
            j.CreatedAt DESC
        `);
      res.json({ recommendations: result.recordset, availabilityStatus });
    } catch (error) {
      next(error);
    }
  });

  app.put('/api/worker/skills', authenticate, allowRoles('Worker'), async (req, res, next) => {
    const skillIds = req.body && req.body.skillIds;
    if (!Array.isArray(skillIds) || skillIds.length > 50 ||
        skillIds.some(id => !validId(id)) || new Set(skillIds.map(Number)).size !== skillIds.length) {
      return res.status(400).json({ message: 'skillIds must be a list of up to 50 unique skill IDs.' });
    }
    try {
      const pool = await getPool();
      const transaction = new sql.Transaction(pool);
      await transaction.begin();
      try {
        const profile = await new sql.Request(transaction)
          .input('UserID', sql.Int, req.user.UserID)
          .query('SELECT WorkerProfileID FROM WorkerProfiles WHERE UserID=@UserID');
        if (!profile.recordset.length) throw Object.assign(new Error('Worker profile not found.'), { status: 404 });
        const workerProfileId = profile.recordset[0].WorkerProfileID;
        if (skillIds.length) {
          const request = new sql.Request(transaction)
            .input('WorkerProfileID', sql.Int, workerProfileId);
          const params = skillIds.map((id, i) => {
            request.input(`Skill${i}`, sql.Int, Number(id));
            return `@Skill${i}`;
          });
          const valid = await request.query(`SELECT COUNT(*) AS Count FROM Skills WHERE IsActive=1 AND SkillID IN (${params.join(',')})`);
          if (valid.recordset[0].Count !== skillIds.length) {
            throw Object.assign(new Error('One or more skills do not exist or are inactive.'), { status: 400 });
          }
        }
        await new sql.Request(transaction)
          .input('WorkerProfileID', sql.Int, workerProfileId)
          .query('DELETE FROM WorkerSkills WHERE WorkerProfileID=@WorkerProfileID');
        for (const id of skillIds) {
          await new sql.Request(transaction)
            .input('WorkerProfileID', sql.Int, workerProfileId)
            .input('SkillID', sql.Int, Number(id))
            .query('INSERT INTO WorkerSkills (WorkerProfileID, SkillID) VALUES (@WorkerProfileID, @SkillID)');
        }
        await updateWorkerProfileCompletion(new sql.Request(transaction), req.user.UserID);
        await transaction.commit();
        res.json({ message: 'Worker skills updated.' });
      } catch (error) {
        await transaction.rollback();
        throw error;
      }
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/worker/availability', authenticate, allowRoles('Worker'), async (req, res, next) => {
    try {
      const pool = await getPool();
      const result = await pool.request()
        .input('WorkerID', sql.Int, req.user.UserID)
        .query(`
          SELECT AvailabilityID,
                 CONVERT(varchar(10), AvailableDate, 23) AS AvailableDate,
                 CONVERT(varchar(5), StartTime, 108) AS StartTime,
                 CONVERT(varchar(5), EndTime, 108) AS EndTime,
                 IsAvailable
          FROM WorkerAvailability WHERE WorkerID=@WorkerID AND AvailableDate>=CONVERT(date, SYSUTCDATETIME())
          ORDER BY AvailableDate, StartTime
        `);
      res.json({ availability: result.recordset });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/worker/availability', authenticate, allowRoles('Worker'), async (req, res, next) => {
    const { availableDate, startTime, endTime, isAvailable = true } = req.body || {};
    const todayUtc = new Date().toISOString().slice(0, 10);
    if (typeof availableDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(availableDate) ||
        availableDate < todayUtc ||
        typeof startTime !== 'string' || !/^\d{2}:\d{2}$/.test(startTime) ||
        typeof endTime !== 'string' || !/^\d{2}:\d{2}$/.test(endTime) ||
        endTime <= startTime || typeof isAvailable !== 'boolean') {
      return res.status(400).json({ message: 'Provide a today or future date and a valid time range.' });
    }
    try {
      const pool = await getPool();
      await pool.request()
        .input('WorkerID', sql.Int, req.user.UserID)
        .input('Date', sql.Date, availableDate)
        .input('StartTime', sql.VarChar(5), startTime)
        .input('EndTime', sql.VarChar(5), endTime)
        .input('IsAvailable', sql.Bit, isAvailable)
        .query(`
          IF @Date < CONVERT(date, SYSUTCDATETIME()) THROW 50001, 'Availability date must not be in the past.', 1;
          INSERT INTO WorkerAvailability (WorkerID, AvailableDate, StartTime, EndTime, IsAvailable)
          VALUES (@WorkerID, @Date, @StartTime, @EndTime, @IsAvailable)
        `);
      await updateWorkerProfileCompletion(pool.request(), req.user.UserID);
      res.status(201).json({ message: 'Availability added.' });
    } catch (error) {
      if (error.number === 50001) {
        return res.status(400).json({ message: 'Availability date must not be in the past.' });
      }
      next(error);
    }
  });

  app.delete('/api/worker/availability/:id', authenticate, allowRoles('Worker'), async (req, res, next) => {
    if (!validId(req.params.id)) return res.status(400).json({ message: 'Invalid availability ID.' });
    try {
      const pool = await getPool();
      const result = await pool.request()
        .input('AvailabilityID', sql.Int, Number(req.params.id))
        .input('WorkerID', sql.Int, req.user.UserID)
        .query('DELETE FROM WorkerAvailability WHERE AvailabilityID=@AvailabilityID AND WorkerID=@WorkerID');
      if (!result.rowsAffected[0]) return res.status(404).json({ message: 'Availability entry not found.' });
      await updateWorkerProfileCompletion(pool.request(), req.user.UserID);
      res.json({ message: 'Availability removed.' });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/jobs/:id/applications', authenticate, allowRoles('Worker'), requireVerified, async (req, res, next) => {
    if (!validId(req.params.id)) return res.status(400).json({ message: 'Invalid job ID.' });
    const message = req.body && req.body.message;
    if (message !== undefined && (typeof message !== 'string' || message.length > 2000)) {
      return res.status(400).json({ message: 'Application message must be 2,000 characters or fewer.' });
    }
    try {
      const pool = await getPool();
      const transaction = new sql.Transaction(pool);
      await transaction.begin();
      try {
        const job = await new sql.Request(transaction)
          .input('JobID', sql.Int, Number(req.params.id))
          .input('WorkerID', sql.Int, req.user.UserID)
          .input('BarangayID', sql.Int, req.user.BarangayID)
          .query(`
            SELECT JobID, EmployerID FROM Jobs WITH (UPDLOCK, HOLDLOCK)
            WHERE JobID=@JobID AND BarangayID=@BarangayID AND EmployerID<>@WorkerID
              AND JobStatus='Open' AND ApplicationDeadline>SYSUTCDATETIME()
          `);
        if (!job.recordset.length) {
          await transaction.rollback();
          return res.status(404).json({ message: 'This job is unavailable for applications.' });
        }
        const inserted = await new sql.Request(transaction)
          .input('JobID', sql.Int, Number(req.params.id))
          .input('WorkerID', sql.Int, req.user.UserID)
          .input('Message', sql.NVarChar(2000), message ? message.trim() : null)
          .query(`
            INSERT INTO JobApplications (JobID, WorkerID, ApplicationMessage)
            OUTPUT INSERTED.ApplicationID
            VALUES (@JobID, @WorkerID, @Message)
          `);
        await notify(new sql.Request(transaction), job.recordset[0].EmployerID,
          'New job application', 'A worker applied to your job.', 'application', Number(req.params.id));
        await transaction.commit();
        res.status(201).json({ message: 'Application submitted.', applicationId: inserted.recordset[0].ApplicationID });
      } catch (error) {
        await transaction.rollback();
        if (error.number === 2627 || error.number === 2601) {
          return res.status(409).json({ message: 'You have already applied to this job.' });
        }
        throw error;
      }
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/applications/mine', authenticate, allowRoles('Worker'), async (req, res, next) => {
    try {
      const pool = await getPool();
      const result = await pool.request()
        .input('WorkerID', sql.Int, req.user.UserID)
        .query(`
          SELECT a.ApplicationID, a.JobID, a.ApplicationMessage, a.ApplicationStatus, a.AppliedAt, a.UpdatedAt,
                 j.JobTitle, j.Purok, j.SpecificLocation, j.Budget, j.WorkSchedule, j.Urgency,
                 j.JobStatus, j.ApplicationDeadline, j.WorkerCompletedAt, j.EmployerConfirmedAt,
                 c.CategoryName,
                 e.UserID AS EmployerID, e.FirstName AS EmployerFirstName, e.LastName AS EmployerLastName,
                 CONVERT(bit, CASE WHEN EXISTS (
                   SELECT 1 FROM Reviews r WHERE r.JobID=j.JobID AND r.ReviewerID=@WorkerID
                 ) THEN 1 ELSE 0 END) AS HasReviewed
          FROM JobApplications a
          JOIN Jobs j ON j.JobID=a.JobID
          JOIN JobCategories c ON c.CategoryID=j.CategoryID
          JOIN Users e ON e.UserID=j.EmployerID
          WHERE a.WorkerID=@WorkerID ORDER BY a.AppliedAt DESC
        `);
      res.json({ applications: result.recordset });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/applications/:id/withdraw', authenticate, allowRoles('Worker'), async (req, res, next) => {
    if (!validId(req.params.id)) return res.status(400).json({ message: 'Invalid application ID.' });
    try {
      const pool = await getPool();
      const result = await pool.request()
        .input('ApplicationID', sql.Int, Number(req.params.id))
        .input('WorkerID', sql.Int, req.user.UserID)
        .query(`
          UPDATE JobApplications SET ApplicationStatus='Withdrawn', UpdatedAt=SYSUTCDATETIME()
          WHERE ApplicationID=@ApplicationID AND WorkerID=@WorkerID AND ApplicationStatus='Pending'
        `);
      if (!result.rowsAffected[0]) return res.status(409).json({ message: 'Only a pending application can be withdrawn.' });
      res.json({ message: 'Application withdrawn.' });
    } catch (error) {
      next(error);
    }
  });
  };
