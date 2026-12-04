module.exports = function registerAuthRoutes({ app, sql, getPool, crypto, fs, bcrypt, jwt, nodemailer, authenticate, upload, profileUpload, notify, updateWorkerProfileCompletion, isNonEmptyString, validId }) {
  app.get('/api/status', (req, res) => {
    res.json({ message: 'Trabaho-Purok API is running.' });
  });

  app.get('/api/db-check', async (req, res, next) => {
    try {
      const pool = await getPool();
      const result = await pool.request().query('SELECT DB_NAME() AS CurrentDB');
      res.json({ connected: true, database: result.recordset[0].CurrentDB });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/register', async (req, res, next) => {
    const { firstName, middleName, lastName, email, password, contactNumber, role } = req.body || {};
    if (!isNonEmptyString(firstName, 100) || !isNonEmptyString(lastName, 100) ||
        !isNonEmptyString(email, 255) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        typeof password !== 'string' || password.length < 10 || password.length > 200 ||
        !['Worker', 'Employer'].includes(role) ||
        (middleName != null && typeof middleName !== 'string') ||
        (contactNumber != null && typeof contactNumber !== 'string')) {
      return res.status(400).json({ message: 'Provide valid name, email, password (at least 10 characters), and Worker or Employer role.' });
    }

    try {
      const pool = await getPool();
      const barangayResult = process.env.DEFAULT_BARANGAY_ID
        ? { recordset: [{ BarangayID: Number(process.env.DEFAULT_BARANGAY_ID) }] }
        : await pool.request().query('SELECT TOP (1) BarangayID FROM Barangays ORDER BY BarangayID');
      const barangayId = barangayResult.recordset[0] && barangayResult.recordset[0].BarangayID;
      if (!validId(barangayId)) {
        return res.status(503).json({ message: 'No default barangay is configured for registration.' });
      }

      const transaction = new sql.Transaction(pool);
      await transaction.begin();
      try {
        const passwordHash = await bcrypt.hash(password, 12);
        const userResult = await new sql.Request(transaction)
          .input('BarangayID', sql.Int, barangayId)
          .input('FirstName', sql.NVarChar(100), firstName.trim())
          .input('MiddleName', sql.NVarChar(100), middleName ? middleName.trim() : null)
          .input('LastName', sql.NVarChar(100), lastName.trim())
          .input('Email', sql.NVarChar(255), email.trim().toLowerCase())
          .input('PasswordHash', sql.NVarChar(255), passwordHash)
          .input('ContactNumber', sql.NVarChar(30), contactNumber ? contactNumber.trim() : null)
          .input('Role', sql.NVarChar(30), role)
          .query(`
            INSERT INTO Users (BarangayID, FirstName, MiddleName, LastName, Email, PasswordHash, ContactNumber, Role)
            OUTPUT INSERTED.UserID
            VALUES (@BarangayID, @FirstName, @MiddleName, @LastName, @Email, @PasswordHash, @ContactNumber, @Role)
          `);
        const userId = userResult.recordset[0].UserID;
        if (role === 'Worker') {
          await new sql.Request(transaction)
            .input('UserID', sql.Int, userId)
            .query('INSERT INTO WorkerProfiles (UserID) VALUES (@UserID)');
        } else {
          await new sql.Request(transaction)
            .input('UserID', sql.Int, userId)
            .query('INSERT INTO EmployerProfiles (UserID) VALUES (@UserID)');
        }
        await transaction.commit();
        res.status(201).json({ message: 'Registration successful. Submit barangay verification to unlock job features.', userId });
      } catch (error) {
        await transaction.rollback();
        throw error;
      }
    } catch (error) {
      if (error.number === 2627 || error.number === 2601) {
        return res.status(409).json({ message: 'That email address is already registered.' });
      }
      next(error);
    }
  });

  app.post('/api/login', async (req, res, next) => {
    const { email, password } = req.body || {};
    if (!isNonEmptyString(email, 255) || typeof password !== 'string' || !password) {
      return res.status(400).json({ message: 'Email and password are required.' });
    }
    try {
      const pool = await getPool();
      const result = await pool.request()
        .input('Email', sql.NVarChar(255), email.trim().toLowerCase())
        .query(`
          SELECT UserID, FirstName, LastName, Email, PasswordHash, Role, AccountStatus, IsVerified
          FROM Users WHERE Email = @Email
        `);
      const user = result.recordset[0];
      if (!user || !(await bcrypt.compare(password, user.PasswordHash))) {
        return res.status(401).json({ message: 'Invalid email or password.' });
      }
      if (user.AccountStatus !== 'Active') {
        return res.status(403).json({ message: `Your account is currently ${user.AccountStatus.toLowerCase()}.` });
      }
      const token = jwt.sign(
        { userId: user.UserID },
        process.env.JWT_SECRET,
        { expiresIn: '8h', issuer: 'trabaho-purok' }
      );
      res.json({
        message: 'Login successful.',
        token,
        user: {
          userId: user.UserID,
          name: `${user.FirstName} ${user.LastName}`,
          email: user.Email,
          role: user.Role,
          isVerified: Boolean(user.IsVerified)
        }
      });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/logout', authenticate, (req, res) => {
    res.json({ message: 'Logged out. Remove the saved session token from this device.' });
  });

  app.get('/api/me', authenticate, async (req, res, next) => {
    try {
      const pool = await getPool();
      const result = await pool.request()
        .input('UserID', sql.Int, req.user.UserID)
        .query(`
          SELECT u.UserID, u.FirstName, u.MiddleName, u.LastName, u.Email, u.ContactNumber,
                 u.ProfilePicture, u.Role, u.IsVerified, u.BarangayID,
                 wp.Biography, wp.ExperienceYears, wp.ExpectedDailyRate, wp.ExpectedHourlyRate,
                 wp.AvailabilityStatus, wp.AverageRating, wp.CompletedJobs, wp.ProfileCompletion,
                 ep.EmployerType, ep.BusinessName, ep.Address, ep.Description AS EmployerDescription
          FROM Users u
          LEFT JOIN WorkerProfiles wp ON wp.UserID = u.UserID
          LEFT JOIN EmployerProfiles ep ON ep.UserID = u.UserID
          WHERE u.UserID = @UserID
        `);
      res.json({ user: result.recordset[0] });
    } catch (error) {
      next(error);
    }
  });

  app.patch('/api/profile', authenticate, async (req, res, next) => {
    const { firstName, middleName, lastName, contactNumber, profilePicture, biography,
      experienceYears, expectedDailyRate, expectedHourlyRate, availabilityStatus,
      employerType, businessName, address, description } = req.body || {};
    if ((firstName !== undefined && !isNonEmptyString(firstName, 100)) ||
        (lastName !== undefined && !isNonEmptyString(lastName, 100)) ||
        (middleName !== undefined && middleName !== null && typeof middleName !== 'string') ||
        (contactNumber !== undefined && contactNumber !== null && typeof contactNumber !== 'string') ||
        (profilePicture !== undefined && profilePicture !== null && !isNonEmptyString(profilePicture, 500))) {
      return res.status(400).json({ message: 'One or more profile fields are invalid.' });
    }
    try {
      const pool = await getPool();
      const transaction = new sql.Transaction(pool);
      await transaction.begin();
      try {
        await new sql.Request(transaction)
          .input('UserID', sql.Int, req.user.UserID)
          .input('FirstName', sql.NVarChar(100), firstName === undefined ? req.user.FirstName : firstName.trim())
          .input('MiddleName', sql.NVarChar(100), middleName === undefined ? req.user.MiddleName : middleName)
          .input('LastName', sql.NVarChar(100), lastName === undefined ? req.user.LastName : lastName.trim())
          .input('ContactNumber', sql.NVarChar(30), contactNumber === undefined ? req.user.ContactNumber : contactNumber)
          .input('ProfilePicture', sql.NVarChar(500), profilePicture === undefined ? req.user.ProfilePicture : profilePicture)
          .query(`
            UPDATE Users SET FirstName=@FirstName, MiddleName=@MiddleName, LastName=@LastName,
              ContactNumber=@ContactNumber, ProfilePicture=@ProfilePicture, UpdatedAt=SYSUTCDATETIME()
            WHERE UserID=@UserID
          `);

        const clearDailyRate = expectedDailyRate === null;
        const clearHourlyRate = expectedHourlyRate === null;
        if (req.user.Role === 'Worker') {
          if (experienceYears !== undefined && (!Number.isInteger(experienceYears) || experienceYears < 0)) {
            throw Object.assign(new Error('Experience years must be a non-negative integer.'), { status: 400 });
          }
          for (const rate of [expectedDailyRate, expectedHourlyRate]) {
            if (rate !== undefined && rate !== null && (!Number.isFinite(Number(rate)) || Number(rate) < 0)) {
              throw Object.assign(new Error('Rates must be non-negative numbers.'), { status: 400 });
            }
          }
          if (availabilityStatus !== undefined &&
              !['Available', 'Currently Working', 'Unavailable'].includes(availabilityStatus)) {
            throw Object.assign(new Error('Invalid availability status.'), { status: 400 });
          }
          await new sql.Request(transaction)
            .input('UserID', sql.Int, req.user.UserID)
            .input('Biography', sql.NVarChar(sql.MAX), biography === undefined ? null : biography)
            .input('ExperienceYears', sql.Int, experienceYears === undefined ? null : experienceYears)
            .input('DailyRate', sql.Decimal(12, 2), expectedDailyRate === undefined ? null : expectedDailyRate)
            .input('HourlyRate', sql.Decimal(12, 2), expectedHourlyRate === undefined ? null : expectedHourlyRate)
            .input('ClearDailyRate', sql.Bit, clearDailyRate)
            .input('ClearHourlyRate', sql.Bit, clearHourlyRate)
            .input('AvailabilityStatus', sql.NVarChar(30), availabilityStatus || null)
            .query(`
              UPDATE WorkerProfiles SET
                Biography=COALESCE(@Biography, Biography),
                ExperienceYears=COALESCE(@ExperienceYears, ExperienceYears),
                ExpectedDailyRate=CASE WHEN @ClearDailyRate=1 THEN NULL WHEN @DailyRate IS NULL THEN ExpectedDailyRate ELSE @DailyRate END,
                ExpectedHourlyRate=CASE WHEN @ClearHourlyRate=1 THEN NULL WHEN @HourlyRate IS NULL THEN ExpectedHourlyRate ELSE @HourlyRate END,
                AvailabilityStatus=COALESCE(@AvailabilityStatus, AvailabilityStatus)
              WHERE UserID=@UserID
            `);
        } else if (req.user.Role === 'Employer') {
          await new sql.Request(transaction)
            .input('UserID', sql.Int, req.user.UserID)
            .input('EmployerType', sql.NVarChar(50), employerType === undefined ? null : employerType)
            .input('BusinessName', sql.NVarChar(200), businessName === undefined ? null : businessName)
            .input('Address', sql.NVarChar(300), address === undefined ? null : address)
            .input('Description', sql.NVarChar(sql.MAX), description === undefined ? null : description)
            .query(`
              UPDATE EmployerProfiles SET
                EmployerType=COALESCE(@EmployerType, EmployerType),
                BusinessName=COALESCE(@BusinessName, BusinessName),
                Address=COALESCE(@Address, Address),
                Description=COALESCE(@Description, Description)
              WHERE UserID=@UserID
            `);
        }
        if (req.user.Role === 'Worker') {
          await updateWorkerProfileCompletion(new sql.Request(transaction), req.user.UserID);
        }
        await transaction.commit();
        res.json({ message: 'Profile updated.' });
      } catch (error) {
        await transaction.rollback();
        throw error;
      }
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/profile/photo', authenticate, profileUpload.single('profilePicture'), async (req, res, next) => {
    if (!req.file) return res.status(400).json({ message: 'Choose a JPEG, PNG, or WebP profile photo.' });
    try {
      const pool = await getPool();
      await pool.request()
        .input('UserID', sql.Int, req.user.UserID)
        .input('ProfilePicture', sql.NVarChar(500), req.file.filename)
        .query('UPDATE Users SET ProfilePicture=@ProfilePicture, UpdatedAt=SYSUTCDATETIME() WHERE UserID=@UserID');
      if (req.user.Role === 'Worker') {
        await updateWorkerProfileCompletion(pool.request(), req.user.UserID);
      }
      res.json({ message: 'Profile photo updated.', profilePicture: req.file.filename });
    } catch (error) {
      await fs.promises.unlink(req.file.path).catch(unlinkError => {
        if (unlinkError.code !== 'ENOENT') console.error('Unable to remove failed profile upload:', unlinkError.message);
      });
      next(error);
    }
  });

  app.post('/api/password-reset/request', async (req, res, next) => {
    const { email } = req.body || {};
    if (!isNonEmptyString(email, 255)) return res.status(400).json({ message: 'A valid email is required.' });
    const smtpHost = process.env.SMTP_HOST;
    const smtpUser = process.env.SMTP_USER;
    const smtpPassword = process.env.SMTP_PASSWORD;
    const sender = process.env.SMTP_FROM;
    const baseUrl = process.env.PUBLIC_BASE_URL;
    if (!smtpHost || !smtpUser || !smtpPassword || !sender || !baseUrl) {
      return res.status(503).json({ message: 'Password reset delivery is not configured. Contact the administrator.' });
    }
    try {
      const pool = await getPool();
      const found = await pool.request()
        .input('Email', sql.NVarChar(255), email.trim().toLowerCase())
        .query("SELECT UserID, Email FROM Users WHERE Email=@Email AND AccountStatus='Active'");
      if (found.recordset.length) {
        const resetToken = crypto.randomBytes(32).toString('hex');
        const tokenHash = crypto.createHash('sha256').update(resetToken).digest('hex');
        await pool.request()
          .input('UserID', sql.Int, found.recordset[0].UserID)
          .query('UPDATE PasswordResetTokens SET UsedAt=SYSUTCDATETIME() WHERE UserID=@UserID AND UsedAt IS NULL');
        await pool.request()
          .input('UserID', sql.Int, found.recordset[0].UserID)
          .input('TokenHash', sql.Char(64), tokenHash)
          .query(`
            INSERT INTO PasswordResetTokens (UserID, TokenHash, ExpiresAt)
            VALUES (@UserID, @TokenHash, DATEADD(hour, 1, SYSUTCDATETIME()))
          `);
        const transporter = nodemailer.createTransport({
          host: smtpHost,
          port: Number(process.env.SMTP_PORT) || 587,
          secure: process.env.SMTP_SECURE === 'true',
          auth: { user: smtpUser, pass: smtpPassword }
        });
        const resetUrl = new URL('/auth.html', baseUrl);
        resetUrl.searchParams.set('resetToken', resetToken);
        await transporter.sendMail({
          from: sender,
          to: found.recordset[0].Email,
          subject: 'Reset your Trabaho-Purok password',
          text: `Use this link within one hour to reset your password: ${resetUrl.toString()}`,
          html: `<p>Use this link within one hour to reset your Trabaho-Purok password:</p><p><a href="${resetUrl.toString()}">Reset password</a></p>`
        });
      }
      res.json({ message: 'If an active account matches that email, password reset instructions will be sent.' });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/password-reset/confirm', async (req, res, next) => {
    const { token, password } = req.body || {};
    if (typeof token !== 'string' || token.length !== 64 ||
        typeof password !== 'string' || password.length < 10 || password.length > 200) {
      return res.status(400).json({ message: 'Provide a valid reset token and a password of at least 10 characters.' });
    }
    try {
      const pool = await getPool();
      const transaction = new sql.Transaction(pool);
      await transaction.begin();
      try {
        const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
        const tokenResult = await new sql.Request(transaction)
          .input('TokenHash', sql.Char(64), tokenHash)
          .query(`
            UPDATE PasswordResetTokens WITH (UPDLOCK, ROWLOCK)
            SET UsedAt=SYSUTCDATETIME()
            OUTPUT inserted.UserID
            WHERE TokenHash=@TokenHash AND UsedAt IS NULL AND ExpiresAt>SYSUTCDATETIME()
          `);
        if (!tokenResult.recordset.length) {
          await transaction.rollback();
          return res.status(400).json({ message: 'Reset token is invalid or expired.' });
        }
        const hash = await bcrypt.hash(password, 12);
        await new sql.Request(transaction)
          .input('UserID', sql.Int, tokenResult.recordset[0].UserID)
          .input('PasswordHash', sql.NVarChar(255), hash)
          .query('UPDATE Users SET PasswordHash=@PasswordHash, UpdatedAt=SYSUTCDATETIME() WHERE UserID=@UserID');
        await transaction.commit();
        res.json({ message: 'Password reset successful. You can now sign in.' });
      } catch (error) {
        await transaction.rollback();
        throw error;
      }
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/account/deactivate', authenticate, async (req, res, next) => {
    if (req.user.Role === 'BarangayStaff') {
      return res.status(403).json({ message: 'Barangay staff accounts cannot be self-deactivated.' });
    }
    const { password } = req.body || {};
    if (typeof password !== 'string' || !password) {
      return res.status(400).json({ message: 'Enter your current password to deactivate your account.' });
    }
    try {
      const pool = await getPool();
      const userResult = await pool.request()
        .input('UserID', sql.Int, req.user.UserID)
        .query('SELECT PasswordHash FROM Users WHERE UserID=@UserID');
      const user = userResult.recordset[0];
      if (!user || !(await bcrypt.compare(password, user.PasswordHash))) {
        return res.status(401).json({ message: 'Incorrect password.' });
      }
      await pool.request()
        .input('UserID', sql.Int, req.user.UserID)
        .query("UPDATE Users SET AccountStatus='Deactivated', UpdatedAt=SYSUTCDATETIME() WHERE UserID=@UserID");
      res.json({ message: 'Your account has been deactivated.' });
    } catch (error) {
      next(error);
    }
  });
  };
