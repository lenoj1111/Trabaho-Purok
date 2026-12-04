INSERT INTO dbo.JobCategories (CategoryName, Description)
SELECT v.CategoryName, v.Description
FROM (VALUES
  (N'Household Help', N'Cleaning, organizing, and other household services.'),
  (N'Construction', N'Repairs, painting, masonry, and construction work.'),
  (N'Gardening', N'Garden maintenance, landscaping, and plant care.'),
  (N'Food Services', N'Cooking, food preparation, and catering assistance.'),
  (N'Transport', N'Delivery, errands, and local transportation services.'),
  (N'Childcare', N'Child minding and family support services.'),
  (N'Tutoring', N'Academic tutoring and learning support.'),
  (N'Other', N'Other short-term work and community services.')
) AS v(CategoryName, Description)
WHERE NOT EXISTS (
  SELECT 1 FROM dbo.JobCategories c WHERE c.CategoryName=v.CategoryName
);

INSERT INTO dbo.Skills (SkillName, Description)
SELECT v.SkillName, v.Description
FROM (VALUES
  (N'Cleaning', N'Home and workplace cleaning.'),
  (N'Cooking', N'Meal preparation and cooking.'),
  (N'Carpentry', N'Basic carpentry and furniture repair.'),
  (N'Painting', N'Interior and exterior painting.'),
  (N'Gardening', N'Plant care and garden maintenance.'),
  (N'Plumbing', N'Basic plumbing and fixture repairs.'),
  (N'Electrical Repair', N'Basic electrical repair work.'),
  (N'Childcare', N'Child supervision and care.'),
  (N'Tutoring', N'Academic tutoring.'),
  (N'Delivery', N'Local delivery and errands.'),
  (N'Car Washing', N'Vehicle washing and detailing.'),
  (N'Event Assistance', N'Event setup and service support.')
) AS v(SkillName, Description)
WHERE NOT EXISTS (
  SELECT 1 FROM dbo.Skills s WHERE s.SkillName=v.SkillName
);
