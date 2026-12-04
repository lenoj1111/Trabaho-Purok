IF OBJECT_ID('dbo.Barangays', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.Barangays (
    BarangayID INT IDENTITY(1,1) PRIMARY KEY,
    BarangayName NVARCHAR(150) NOT NULL,
    Municipality NVARCHAR(150) NOT NULL,
    Province NVARCHAR(150) NOT NULL,
    CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_Barangays_CreatedAt DEFAULT SYSUTCDATETIME()
  );
END;

IF OBJECT_ID('dbo.Users', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.Users (
    UserID INT IDENTITY(1,1) PRIMARY KEY,
    BarangayID INT NOT NULL REFERENCES dbo.Barangays(BarangayID),
    FirstName NVARCHAR(100) NOT NULL,
    MiddleName NVARCHAR(100) NULL,
    LastName NVARCHAR(100) NOT NULL,
    Email NVARCHAR(255) NOT NULL,
    PasswordHash NVARCHAR(255) NOT NULL,
    ContactNumber NVARCHAR(30) NULL,
    ProfilePicture NVARCHAR(500) NULL,
    Role NVARCHAR(30) NOT NULL,
    AccountStatus NVARCHAR(30) NOT NULL CONSTRAINT DF_Users_Status DEFAULT 'Active',
    IsVerified BIT NOT NULL CONSTRAINT DF_Users_Verified DEFAULT 0,
    CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_Users_CreatedAt DEFAULT SYSUTCDATETIME(),
    UpdatedAt DATETIME2 NOT NULL CONSTRAINT DF_Users_UpdatedAt DEFAULT SYSUTCDATETIME(),
    CONSTRAINT UQ_Users_Email UNIQUE (Email),
    CONSTRAINT CK_Users_Role CHECK (Role IN ('Worker', 'Employer', 'BarangayStaff')),
    CONSTRAINT CK_Users_AccountStatus CHECK (AccountStatus IN ('Active', 'Suspended', 'Deactivated'))
  );
END;

IF OBJECT_ID('dbo.EmployerProfiles', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.EmployerProfiles (
    EmployerProfileID INT IDENTITY(1,1) PRIMARY KEY,
    UserID INT NOT NULL UNIQUE REFERENCES dbo.Users(UserID),
    EmployerType NVARCHAR(50) NULL,
    BusinessName NVARCHAR(200) NULL,
    Address NVARCHAR(300) NULL,
    Description NVARCHAR(MAX) NULL
  );
END;

IF OBJECT_ID('dbo.WorkerProfiles', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.WorkerProfiles (
    WorkerProfileID INT IDENTITY(1,1) PRIMARY KEY,
    UserID INT NOT NULL UNIQUE REFERENCES dbo.Users(UserID),
    Biography NVARCHAR(MAX) NULL,
    ExperienceYears INT NOT NULL CONSTRAINT DF_WorkerProfiles_Experience DEFAULT 0,
    ExpectedDailyRate DECIMAL(12,2) NULL,
    ExpectedHourlyRate DECIMAL(12,2) NULL,
    AvailabilityStatus NVARCHAR(30) NOT NULL CONSTRAINT DF_WorkerProfiles_Availability DEFAULT 'Available',
    AverageRating DECIMAL(3,2) NOT NULL CONSTRAINT DF_WorkerProfiles_Rating DEFAULT 0,
    CompletedJobs INT NOT NULL CONSTRAINT DF_WorkerProfiles_CompletedJobs DEFAULT 0,
    ProfileCompletion TINYINT NOT NULL CONSTRAINT DF_WorkerProfiles_Completion DEFAULT 0,
    CONSTRAINT CK_WorkerProfiles_Experience CHECK (ExperienceYears >= 0),
    CONSTRAINT CK_WorkerProfiles_Rates CHECK (
      (ExpectedDailyRate IS NULL OR ExpectedDailyRate >= 0) AND
      (ExpectedHourlyRate IS NULL OR ExpectedHourlyRate >= 0)
    ),
    CONSTRAINT CK_WorkerProfiles_Availability CHECK (AvailabilityStatus IN ('Available', 'Currently Working', 'Unavailable'))
  );
END;

IF OBJECT_ID('dbo.VerificationRequests', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.VerificationRequests (
    VerificationID INT IDENTITY(1,1) PRIMARY KEY,
    UserID INT NOT NULL REFERENCES dbo.Users(UserID),
    IDType NVARCHAR(100) NOT NULL,
    IDNumber NVARCHAR(100) NULL,
    IDImage NVARCHAR(500) NULL,
    ProofOfResidency NVARCHAR(500) NULL,
    VerificationStatus NVARCHAR(30) NOT NULL CONSTRAINT DF_Verification_Status DEFAULT 'Pending',
    ReviewedBy INT NULL REFERENCES dbo.Users(UserID),
    ReviewRemarks NVARCHAR(1000) NULL,
    SubmittedAt DATETIME2 NOT NULL CONSTRAINT DF_Verification_Submitted DEFAULT SYSUTCDATETIME(),
    ReviewedAt DATETIME2 NULL,
    CONSTRAINT CK_Verification_Status CHECK (VerificationStatus IN ('Pending', 'Verified', 'Rejected'))
  );
END;

IF EXISTS (
  SELECT 1 FROM sys.columns
  WHERE object_id = OBJECT_ID('dbo.VerificationRequests') AND name = 'IDNumber' AND is_nullable = 0
)
  ALTER TABLE dbo.VerificationRequests ALTER COLUMN IDNumber NVARCHAR(100) NULL;

IF EXISTS (
  SELECT 1 FROM sys.columns
  WHERE object_id = OBJECT_ID('dbo.VerificationRequests') AND name = 'IDImage' AND is_nullable = 0
)
  ALTER TABLE dbo.VerificationRequests ALTER COLUMN IDImage NVARCHAR(500) NULL;

IF EXISTS (
  SELECT 1 FROM sys.columns
  WHERE object_id = OBJECT_ID('dbo.VerificationRequests') AND name = 'ProofOfResidency' AND is_nullable = 0
)
  ALTER TABLE dbo.VerificationRequests ALTER COLUMN ProofOfResidency NVARCHAR(500) NULL;

IF OBJECT_ID('dbo.Skills', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.Skills (
    SkillID INT IDENTITY(1,1) PRIMARY KEY,
    SkillName NVARCHAR(100) NOT NULL UNIQUE,
    Description NVARCHAR(500) NULL,
    IsActive BIT NOT NULL CONSTRAINT DF_Skills_Active DEFAULT 1
  );
END;

IF OBJECT_ID('dbo.WorkerSkills', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.WorkerSkills (
    WorkerSkillID INT IDENTITY(1,1) PRIMARY KEY,
    WorkerProfileID INT NOT NULL REFERENCES dbo.WorkerProfiles(WorkerProfileID),
    SkillID INT NOT NULL REFERENCES dbo.Skills(SkillID),
    CONSTRAINT UQ_WorkerSkills UNIQUE (WorkerProfileID, SkillID)
  );
END;

IF OBJECT_ID('dbo.JobCategories', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.JobCategories (
    CategoryID INT IDENTITY(1,1) PRIMARY KEY,
    CategoryName NVARCHAR(100) NOT NULL UNIQUE,
    Description NVARCHAR(500) NULL,
    IsActive BIT NOT NULL CONSTRAINT DF_JobCategories_Active DEFAULT 1
  );
END;

IF OBJECT_ID('dbo.Jobs', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.Jobs (
    JobID INT IDENTITY(1,1) PRIMARY KEY,
    EmployerID INT NOT NULL REFERENCES dbo.Users(UserID),
    BarangayID INT NOT NULL REFERENCES dbo.Barangays(BarangayID),
    CategoryID INT NOT NULL REFERENCES dbo.JobCategories(CategoryID),
    JobTitle NVARCHAR(200) NOT NULL,
    JobDescription NVARCHAR(MAX) NOT NULL,
    Purok NVARCHAR(100) NOT NULL,
    SpecificLocation NVARCHAR(300) NOT NULL,
    Budget DECIMAL(12,2) NOT NULL,
    Urgency NVARCHAR(30) NOT NULL,
    WorkSchedule NVARCHAR(500) NOT NULL,
    ApplicationDeadline DATETIME2 NOT NULL,
    JobStatus NVARCHAR(30) NOT NULL CONSTRAINT DF_Jobs_Status DEFAULT 'Open',
    CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_Jobs_CreatedAt DEFAULT SYSUTCDATETIME(),
    UpdatedAt DATETIME2 NOT NULL CONSTRAINT DF_Jobs_UpdatedAt DEFAULT SYSUTCDATETIME(),
    WorkerCompletedAt DATETIME2 NULL,
    EmployerConfirmedAt DATETIME2 NULL,
    CONSTRAINT CK_Jobs_Budget CHECK (Budget >= 0),
    CONSTRAINT CK_Jobs_Urgency CHECK (Urgency IN ('Urgent', 'Scheduled', 'Flexible')),
    CONSTRAINT CK_Jobs_Status CHECK (JobStatus IN ('Open', 'Assigned', 'In Progress', 'Completed', 'Cancelled', 'Expired'))
  );
END;

IF OBJECT_ID('dbo.JobAttachments', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.JobAttachments (
    AttachmentID INT IDENTITY(1,1) PRIMARY KEY,
    JobID INT NOT NULL REFERENCES dbo.Jobs(JobID),
    FilePath NVARCHAR(500) NOT NULL,
    UploadedAt DATETIME2 NOT NULL CONSTRAINT DF_JobAttachments_Uploaded DEFAULT SYSUTCDATETIME()
  );
END;

IF OBJECT_ID('dbo.JobApplications', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.JobApplications (
    ApplicationID INT IDENTITY(1,1) PRIMARY KEY,
    JobID INT NOT NULL REFERENCES dbo.Jobs(JobID),
    WorkerID INT NOT NULL REFERENCES dbo.Users(UserID),
    ApplicationMessage NVARCHAR(2000) NULL,
    ApplicationStatus NVARCHAR(30) NOT NULL CONSTRAINT DF_Applications_Status DEFAULT 'Pending',
    AppliedAt DATETIME2 NOT NULL CONSTRAINT DF_Applications_Applied DEFAULT SYSUTCDATETIME(),
    UpdatedAt DATETIME2 NOT NULL CONSTRAINT DF_Applications_Updated DEFAULT SYSUTCDATETIME(),
    CONSTRAINT UQ_JobApplications_JobWorker UNIQUE (JobID, WorkerID),
    CONSTRAINT CK_Applications_Status CHECK (ApplicationStatus IN ('Pending', 'Accepted', 'Rejected', 'Withdrawn'))
  );
  CREATE UNIQUE INDEX UX_JobApplications_OneAcceptedWorker
    ON dbo.JobApplications(JobID) WHERE ApplicationStatus = 'Accepted';
END;

IF OBJECT_ID('dbo.JobStatusHistory', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.JobStatusHistory (
    HistoryID INT IDENTITY(1,1) PRIMARY KEY,
    JobID INT NOT NULL REFERENCES dbo.Jobs(JobID),
    ChangedBy INT NOT NULL REFERENCES dbo.Users(UserID),
    PreviousStatus NVARCHAR(30) NULL,
    NewStatus NVARCHAR(30) NOT NULL,
    Remarks NVARCHAR(1000) NULL,
    ChangedAt DATETIME2 NOT NULL CONSTRAINT DF_JobStatusHistory_Changed DEFAULT SYSUTCDATETIME()
  );
END;

IF OBJECT_ID('dbo.WorkerAvailability', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.WorkerAvailability (
    AvailabilityID INT IDENTITY(1,1) PRIMARY KEY,
    WorkerID INT NOT NULL REFERENCES dbo.Users(UserID),
    AvailableDate DATE NOT NULL,
    StartTime TIME NOT NULL,
    EndTime TIME NOT NULL,
    IsAvailable BIT NOT NULL CONSTRAINT DF_WorkerAvailability_Available DEFAULT 1,
    CONSTRAINT CK_WorkerAvailability_Time CHECK (EndTime > StartTime)
  );
END;

IF OBJECT_ID('dbo.Reviews', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.Reviews (
    ReviewID INT IDENTITY(1,1) PRIMARY KEY,
    JobID INT NOT NULL REFERENCES dbo.Jobs(JobID),
    ReviewerID INT NOT NULL REFERENCES dbo.Users(UserID),
    RevieweeID INT NOT NULL REFERENCES dbo.Users(UserID),
    Rating TINYINT NOT NULL,
    Comment NVARCHAR(2000) NULL,
    CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_Reviews_CreatedAt DEFAULT SYSUTCDATETIME(),
    CONSTRAINT UQ_Reviews_JobReviewer UNIQUE (JobID, ReviewerID),
    CONSTRAINT CK_Reviews_Rating CHECK (Rating BETWEEN 1 AND 5)
  );
END;

IF OBJECT_ID('dbo.Complaints', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.Complaints (
    ComplaintID INT IDENTITY(1,1) PRIMARY KEY,
    ReportedBy INT NOT NULL REFERENCES dbo.Users(UserID),
    ReportedUserID INT NULL REFERENCES dbo.Users(UserID),
    JobID INT NULL REFERENCES dbo.Jobs(JobID),
    ComplaintType NVARCHAR(100) NOT NULL,
    Description NVARCHAR(3000) NOT NULL,
    ComplaintStatus NVARCHAR(30) NOT NULL CONSTRAINT DF_Complaints_Status DEFAULT 'Pending',
    ReviewedBy INT NULL REFERENCES dbo.Users(UserID),
    AdminRemarks NVARCHAR(1000) NULL,
    CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_Complaints_CreatedAt DEFAULT SYSUTCDATETIME(),
    ResolvedAt DATETIME2 NULL,
    CONSTRAINT CK_Complaints_Status CHECK (ComplaintStatus IN ('Pending', 'Under Review', 'Resolved', 'Dismissed'))
  );
END;

IF OBJECT_ID('dbo.Notifications', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.Notifications (
    NotificationID INT IDENTITY(1,1) PRIMARY KEY,
    UserID INT NOT NULL REFERENCES dbo.Users(UserID),
    NotificationTitle NVARCHAR(200) NOT NULL,
    NotificationMessage NVARCHAR(1000) NOT NULL,
    NotificationType NVARCHAR(50) NOT NULL,
    RelatedJobID INT NULL REFERENCES dbo.Jobs(JobID),
    IsRead BIT NOT NULL CONSTRAINT DF_Notifications_Read DEFAULT 0,
    CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_Notifications_CreatedAt DEFAULT SYSUTCDATETIME()
  );
END;

IF OBJECT_ID('dbo.PasswordResetTokens', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.PasswordResetTokens (
    ResetTokenID INT IDENTITY(1,1) PRIMARY KEY,
    UserID INT NOT NULL REFERENCES dbo.Users(UserID),
    TokenHash CHAR(64) NOT NULL UNIQUE,
    ExpiresAt DATETIME2 NOT NULL,
    UsedAt DATETIME2 NULL,
    CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_PasswordResetTokens_Created DEFAULT SYSUTCDATETIME()
  );
END;

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Jobs_Browse' AND object_id = OBJECT_ID('dbo.Jobs'))
  CREATE INDEX IX_Jobs_Browse ON dbo.Jobs(BarangayID, JobStatus, ApplicationDeadline);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Applications_Worker' AND object_id = OBJECT_ID('dbo.JobApplications'))
  CREATE INDEX IX_Applications_Worker ON dbo.JobApplications(WorkerID, ApplicationStatus);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Notifications_User' AND object_id = OBJECT_ID('dbo.Notifications'))
  CREATE INDEX IX_Notifications_User ON dbo.Notifications(UserID, IsRead, CreatedAt DESC);
