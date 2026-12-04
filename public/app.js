const token = localStorage.getItem('token');
if (!token) window.location.replace('/');

const main = document.getElementById('mainContent');
const navigation = document.getElementById('navigation');
const toast = document.getElementById('toast');
const modalBackdrop = document.getElementById('modalBackdrop');
const modalDialog = modalBackdrop.querySelector('.modal-dialog');
const modalTitle = document.getElementById('modalTitle');
const modalBody = document.getElementById('modalBody');
const modalClose = document.getElementById('modalClose');

let currentUser = null;
let currentView = null;
let currentJobId = null;
let unreadNotificationsCount = 0;
let myApplicationByJobId = new Map();

let employerJobFilter = 'All';
let workerAppFilter = 'All';
let staffVerifyFilter = 'Pending';
let staffComplaintFilter = 'All';
let staffUserQuery = {};
let complaintDraft = null;

const menus = {
  Worker: [
    ['overview', 'Dashboard'],
    ['jobs', 'Browse jobs'],
    ['recommendations', 'Recommended'],
    ['applications', 'My applications'],
    ['skills', 'Skills'],
    ['availability', 'Availability'],
    ['profile', 'My profile'],
    ['verification', 'Verification'],
    ['notifications', 'Notifications'],
    ['complaint', 'Report an issue']
  ],
  Employer: [
    ['my-jobs', 'Dashboard & postings'],
    ['post-job', 'Post a job'],
    ['workers', 'Find workers'],
    ['profile', 'My profile'],
    ['verification', 'Verification'],
    ['notifications', 'Notifications'],
    ['complaint', 'Report an issue']
  ],
  BarangayStaff: [
    ['dashboard', 'Monitoring dashboard'],
    ['verifications', 'Verification requests'],
    ['complaints', 'Complaints'],
    ['residents', 'Residents'],
    ['staff-team', 'Staff accounts'],
    ['notifications', 'Notifications'],
    ['profile', 'My profile']
  ]
};

const menuIcons = {
  overview: '▥',
  jobs: '⌂',
  recommendations: '✦',
  applications: '▤',
  skills: '◇',
  availability: '◷',
  profile: '○',
  verification: '✓',
  notifications: '◌',
  complaint: '!',
  'my-jobs': '▦',
  'post-job': '+',
  workers: '♙',
  dashboard: '▥',
  verifications: '✓',
  complaints: '!',
  residents: '♟',
  'staff-team': '♙'
};

const viewTitles = {
  overview: 'Worker overview & quick actions',
  jobs: 'Browse local barangay jobs',
  'job-detail': 'Job posting details',
  recommendations: 'Jobs matched to your skills',
  applications: 'Application tracking & active work',
  skills: 'Manage worker skills & services',
  availability: 'Availability status & schedule',
  profile: 'Account profile & reviews',
  verification: 'Barangay residency verification',
  notifications: 'Notification center',
  complaint: 'Report a concern or dispute',
  'my-jobs': 'Employer dashboard & job postings',
  'post-job': 'Create a new job posting',
  'edit-job': 'Edit open job posting',
  applicants: 'Review job applicants',
  workers: 'Find verified barangay workers',
  dashboard: 'Barangay employment monitoring',
  verifications: 'Resident verification queue',
  complaints: 'Complaint & dispute review',
  residents: 'Resident account management',
  'staff-team': 'Manage barangay staff'
};

const workDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
}

function money(value) {
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    maximumFractionDigits: 0
  }).format(Number(value || 0));
}

function displayDate(value) {
  if (!value) return '—';
  return new Date(value).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  });
}

function displayShortDate(value) {
  if (!value) return '—';
  const datePart = String(value).slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(datePart)) {
    return new Date(`${datePart}T00:00:00Z`).toLocaleDateString(undefined, {
      timeZone: 'UTC',
      weekday: 'short',
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
  }
  return new Date(value).toLocaleDateString();
}

function formatTime24to12(hhmm) {
  const match = String(hhmm || '').match(/^(\d{2}):(\d{2})/);
  if (!match) return String(hhmm || '—');
  const h = Number(match[1]);
  const m = match[2];
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  return `${h12}:${m} ${suffix}`;
}

function avatar(filename, name, large = false) {
  const sizeClass = large ? 'avatar-lg' : '';
  if (filename) {
    return `<img class="avatar ${sizeClass}" src="/api/profile-photos/${encodeURIComponent(filename)}" alt="${escapeHtml(name)} profile photo" loading="lazy">`;
  }
  const parts = String(name || 'TP').trim().split(/\s+/);
  const initials = ((parts[0] || '').charAt(0) + (parts[1] || '').charAt(0)).toUpperCase() || 'TP';
  return `<span class="avatar-fallback ${sizeClass}" aria-hidden="true">${escapeHtml(initials)}</span>`;
}

function verifiedBadge(isVerified, showUnverified = false) {
  if (isVerified) return '<span class="badge" title="Barangay Verified Resident">✓ Verified</span>';
  return showUnverified ? '<span class="badge badge-warn">Unverified</span>' : '';
}

function statusBadge(status) {
  const danger = ['Rejected', 'Cancelled', 'Expired', 'Suspended', 'Deactivated', 'Unavailable'];
  const warn = ['Pending', 'Assigned', 'In Progress', 'Under Review', 'Currently Working', 'Urgent'];
  const info = ['Scheduled'];
  const neutral = ['Withdrawn', 'Dismissed', 'Flexible'];
  let cls = '';
  if (danger.includes(status)) cls = 'badge-danger';
  else if (warn.includes(status)) cls = 'badge-warn';
  else if (info.includes(status)) cls = 'badge-info';
  else if (neutral.includes(status)) cls = 'badge-neutral';
  return `<span class="badge ${cls}">${escapeHtml(status)}</span>`;
}

function notifyUser(message) {
  toast.textContent = message;
  toast.classList.add('visible');
  window.clearTimeout(notifyUser._timer);
  notifyUser._timer = window.setTimeout(() => toast.classList.remove('visible'), 3400);
}

async function api(url, options = {}) {
  const headers = new Headers(options.headers || {});
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (options.body && !(options.body instanceof FormData)) headers.set('Content-Type', 'application/json');
  const response = await fetch(url, { ...options, headers });
  let data = {};
  try { data = await response.json(); } catch (_) {}
  if (!response.ok) throw new Error(data.message || `Request failed (${response.status}).`);
  return data;
}

function heading(title, description = '', rightHtml = '') {
  return `<div class="page-heading">
    <div><h1>${escapeHtml(title)}</h1>${description ? `<p class="subheading">${escapeHtml(description)}</p>` : ''}</div>
    ${rightHtml ? `<div>${rightHtml}</div>` : ''}
  </div>`;
}

function empty(message) {
  return `<div class="empty">${escapeHtml(message)}</div>`;
}

/* Modal helpers */
function openModal(title, bodyHtml, wide = false) {
  modalTitle.textContent = title;
  modalBody.innerHTML = bodyHtml;
  modalDialog.classList.toggle('modal-wide', wide);
  modalBackdrop.classList.remove('hidden');
}

function closeModal() {
  modalBackdrop.classList.add('hidden');
  modalBody.innerHTML = '';
}

modalClose.addEventListener('click', closeModal);
modalBackdrop.addEventListener('click', event => {
  if (event.target === modalBackdrop) closeModal();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !modalBackdrop.classList.contains('hidden')) closeModal();
});

function confirmModal({ title, message, confirmLabel = 'Confirm', danger = false }) {
  return new Promise(resolve => {
    openModal(title, `<p>${escapeHtml(message)}</p>
      <div class="modal-actions">
        <button class="button button-outline" type="button" data-modal-cancel>Cancel</button>
        <button class="button ${danger ? 'button-danger' : ''}" type="button" data-modal-ok>${escapeHtml(confirmLabel)}</button>
      </div>`);
    modalBody.querySelector('[data-modal-cancel]').addEventListener('click', () => { closeModal(); resolve(false); });
    modalBody.querySelector('[data-modal-ok]').addEventListener('click', () => { closeModal(); resolve(true); });
  });
}

/* Chrome & Notification sync */
function syncChrome() {
  if (!currentUser) return;
  const fullName = `${currentUser.FirstName} ${currentUser.LastName}`.trim();
  const roleLabel = currentUser.Role === 'BarangayStaff' ? 'Barangay staff' : currentUser.Role;
  document.getElementById('accountName').textContent = `${fullName} · ${roleLabel}`;
  document.getElementById('sidebarName').textContent = fullName;
  document.getElementById('sidebarRole').textContent = roleLabel;

  const avatarEl = document.getElementById('sidebarInitials');
  if (currentUser.ProfilePicture) {
    avatarEl.innerHTML = `<img src="/api/profile-photos/${encodeURIComponent(currentUser.ProfilePicture)}" alt="${escapeHtml(fullName)}">`;
  } else {
    avatarEl.textContent = `${currentUser.FirstName.charAt(0)}${currentUser.LastName.charAt(0)}`.toUpperCase();
  }

  const sidebarBadge = document.getElementById('sidebarVerifyBadge');
  const topVerifyPill = document.getElementById('accountVerifyPill');
  const topVerifyText = document.getElementById('accountVerifyText');
  if (currentUser.Role === 'BarangayStaff') {
    sidebarBadge.classList.add('hidden');
    topVerifyPill.classList.remove('is-unverified');
    topVerifyText.textContent = 'Staff account';
  } else {
    sidebarBadge.classList.remove('hidden');
    if (currentUser.IsVerified) {
      sidebarBadge.textContent = '✓ Verified';
      sidebarBadge.classList.remove('verify-pill-muted');
      topVerifyPill.classList.remove('is-unverified');
      topVerifyText.textContent = 'Verified resident';
    } else {
      sidebarBadge.textContent = 'Unverified';
      sidebarBadge.classList.add('verify-pill-muted');
      topVerifyPill.classList.add('is-unverified');
      topVerifyText.textContent = 'Verification required';
    }
  }

  const bellCount = document.getElementById('bellCount');
  if (unreadNotificationsCount > 0) {
    bellCount.textContent = unreadNotificationsCount > 99 ? '99+' : String(unreadNotificationsCount);
    bellCount.classList.remove('hidden');
  } else {
    bellCount.classList.add('hidden');
  }
}

async function refreshUserAndCounts() {
  try {
    const [{ user }, notifData] = await Promise.all([
      api('/api/me'),
      api('/api/notifications').catch(() => ({ notifications: [] }))
    ]);
    currentUser = user;
    unreadNotificationsCount = (notifData.notifications || []).filter(n => !n.IsRead).length;
    syncChrome();
    drawNavigation(currentView);
  } catch (_) {}
}

function menuForUser() {
  return menus[currentUser.Role] || [];
}

function drawNavigation(active) {
  navigation.innerHTML = `<div class="nav-list">${menuForUser().map(([key, label]) => {
    const badgeHtml = key === 'notifications' && unreadNotificationsCount > 0
      ? `<span class="nav-count">${unreadNotificationsCount > 99 ? '99+' : unreadNotificationsCount}</span>`
      : '';
    return `<button class="nav-button ${active === key ? 'active' : ''}" data-view="${key}" type="button" ${active === key ? 'aria-current="page"' : ''}>
      <span class="nav-icon" aria-hidden="true">${menuIcons[key] || '•'}</span>
      <span class="nav-label">${escapeHtml(label)}</span>
      ${badgeHtml}
    </button>`;
  }).join('')}</div>`;
}

async function renderVerificationBanner() {
  if (!currentUser || currentUser.Role === 'BarangayStaff' || currentUser.IsVerified) return '';
  let verification = null;
  try {
    const res = await api('/api/verification/mine');
    verification = res.verification;
  } catch (_) {}
  if (verification && verification.VerificationStatus === 'Pending') {
    return `<div class="verify-banner is-pending">
      <div class="verify-banner-copy">
        <strong>Verification under review</strong>
        <p>Your barangay verification (${escapeHtml(verification.IDType)}) was submitted on ${escapeHtml(displayShortDate(verification.SubmittedAt))}. Job posting and application features unlock once staff approves it.</p>
      </div>
      <button class="button button-outline button-small" data-view="verification" type="button">Check status</button>
    </div>`;
  }
  if (verification && verification.VerificationStatus === 'Rejected') {
    return `<div class="verify-banner is-rejected">
      <div class="verify-banner-copy">
        <strong>Verification needs resubmission</strong>
        <p>Your last submission was rejected${verification.ReviewRemarks ? `: "${escapeHtml(verification.ReviewRemarks)}"` : '.'} Submit updated ID and residency documents to unlock all features.</p>
      </div>
      <button class="button button-danger button-small" data-view="verification" type="button">Resubmit documents</button>
    </div>`;
  }
  return `<div class="verify-banner">
    <div class="verify-banner-copy">
      <strong>Verify your barangay residency to unlock job features</strong>
      <p>Only verified residents can ${currentUser.Role === 'Employer' ? 'post jobs and browse verified workers' : 'apply to jobs and receive personalized matches'}.</p>
    </div>
    <button class="button button-amber button-small" data-view="verification" type="button">Verify now →</button>
  </div>`;
}

function unverifiedGateCard(featureName) {
  return `<section class="dash-panel">
    <div class="verify-banner" style="margin-bottom:0">
      <div class="verify-banner-copy">
        <strong>Barangay verification required for ${escapeHtml(featureName)}</strong>
        <p>Submit a valid ID and proof of residency in the Verification tab. Once Barangay Staff approves your account, this feature unlocks immediately.</p>
      </div>
      <button class="button button-amber" data-view="verification" type="button">Go to verification →</button>
    </div>
  </section>`;
}

async function render(view) {
  if (!view) {
    view = currentUser.Role === 'Worker' ? 'overview' : currentUser.Role === 'Employer' ? 'my-jobs' : 'dashboard';
  }
  currentView = view;
  drawNavigation(view);
  const ctxEl = document.getElementById('topbarContext');
  if (ctxEl) ctxEl.textContent = viewTitles[view] || 'Barangay community workspace';
  main.innerHTML = '<div class="loading">Loading…</div>';
  try {
    const renderers = {
      overview: renderWorkerOverview,
      jobs: renderJobs,
      'job-detail': renderJobDetail,
      recommendations: renderRecommendations,
      applications: renderApplications,
      skills: renderSkills,
      availability: renderAvailability,
      profile: renderProfile,
      verification: renderVerification,
      notifications: renderNotifications,
      complaint: renderComplaint,
      'my-jobs': renderEmployerJobs,
      'post-job': renderPostJob,
      'edit-job': renderEditJob,
      applicants: renderApplicants,
      workers: renderWorkers,
      dashboard: renderDashboard,
      verifications: renderVerifications,
      complaints: renderComplaints,
      residents: renderResidents,
      'staff-team': renderStaffTeam
    };
    await (renderers[view] || (currentUser.Role === 'Employer' ? renderEmployerJobs : currentUser.Role === 'BarangayStaff' ? renderDashboard : renderWorkerOverview))();
  } catch (error) {
    main.innerHTML = `${heading('Unable to load view')}<div class="notice">${escapeHtml(error.message)}</div>`;
  }
}

/* ==================== WORKER OVERVIEW DASHBOARD ==================== */
async function renderWorkerOverview() {
  const [{ user }, appData, skillData, availData, verifyBanner] = await Promise.all([
    api('/api/me'),
    api('/api/applications/mine'),
    api('/api/worker/skills'),
    api('/api/worker/availability'),
    renderVerificationBanner()
  ]);
  currentUser = user;
  syncChrome();

  const apps = appData.applications || [];
  myApplicationByJobId = new Map(apps.map(a => [a.JobID, a]));

  let recData = { recommendations: [], availabilityStatus: user.AvailabilityStatus };
  if (user.IsVerified) {
    recData = await api('/api/recommendations').catch(() => ({ recommendations: [], availabilityStatus: user.AvailabilityStatus }));
  }

  const activeApps = apps.filter(a => ['Pending', 'Accepted'].includes(a.ApplicationStatus) && !['Completed', 'Cancelled', 'Expired'].includes(a.JobStatus));
  const ongoingWork = apps.filter(a => a.ApplicationStatus === 'Accepted' && ['Assigned', 'In Progress'].includes(a.JobStatus));
  const completionPct = Number(user.ProfileCompletion || 0);
  const availStatus = user.AvailabilityStatus || 'Available';

  const checklist = [
    { label: 'Profile photo', done: Boolean(user.ProfilePicture) },
    { label: 'Biography', done: Boolean(user.Biography && user.Biography.trim()) },
    { label: 'Experience years', done: Number(user.ExperienceYears || 0) > 0 },
    { label: 'Daily or hourly rate', done: user.ExpectedDailyRate != null || user.ExpectedHourlyRate != null },
    { label: 'At least 1 skill', done: (skillData.skills || []).length > 0 },
    { label: 'Upcoming availability', done: (availData.availability || []).some(a => a.IsAvailable) }
  ];

  main.innerHTML = `${verifyBanner}
    <section class="welcome-panel">
      <div>
        <p class="welcome-kicker">WORKER DASHBOARD</p>
        <h2>Good to see you, ${escapeHtml(user.FirstName)}.</h2>
        <p>Manage your availability, track active gigs, and discover nearby jobs tailored to your skills.</p>
      </div>
      <div class="welcome-actions">
        <button class="button button-light" data-view="jobs" type="button">Browse open jobs →</button>
        <button class="button button-ghost" data-view="availability" type="button">Status: ${escapeHtml(availStatus)}</button>
      </div>
    </section>

    <div class="stat-grid">
      <article class="stat-card stat-card-primary">
        <div class="stat-card-top"><p>Profile completion</p><span class="stat-card-icon">○</span></div>
        <strong>${completionPct}%</strong>
        <div class="progress-track" style="margin-top:8px"><div class="progress-fill" style="width:${completionPct}%"></div></div>
      </article>
      <article class="stat-card">
        <div class="stat-card-top"><p>Active applications</p><span class="stat-card-icon">▤</span></div>
        <strong>${activeApps.length}</strong>
        <span class="stat-sub">${ongoingWork.length} currently hired</span>
      </article>
      <article class="stat-card">
        <div class="stat-card-top"><p>Completed jobs</p><span class="stat-card-icon">✓</span></div>
        <strong>${Number(user.CompletedJobs || 0)}</strong>
        <span class="stat-sub">Confirmed by employers</span>
      </article>
      <article class="stat-card stat-card-amber">
        <div class="stat-card-top"><p>Average rating</p><span class="stat-card-icon">★</span></div>
        <strong>${Number(user.AverageRating || 0) > 0 ? `${Number(user.AverageRating).toFixed(1)} ★` : 'New'}</strong>
        <span class="stat-sub">From local employers</span>
      </article>
    </div>

    <div class="dash-grid">
      <section class="dash-panel col-span-7">
        <div class="panel-head">
          <div>
            <h2>Recommended for you</h2>
            <p>Open barangay jobs prioritized by your skills and purok</p>
          </div>
          <button class="button button-outline button-small" data-view="recommendations" type="button">View all</button>
        </div>
        ${!user.IsVerified
          ? unverifiedGateCard('job recommendations')
          : availStatus !== 'Available'
            ? `<div class="notice" style="margin-bottom:0">Your status is currently <strong>${escapeHtml(availStatus)}</strong>. Switch to Available to see personalized matches.
                <div style="margin-top:10px"><button class="button button-small" data-action="quick-availability" data-status="Available" type="button">Set status to Available</button></div>
              </div>`
            : recData.recommendations.length
              ? `<div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(min(100%,260px),1fr))">${recData.recommendations.slice(0, 4).map(job => jobCard(job, true)).join('')}</div>`
              : empty('No matching open jobs right now. Add more skills or browse all open jobs.')}
      </section>

      <div class="col-span-5" style="display:grid;gap:18px;align-content:start">
        <section class="dash-panel">
          <div class="panel-head">
            <div>
              <h2>Quick availability</h2>
              <p>Let employers know when you can take work</p>
            </div>
            <button class="button button-outline button-small" data-view="availability" type="button">Schedule</button>
          </div>
          <div class="segmented-control">
            ${['Available', 'Currently Working', 'Unavailable'].map(st => `<button class="seg-btn ${availStatus === st ? 'active' : ''}" data-action="quick-availability" data-status="${st}" type="button">${st}</button>`).join('')}
          </div>
        </section>

        <section class="dash-panel">
          <div class="panel-head">
            <div>
              <h2>Active & recent applications</h2>
              <p>Quick actions on your ongoing work</p>
            </div>
            <button class="button button-outline button-small" data-view="applications" type="button">See all</button>
          </div>
          ${apps.length
            ? `<div style="display:grid;gap:10px">${apps.slice(0, 4).map(a => `<div class="card" style="padding:13px">
                <div class="card-head" style="margin-bottom:6px">
                  <div class="card-head-title">
                    <h3 style="font-size:14px">${escapeHtml(a.JobTitle)}</h3>
                    <span class="muted">${escapeHtml(a.Purok)} · ${money(a.Budget)}</span>
                  </div>
                  ${statusBadge(a.ApplicationStatus === 'Accepted' ? a.JobStatus : a.ApplicationStatus)}
                </div>
                <div class="card-actions" style="padding-top:8px">
                  ${a.ApplicationStatus === 'Accepted' && a.JobStatus === 'Assigned' ? `<button class="button button-small" data-action="start-job" data-id="${a.JobID}">Start work</button>` : ''}
                  ${a.ApplicationStatus === 'Accepted' && a.JobStatus === 'In Progress' && !a.WorkerCompletedAt ? `<button class="button button-small" data-action="complete-job" data-id="${a.JobID}">Mark complete</button>` : ''}
                  ${a.ApplicationStatus === 'Accepted' && a.JobStatus === 'In Progress' && a.WorkerCompletedAt ? '<span class="badge badge-info">Awaiting confirmation</span>' : ''}
                  ${a.ApplicationStatus === 'Accepted' && ['Assigned', 'In Progress', 'Completed'].includes(a.JobStatus) ? `<button class="button button-outline button-small" data-action="contact" data-id="${a.JobID}">Contact</button>` : ''}
                  <button class="button button-outline button-small" data-action="timeline" data-id="${a.JobID}">History</button>
                </div>
              </div>`).join('')}</div>`
            : empty('You have not applied to any jobs yet.')}
        </section>

        <section class="dash-panel">
          <div class="panel-head">
            <div><h2>Profile checklist</h2><p>${completionPct}% complete</p></div>
            <button class="button button-outline button-small" data-view="profile" type="button">Edit profile</button>
          </div>
          <div class="profile-checklist">
            ${checklist.map(item => `<span class="checklist-item ${item.done ? 'done' : ''}">${item.done ? '✓' : '○'} ${escapeHtml(item.label)}</span>`).join('')}
          </div>
        </section>
      </div>
    </div>`;
}

/* ==================== BROWSE JOBS & RECOMMENDATIONS ==================== */
async function renderJobs(query = '') {
  const params = new URLSearchParams(query);
  const requests = [
    api(`/api/jobs${params.toString() ? `?${params}` : ''}`),
    api('/api/categories'),
    renderVerificationBanner()
  ];
  if (currentUser.Role === 'Worker') {
    requests.push(api('/api/applications/mine').catch(() => ({ applications: [] })));
  }
  const [data, categoryData, verifyBanner, appData] = await Promise.all(requests);
  if (appData) {
    myApplicationByJobId = new Map((appData.applications || []).map(a => [a.JobID, a]));
  }

  main.innerHTML = `${verifyBanner}
    ${heading('Browse local jobs', 'Search open opportunities posted by verified residents in your barangay.')}
    <form class="filter-row" data-form="job-search">
      <div class="field"><label for="jobSearch">Keywords</label><input id="jobSearch" name="q" value="${escapeHtml(params.get('q') || '')}" placeholder="e.g. gardening, repair"></div>
      <div class="field"><label for="jobCategory">Category</label><select id="jobCategory" name="categoryId"><option value="">All categories</option>${categoryData.categories.map(category => `<option value="${category.CategoryID}" ${String(category.CategoryID) === params.get('categoryId') ? 'selected' : ''}>${escapeHtml(category.CategoryName)}</option>`).join('')}</select></div>
      <div class="field"><label for="jobPurok">Purok</label><input id="jobPurok" name="purok" value="${escapeHtml(params.get('purok') || '')}" placeholder="e.g. Purok 3"></div>
      <div class="field"><label for="minBudget">Min budget</label><input id="minBudget" name="minBudget" type="number" min="0" value="${escapeHtml(params.get('minBudget') || '')}"></div>
      <div class="field"><label for="maxBudget">Max budget</label><input id="maxBudget" name="maxBudget" type="number" min="0" value="${escapeHtml(params.get('maxBudget') || '')}"></div>
      <div class="field"><label for="jobUrgency">Urgency</label><select id="jobUrgency" name="urgency"><option value="">Any</option>${['Urgent', 'Scheduled', 'Flexible'].map(value => `<option ${params.get('urgency') === value ? 'selected' : ''}>${value}</option>`).join('')}</select></div>
      <button class="button" type="submit">Search</button>
      ${query ? '<button class="button button-outline" type="button" data-action="clear-job-search">Reset</button>' : ''}
    </form>
    ${data.jobs.length ? `<div class="grid">${data.jobs.map(job => jobCard(job, false)).join('')}</div>` : empty('No open jobs match these filters.')}`;
}

function jobCard(job, showMatchCount = false) {
  const existingApp = currentUser.Role === 'Worker' ? myApplicationByJobId.get(job.JobID) : null;
  const employerName = `${job.EmployerFirstName || ''} ${job.EmployerLastName || ''}`.trim();
  const canApply = currentUser.Role === 'Worker' && !existingApp;
  return `<article class="card">
    <div class="card-head">
      ${avatar(job.EmployerProfilePicture, employerName || 'Employer')}
      <div class="card-head-title">
        <h3>${escapeHtml(job.JobTitle)}</h3>
        <div class="card-badges">
          <span class="badge badge-neutral">${escapeHtml(job.CategoryName)}</span>
          ${statusBadge(job.Urgency)}
          ${showMatchCount && Number(job.MatchingSkills || 0) > 0 ? `<span class="chip chip-match">✦ ${job.MatchingSkills} matching skill${Number(job.MatchingSkills) > 1 ? 's' : ''}</span>` : ''}
          ${Number(job.AttachmentCount || 0) > 0 ? `<span class="badge badge-neutral">📷 ${job.AttachmentCount}</span>` : ''}
        </div>
      </div>
    </div>
    <p>${escapeHtml((job.JobDescription || '').slice(0, 155))}${job.JobDescription && job.JobDescription.length > 155 ? '…' : ''}</p>
    <div class="card-meta-row">
      <span><strong>${money(job.Budget)}</strong></span>
      <span>📍 ${escapeHtml(job.Purok)}</span>
      <span>◷ ${escapeHtml(job.WorkSchedule || 'Flexible')}</span>
    </div>
    <p class="muted">Employer: ${escapeHtml(employerName)} ${verifiedBadge(job.EmployerVerified)} ${Number(job.EmployerAverageRating || 0) > 0 ? `· ${Number(job.EmployerAverageRating).toFixed(1)} ★` : ''}</p>
    <p class="muted">Apply by ${escapeHtml(displayDate(job.ApplicationDeadline))}${job.ApplicantCount != null ? ` · ${job.ApplicantCount} pending` : ''}</p>
    <div class="card-actions">
      <button class="button button-outline button-small" data-action="job-detail" data-id="${job.JobID}">Details</button>
      ${existingApp
        ? `<span class="badge badge-info">Applied · ${escapeHtml(existingApp.ApplicationStatus)}</span>`
        : canApply
          ? `<button class="button button-small" data-action="apply" data-id="${job.JobID}" data-title="${escapeHtml(job.JobTitle)}">Apply</button>`
          : ''}
    </div>
  </article>`;
}

async function renderJobDetail(jobId = new URLSearchParams(location.search).get('jobId')) {
  if (!jobId) return renderJobs();
  const [{ job }] = await Promise.all([api(`/api/jobs/${encodeURIComponent(jobId)}`)]);
  const existingApp = currentUser.Role === 'Worker' ? myApplicationByJobId.get(job.JobID) : null;
  const employerName = `${job.EmployerFirstName || ''} ${job.EmployerLastName || ''}`.trim();

  main.innerHTML = `${heading(job.JobTitle, `${job.CategoryName} · ${job.Purok}`,
    `<button class="button button-outline button-small" data-view="${currentUser.Role === 'Employer' ? 'my-jobs' : 'jobs'}" type="button">← Back</button>`)}
    <article class="form-card">
      <div class="card-badges" style="margin-bottom:14px">
        ${statusBadge(job.Urgency)}
        ${statusBadge(job.JobStatus)}
        ${verifiedBadge(job.EmployerVerified)}
      </div>
      <p style="font-size:14px;color:var(--ink);white-space:pre-line">${escapeHtml(job.JobDescription)}</p>
      <div class="card-meta-row" style="margin:18px 0">
        <span><strong>${money(job.Budget)}</strong> budget</span>
        <span>📍 ${escapeHtml(job.Purok)} · ${escapeHtml(job.SpecificLocation)}</span>
        <span>◷ ${escapeHtml(job.WorkSchedule)}</span>
        <span>⏰ Apply by ${escapeHtml(displayDate(job.ApplicationDeadline))}</span>
      </div>
      <div style="display:flex;align-items:center;gap:12px;margin:14px 0">
        ${avatar(job.EmployerProfilePicture, employerName)}
        <div>
          <strong>${escapeHtml(employerName)}</strong> ${verifiedBadge(job.EmployerVerified)}
          <div class="muted">${job.BusinessName ? `${escapeHtml(job.BusinessName)} · ` : ''}${job.EmployerType ? `${escapeHtml(job.EmployerType)} · ` : ''}${Number(job.EmployerAverageRating || 0) > 0 ? `${Number(job.EmployerAverageRating).toFixed(1)} ★ (${job.EmployerReviewCount} reviews)` : 'No employer reviews yet'}</div>
        </div>
      </div>
      ${job.attachments && job.attachments.length ? `<div style="margin-top:16px">
        <strong style="font-size:12px;color:var(--ink-soft)">Job photos (${job.attachments.length})</strong>
        <div class="attachment-grid">${job.attachments.map(file => `<a class="attachment-thumb" href="${escapeHtml(file.url)}" target="_blank" rel="noopener"><img src="${escapeHtml(file.url)}" alt="Job attachment" loading="lazy"></a>`).join('')}</div>
      </div>` : ''}
      <div class="card-actions" style="margin-top:20px">
        ${currentUser.Role === 'Worker' && job.JobStatus === 'Open' && !existingApp
          ? `<button class="button" data-action="apply" data-id="${job.JobID}" data-title="${escapeHtml(job.JobTitle)}">Apply to this job</button>`
          : existingApp ? `<span class="badge badge-info">Applied · ${escapeHtml(existingApp.ApplicationStatus)}</span>` : ''}
        ${job.EmployerID ? `<button class="button button-outline button-small" data-action="reviews" data-id="${job.EmployerID}" data-name="${escapeHtml(employerName)}">Employer reviews</button>` : ''}
        <button class="button button-outline button-small" data-action="timeline" data-id="${job.JobID}">Status history</button>
        ${job.EmployerID !== currentUser.UserID ? `<button class="button button-outline button-small" data-action="prefill-complaint" data-job-id="${job.JobID}" data-user-id="${job.EmployerID || ''}" data-type="Suspicious job posting">Report job</button>` : ''}
      </div>
    </article>`;
}

async function renderRecommendations() {
  const verifyBanner = await renderVerificationBanner();
  if (!currentUser.IsVerified) {
    main.innerHTML = `${verifyBanner}${heading('Recommended for you', 'Open jobs matched to your skills, purok, and availability.')}${unverifiedGateCard('job recommendations')}`;
    return;
  }
  const [{ recommendations, availabilityStatus }, appData] = await Promise.all([
    api('/api/recommendations'),
    api('/api/applications/mine').catch(() => ({ applications: [] }))
  ]);
  myApplicationByJobId = new Map((appData.applications || []).map(a => [a.JobID, a]));

  main.innerHTML = `${heading('Recommended for you', 'Open jobs prioritized by your skills, community location, and availability.')}
    ${availabilityStatus !== 'Available'
      ? `<div class="notice">Your availability status is currently <strong>${escapeHtml(availabilityStatus)}</strong>. Job recommendations are shown when you are marked Available.
          <div style="margin-top:10px"><button class="button button-small" data-action="quick-availability" data-status="Available" type="button">Switch to Available</button></div>
        </div>`
      : recommendations.length
        ? `<div class="grid">${recommendations.map(job => jobCard(job, true)).join('')}</div>`
        : empty('No matching open jobs right now. Add skills to your profile or browse all open jobs.')}`;
}

/* ==================== WORKER APPLICATIONS, SKILLS, AVAILABILITY ==================== */
async function renderApplications() {
  const { applications } = await api('/api/applications/mine');
  myApplicationByJobId = new Map((applications || []).map(a => [a.JobID, a]));
  const tabs = ['All', 'Pending', 'Accepted', 'Rejected', 'Withdrawn'];
  const filtered = workerAppFilter === 'All'
    ? applications
    : applications.filter(a => a.ApplicationStatus === workerAppFilter);

  main.innerHTML = `${heading('My applications', 'Track decisions, work progress, agreed terms, and employer reviews.')}
    <div class="tab-bar">
      ${tabs.map(tab => {
        const count = tab === 'All' ? applications.length : applications.filter(a => a.ApplicationStatus === tab).length;
        return `<button class="tab-pill ${workerAppFilter === tab ? 'active' : ''}" data-action="filter-worker-apps" data-filter="${tab}" type="button">${tab} (${count})</button>`;
      }).join('')}
    </div>
    ${filtered.length ? `<div class="grid">${filtered.map(app => {
      const employerName = `${app.EmployerFirstName} ${app.EmployerLastName}`;
      const isHired = app.ApplicationStatus === 'Accepted';
      const activeWork = isHired && ['Assigned', 'In Progress'].includes(app.JobStatus);
      return `<article class="card">
        <div class="card-head">
          <div class="card-head-title">
            <h3>${escapeHtml(app.JobTitle)}</h3>
            <div class="card-badges">
              ${app.CategoryName ? `<span class="badge badge-neutral">${escapeHtml(app.CategoryName)}</span>` : ''}
              ${statusBadge(app.ApplicationStatus)}
              ${statusBadge(app.JobStatus)}
            </div>
          </div>
        </div>
        <div class="card-meta-row">
          <span><strong>${money(app.Budget)}</strong></span>
          <span>📍 ${escapeHtml(app.Purok)}</span>
          ${app.WorkSchedule ? `<span>◷ ${escapeHtml(app.WorkSchedule)}</span>` : ''}
        </div>
        <p><strong>Employer:</strong> ${escapeHtml(employerName)}</p>
        ${app.ApplicationMessage ? `<p><strong>Your message:</strong> "${escapeHtml(app.ApplicationMessage)}"</p>` : ''}
        <p class="muted">Applied ${escapeHtml(displayDate(app.AppliedAt))}</p>
        ${isHired && app.JobStatus === 'In Progress' && app.WorkerCompletedAt
          ? '<div class="alert-strip is-info">✓ You marked this job complete. Waiting for employer confirmation.</div>'
          : ''}
        <div class="card-actions">
          <button class="button button-outline button-small" data-action="job-detail" data-id="${app.JobID}">Details</button>
          <button class="button button-outline button-small" data-action="timeline" data-id="${app.JobID}">Timeline</button>
          ${isHired && app.JobStatus === 'Assigned' ? `<button class="button button-small" data-action="start-job" data-id="${app.JobID}">Start work</button>` : ''}
          ${isHired && app.JobStatus === 'In Progress' && !app.WorkerCompletedAt ? `<button class="button button-small" data-action="complete-job" data-id="${app.JobID}">Mark complete</button>` : ''}
          ${isHired && ['Assigned', 'In Progress', 'Completed'].includes(app.JobStatus) ? `<button class="button button-outline button-small" data-action="contact" data-id="${app.JobID}">Contact employer</button>` : ''}
          ${isHired && app.JobStatus === 'Completed' && !app.HasReviewed ? `<button class="button button-amber button-small" data-action="review" data-id="${app.JobID}">Rate employer</button>` : ''}
          ${isHired && app.JobStatus === 'Completed' && app.HasReviewed ? '<span class="badge">✓ Reviewed</span>' : ''}
          ${activeWork ? `<button class="button button-outline button-small" data-action="prefill-complaint" data-job-id="${app.JobID}" data-user-id="${app.EmployerID}" data-type="Incomplete work">Dispute / Report</button>` : ''}
          ${app.ApplicationStatus === 'Pending' ? `<button class="button button-outline button-small" data-action="withdraw" data-id="${app.ApplicationID}">Withdraw</button>` : ''}
        </div>
      </article>`;
    }).join('')}</div>` : empty('No applications in this status.')}`;
}

async function renderSkills() {
  const [{ skills: allSkills }, { skills: currentSkills }] = await Promise.all([
    api('/api/skills'),
    api('/api/worker/skills')
  ]);
  const selected = new Set(currentSkills.map(skill => skill.SkillID));
  main.innerHTML = `${heading('Skills and services', `Select the services you offer (${selected.size} currently selected).`)}
    <form class="form-card" data-form="skills">
      <div class="check-list">${allSkills.map(skill => `<label><input type="checkbox" name="skillIds" value="${skill.SkillID}" ${selected.has(skill.SkillID) ? 'checked' : ''}> <span>${escapeHtml(skill.SkillName)}</span></label>`).join('')}</div>
      <button class="button" type="submit">Save skills</button>
    </form>`;
}

async function renderAvailability() {
  const [{ availability }, { user }] = await Promise.all([
    api('/api/worker/availability'),
    api('/api/me')
  ]);
  currentUser = user;
  const availStatus = user.AvailabilityStatus || 'Available';
  const todayStr = new Date().toISOString().slice(0, 10);

  main.innerHTML = `${heading('Availability', 'Update your current work status and upcoming available time slots.')}
    <section class="dash-panel" style="max-width:860px;margin-bottom:20px">
      <div class="panel-head" style="margin-bottom:10px">
        <div>
          <h2>Current availability status</h2>
          <p>Employers can filter verified workers by this status, and recommendations require Available status.</p>
        </div>
        ${statusBadge(availStatus)}
      </div>
      <div class="segmented-control">
        ${['Available', 'Currently Working', 'Unavailable'].map(st => `<button class="seg-btn ${availStatus === st ? 'active' : ''}" data-action="quick-availability" data-status="${st}" type="button">${st}</button>`).join('')}
      </div>
    </section>

    <form class="form-card" data-form="availability">
      <h2 style="margin-bottom:14px">Add available schedule slot</h2>
      <div class="form-grid">
        <div class="field"><label>Date</label><input name="availableDate" type="date" min="${todayStr}" required></div>
        <div class="field"><label>Start time</label><input name="startTime" type="time" value="08:00" required></div>
        <div class="field"><label>End time</label><input name="endTime" type="time" value="17:00" required></div>
        <div class="field" style="align-content:center"><label style="display:flex;align-items:center;gap:8px;margin-top:16px"><input name="isAvailable" type="checkbox" checked> Mark slot as available</label></div>
      </div>
      <button class="button" type="submit">Add availability</button>
    </form>

    <div class="section-heading"><h2>Upcoming schedule</h2><span class="muted">${availability.length} slot${availability.length === 1 ? '' : 's'}</span></div>
    ${availability.length ? `<div class="grid">${availability.map(item => `<article class="card">
      <div class="card-head">
        <div class="card-head-title">
          <h3>${escapeHtml(displayShortDate(item.AvailableDate))}</h3>
          <p style="margin:4px 0 0;color:var(--ink-soft);font-weight:600">${escapeHtml(formatTime24to12(item.StartTime))} – ${escapeHtml(formatTime24to12(item.EndTime))}</p>
        </div>
        ${statusBadge(item.IsAvailable ? 'Available' : 'Unavailable')}
      </div>
      <div class="card-actions">
        <button class="button button-outline button-small" data-action="delete-availability" data-id="${item.AvailabilityID}">Remove slot</button>
      </div>
    </article>`).join('')}</div>` : empty('No upcoming availability slots added yet.')}`;
}

/* ==================== PROFILE & REVIEWS ==================== */
async function renderProfile() {
  const [{ user }, reviewData] = await Promise.all([
    api('/api/me'),
    api(`/api/users/${currentUser.UserID}/reviews`).catch(() => ({ reviews: [], averageRating: 0, reviewCount: 0 }))
  ]);
  currentUser = user;
  syncChrome();

  const worker = user.Role === 'Worker';
  const staff = user.Role === 'BarangayStaff';
  const fullName = `${user.FirstName} ${user.LastName}`.trim();
  const reviews = reviewData.reviews || [];
  const ratingText = Number(user.AverageRating || reviewData.averageRating || 0) > 0
    ? `${Number(user.AverageRating || reviewData.averageRating).toFixed(1)} ★ (${reviewData.reviewCount} reviews)`
    : 'No ratings yet';

  main.innerHTML = `${heading('My profile', 'Keep your personal details, photo, and service information up to date.')}
    <section class="profile-hero">
      <div class="profile-hero-left">
        ${avatar(user.ProfilePicture, fullName, true)}
        <div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <h2 style="margin:0">${escapeHtml(fullName)}</h2>
            ${staff ? '<span class="badge badge-info">Barangay Staff</span>' : verifiedBadge(user.IsVerified, true)}
            ${worker ? statusBadge(user.AvailabilityStatus || 'Available') : ''}
          </div>
          <p class="muted" style="margin:4px 0 0">${escapeHtml(user.Email)}${user.ContactNumber ? ` · ${escapeHtml(user.ContactNumber)}` : ''}</p>
          ${!staff ? `<p class="muted" style="margin:4px 0 0">${ratingText}${worker ? ` · ${Number(user.CompletedJobs || 0)} completed jobs` : ''}</p>` : ''}
        </div>
      </div>
      ${worker ? `<div style="min-width:220px;flex:0 1 260px">
        <div style="display:flex;justify-content:space-between;font-size:12px;font-weight:700;margin-bottom:6px">
          <span>Profile completion</span>
          <span>${Number(user.ProfileCompletion || 0)}%</span>
        </div>
        <div class="progress-track"><div class="progress-fill" style="width:${Number(user.ProfileCompletion || 0)}%"></div></div>
      </div>` : ''}
    </section>

    <form class="form-card" data-form="profile">
      <div class="form-grid">
        <div class="field"><label>First name</label><input name="firstName" required value="${escapeHtml(user.FirstName)}"></div>
        <div class="field"><label>Middle name</label><input name="middleName" value="${escapeHtml(user.MiddleName || '')}"></div>
        <div class="field"><label>Last name</label><input name="lastName" required value="${escapeHtml(user.LastName)}"></div>
        <div class="field"><label>Contact number</label><input name="contactNumber" value="${escapeHtml(user.ContactNumber || '')}"></div>
        ${worker ? `
          <div class="field"><label>Years of experience</label><input name="experienceYears" type="number" min="0" value="${user.ExperienceYears || 0}"></div>
          <div class="field"><label>Expected daily rate (PHP)</label><input name="expectedDailyRate" type="number" min="0" step="0.01" value="${user.ExpectedDailyRate != null ? user.ExpectedDailyRate : ''}"></div>
          <div class="field"><label>Expected hourly rate (PHP)</label><input name="expectedHourlyRate" type="number" min="0" step="0.01" value="${user.ExpectedHourlyRate != null ? user.ExpectedHourlyRate : ''}"></div>
          <div class="field"><label>Availability status</label><select name="availabilityStatus">${['Available', 'Currently Working', 'Unavailable'].map(value => `<option ${user.AvailabilityStatus === value ? 'selected' : ''}>${value}</option>`).join('')}</select></div>
          <div class="field" style="grid-column:1/-1"><label>Experience / biography</label><textarea name="biography">${escapeHtml(user.Biography || '')}</textarea></div>
        ` : user.Role === 'Employer' ? `
          <div class="field"><label>Employer type</label><input name="employerType" value="${escapeHtml(user.EmployerType || '')}" placeholder="e.g. Household, Local Business"></div>
          <div class="field"><label>Business / household name</label><input name="businessName" value="${escapeHtml(user.BusinessName || '')}"></div>
          <div class="field" style="grid-column:1/-1"><label>Address</label><input name="address" value="${escapeHtml(user.Address || '')}"></div>
          <div class="field" style="grid-column:1/-1"><label>About</label><textarea name="description">${escapeHtml(user.EmployerDescription || '')}</textarea></div>
        ` : ''}
      </div>
      <div class="field"><label>Profile photo (JPEG, PNG, or WebP; max 5 MB)</label><input name="photo" type="file" accept="image/jpeg,image/png,image/webp"></div>
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
        <button class="button" type="submit">Save profile</button>
        ${!staff ? '<button class="button button-outline button-small" type="button" data-action="deactivate-self">Deactivate my account</button>' : ''}
      </div>
    </form>

    ${!staff ? `
      <div class="section-heading"><h2>Written reviews (${reviews.length})</h2><span class="muted">${ratingText}</span></div>
      ${reviews.length ? `<div class="grid">${reviews.map(review => `<article class="card">
        <div class="card-head">
          <div class="card-head-title">
            <h3>${'★'.repeat(review.Rating)}${'☆'.repeat(5 - review.Rating)} (${review.Rating}/5)</h3>
            ${review.JobTitle ? `<span class="muted">${escapeHtml(review.JobTitle)}</span>` : ''}
          </div>
        </div>
        <p>${escapeHtml(review.Comment || 'No written comment.')}</p>
        <p class="muted">By ${escapeHtml(`${review.ReviewerFirstName} ${review.ReviewerLastName}`)} · ${escapeHtml(displayDate(review.CreatedAt))}</p>
      </article>`).join('')}</div>` : empty('You have not received any reviews yet.')}
    ` : ''}`;
}

/* ==================== VERIFICATION & NOTIFICATIONS ==================== */
async function renderVerification() {
  const [{ verification }, { user }] = await Promise.all([
    api('/api/verification/mine'),
    api('/api/me')
  ]);
  currentUser = user;
  syncChrome();

  const pending = verification && verification.VerificationStatus === 'Pending';
  main.innerHTML = `${heading('Barangay verification', 'Choose your ID type and upload either your ID image or proof of residency.')}
    ${user.IsVerified ? '<div class="notice is-success">✓ Your account is verified by Barangay Staff and has full access to job features.</div>' : ''}
    ${verification ? `<div class="dash-panel" style="max-width:860px;margin-bottom:20px">
      <div class="card-head" style="margin-bottom:4px">
        <div>
          <h3>Latest submission: ${escapeHtml(verification.IDType)}</h3>
          <p class="muted" style="margin:2px 0 0">Submitted ${escapeHtml(displayDate(verification.SubmittedAt))}${verification.ReviewedAt ? ` · Reviewed ${escapeHtml(displayDate(verification.ReviewedAt))}` : ''}</p>
        </div>
        ${statusBadge(verification.VerificationStatus)}
      </div>
      ${verification.ReviewRemarks ? `<p style="margin:10px 0 0;font-size:13px"><strong>Staff remarks:</strong> ${escapeHtml(verification.ReviewRemarks)}</p>` : ''}
    </div>` : ''}
    ${pending || user.IsVerified ? '' : `<form class="form-card" data-form="verification" enctype="multipart/form-data">
      <h2 style="margin-bottom:14px">${verification ? 'Resubmit verification documents' : 'Submit verification documents'}</h2>
      <div class="form-grid">
        <div class="field"><label>ID type</label><select name="idType" required>
          <option value="">Choose ID type</option>
          ${['National ID', "Driver's License", 'Passport', 'UMID', "Voter's ID", 'PhilHealth ID', 'Postal ID', 'PRC ID', 'Barangay ID', 'Senior Citizen ID', 'Other']
            .map(type => `<option value="${escapeHtml(type)}">${escapeHtml(type)}</option>`).join('')}
        </select></div>
        <div class="field"><label>ID image <span>(optional; JPEG, PNG, WebP, or PDF, max 5 MB)</span></label><input name="idImage" type="file" accept="image/jpeg,image/png,image/webp,application/pdf"></div>
        <div class="field"><label>Proof of residency <span>(optional; JPEG, PNG, WebP, or PDF, max 5 MB)</span></label><input name="proofOfResidency" type="file" accept="image/jpeg,image/png,image/webp,application/pdf"></div>
      </div>
      <p class="muted">Upload either document; both are not required. Choose Barangay ID if that is the document you are submitting.</p>
      <button class="button" type="submit">Submit for barangay review</button>
    </form>`}`;
}

async function renderNotifications() {
  const { notifications } = await api('/api/notifications');
  unreadNotificationsCount = notifications.filter(n => !n.IsRead).length;
  syncChrome();
  drawNavigation(currentView);

  main.innerHTML = `${heading('Notifications', 'Updates about verification, job applications, completion requests, expirations, and complaints.',
    unreadNotificationsCount > 0 ? '<button class="button button-outline button-small" data-action="read-all-notifications" type="button">Mark all as read</button>' : '')}
    ${notifications.length ? `<div class="grid">${notifications.map(item => `<article class="card" style="${item.IsRead ? '' : 'border-left:4px solid var(--green)'}">
      <div class="card-head">
        <div class="card-head-title">
          <h3>${escapeHtml(item.NotificationTitle)}</h3>
          <span class="badge badge-neutral">${escapeHtml(item.NotificationType || 'system')}</span>
          ${item.IsRead ? '' : '<span class="badge">New</span>'}
        </div>
      </div>
      <p>${escapeHtml(item.NotificationMessage)}</p>
      <p class="muted">${escapeHtml(displayDate(item.CreatedAt))}</p>
      <div class="card-actions">
        ${item.RelatedJobID ? `<button class="button button-outline button-small" data-action="job-detail" data-id="${item.RelatedJobID}">View job</button>` : ''}
        ${!item.IsRead ? `<button class="button button-outline button-small" data-action="read-notification" data-id="${item.NotificationID}">Mark read</button>` : ''}
      </div>
    </article>`).join('')}</div>` : empty('You are all caught up.')}`;
}

/* ==================== EMPLOYER DASHBOARD & POSTINGS ==================== */
async function renderEmployerJobs() {
  const [{ jobs }, verifyBanner] = await Promise.all([
    api('/api/employer/jobs'),
    renderVerificationBanner()
  ]);

  const openJobs = jobs.filter(j => j.JobStatus === 'Open').length;
  const activeJobs = jobs.filter(j => ['Assigned', 'In Progress'].includes(j.JobStatus)).length;
  const completedJobs = jobs.filter(j => j.JobStatus === 'Completed').length;
  const totalPendingApplicants = jobs.reduce((sum, j) => sum + Number(j.PendingApplicants || 0), 0);
  const completionPending = jobs.filter(j => j.JobStatus === 'In Progress' && j.WorkerCompletedAt && !j.EmployerConfirmedAt);

  const tabs = ['All', 'Open', 'Assigned', 'In Progress', 'Completed', 'Cancelled', 'Expired'];
  const filtered = employerJobFilter === 'All' ? jobs : jobs.filter(j => j.JobStatus === employerJobFilter);

  main.innerHTML = `${verifyBanner}
    <section class="welcome-panel">
      <div>
        <p class="welcome-kicker">EMPLOYER DASHBOARD</p>
        <h2>Welcome back, ${escapeHtml(currentUser.FirstName)}.</h2>
        <p>Post neighborhood jobs, review local applicants, confirm work terms, and track completions.</p>
      </div>
      <div class="welcome-actions">
        <button class="button button-light" data-view="post-job" type="button">＋ Post a job</button>
        <button class="button button-ghost" data-view="workers" type="button">Find verified workers</button>
      </div>
    </section>

    <div class="stat-grid">
      <article class="stat-card stat-card-primary">
        <div class="stat-card-top"><p>Open postings</p><span class="stat-card-icon">▦</span></div>
        <strong>${openJobs}</strong>
        <span class="stat-sub">Accepting applications</span>
      </article>
      <article class="stat-card ${totalPendingApplicants > 0 ? 'stat-card-amber' : ''}">
        <div class="stat-card-top"><p>Pending applicants</p><span class="stat-card-icon">♙</span></div>
        <strong>${totalPendingApplicants}</strong>
        <span class="stat-sub">Waiting for review</span>
      </article>
      <article class="stat-card">
        <div class="stat-card-top"><p>Active jobs</p><span class="stat-card-icon">◷</span></div>
        <strong>${activeJobs}</strong>
        <span class="stat-sub">${completionPending.length} awaiting confirmation</span>
      </article>
      <article class="stat-card">
        <div class="stat-card-top"><p>Completed jobs</p><span class="stat-card-icon">✓</span></div>
        <strong>${completedJobs}</strong>
        <span class="stat-sub">${jobs.length} total postings</span>
      </article>
    </div>

    ${completionPending.length ? `<div class="notice">
      <strong>Action needed:</strong> ${completionPending.length} job${completionPending.length > 1 ? 's have' : ' has'} been marked complete by the worker and ${completionPending.length > 1 ? 'are' : 'is'} waiting for your confirmation.
    </div>` : ''}

    <div class="section-heading">
      <h2>Your job postings</h2>
      <span class="muted">${filtered.length} shown</span>
    </div>

    <div class="tab-bar">
      ${tabs.map(tab => {
        const count = tab === 'All' ? jobs.length : jobs.filter(j => j.JobStatus === tab).length;
        return `<button class="tab-pill ${employerJobFilter === tab ? 'active' : ''}" data-action="filter-employer-jobs" data-filter="${tab}" type="button">${tab} (${count})</button>`;
      }).join('')}
    </div>

    ${filtered.length ? `<div class="grid">${filtered.map(job => {
      const awaitingConfirm = job.JobStatus === 'In Progress' && job.WorkerCompletedAt && !job.EmployerConfirmedAt;
      const inProgressNoReq = job.JobStatus === 'In Progress' && !job.WorkerCompletedAt;
      return `<article class="card">
        <div class="card-head">
          <div class="card-head-title">
            <h3>${escapeHtml(job.JobTitle)}</h3>
            <div class="card-badges">
              ${job.CategoryName ? `<span class="badge badge-neutral">${escapeHtml(job.CategoryName)}</span>` : ''}
              ${statusBadge(job.Urgency)}
              ${statusBadge(job.JobStatus)}
            </div>
          </div>
        </div>
        <div class="card-meta-row">
          <span><strong>${money(job.Budget)}</strong></span>
          <span>📍 ${escapeHtml(job.Purok)}</span>
          ${job.WorkSchedule ? `<span>◷ ${escapeHtml(job.WorkSchedule)}</span>` : ''}
        </div>
        <p class="muted">Deadline: ${escapeHtml(displayDate(job.ApplicationDeadline))} · Pending applicants: <strong>${job.PendingApplicants}</strong></p>
        ${job.HiredWorkerName ? `<p><strong>Hired worker:</strong> ${escapeHtml(job.HiredWorkerName)}</p>` : ''}
        ${awaitingConfirm ? '<div class="alert-strip">✓ Worker marked this job complete — confirm completion or report an issue.</div>' : ''}
        ${inProgressNoReq ? '<div class="alert-strip is-info">Worker is currently working on this job.</div>' : ''}
        <div class="card-actions">
          <button class="button button-outline button-small" data-action="applications" data-id="${job.JobID}">Applicants${job.PendingApplicants > 0 ? ` (${job.PendingApplicants})` : ''}</button>
          <button class="button button-outline button-small" data-action="timeline" data-id="${job.JobID}">Timeline</button>
          ${job.JobStatus === 'Open' ? `<button class="button button-outline button-small" data-action="edit-job" data-id="${job.JobID}">Edit</button>` : ''}
          ${awaitingConfirm ? `<button class="button button-small" data-action="confirm-complete" data-id="${job.JobID}">Confirm completion</button>` : ''}
          ${['Assigned', 'In Progress', 'Completed'].includes(job.JobStatus) ? `<button class="button button-outline button-small" data-action="contact" data-id="${job.JobID}">Contact worker</button>` : ''}
          ${job.JobStatus === 'Completed' && !job.HasReviewed ? `<button class="button button-amber button-small" data-action="review" data-id="${job.JobID}">Rate worker</button>` : ''}
          ${job.JobStatus === 'Completed' && job.HasReviewed ? '<span class="badge">✓ Reviewed</span>' : ''}
          ${['Assigned', 'In Progress'].includes(job.JobStatus) && job.HiredWorkerID ? `<button class="button button-outline button-small" data-action="prefill-complaint" data-job-id="${job.JobID}" data-user-id="${job.HiredWorkerID}" data-type="Incomplete work">Dispute</button>` : ''}
          ${['Open', 'Assigned', 'In Progress'].includes(job.JobStatus) ? `<button class="button button-danger button-small" data-action="cancel-job" data-id="${job.JobID}">Cancel</button>` : ''}
        </div>
      </article>`;
    }).join('')}</div>` : empty('No job postings match this status filter.')}`;
}

async function renderPostJob() {
  const verifyBanner = await renderVerificationBanner();
  if (!currentUser.IsVerified) {
    main.innerHTML = `${verifyBanner}${heading('Post a local job', 'Describe the work clearly so residents know what to expect.')}${unverifiedGateCard('posting jobs')}`;
    return;
  }
  const { categories } = await api('/api/categories');
  const minDt = new Date(Date.now() + 60 * 60 * 1000 - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  main.innerHTML = `${heading('Post a local job', 'Describe the work clearly so verified neighbors know what to expect.')}
    <form class="form-card" data-form="post-job" enctype="multipart/form-data">
      <div class="field"><label>Job title</label><input name="jobTitle" required maxlength="200" placeholder="e.g. Half-day backyard weeding and cleanup"></div>
      <div class="field"><label>Description</label><textarea name="jobDescription" required maxlength="12000" placeholder="Tasks, tools provided, and any special instructions..."></textarea></div>
      <div class="form-grid">
        <div class="field"><label>Category</label><select name="categoryId" required>${categories.map(category => `<option value="${category.CategoryID}">${escapeHtml(category.CategoryName)}</option>`).join('')}</select></div>
        <div class="field"><label>Purok</label><input name="purok" required maxlength="100" placeholder="e.g. Purok 3"></div>
        <div class="field"><label>Specific location / landmark</label><input name="specificLocation" required maxlength="300" placeholder="e.g. Near Barangay Chapel"></div>
        <div class="field"><label>Budget (PHP)</label><input name="budget" type="number" min="0" step="0.01" required></div>
        <div class="field"><label>Urgency</label><select name="urgency"><option>Scheduled</option><option>Urgent</option><option>Flexible</option></select></div>
        <div class="field"><label>Work day</label><select name="workDay" required>
          <option value="">Choose a day</option>${workDays.map(day => `<option value="${day}">${day}</option>`).join('')}
        </select></div>
        <div class="field"><label>Start time</label><input name="startTime" type="time" required></div>
        <div class="field"><label>End time</label><input name="endTime" type="time" required></div>
        <div class="field"><label>Application deadline</label><input name="applicationDeadline" type="datetime-local" min="${minDt}" required></div>
        <div class="field"><label>Photos (up to 5; JPEG/PNG/WebP, 5 MB each)</label><input name="attachments" type="file" accept="image/jpeg,image/png,image/webp" multiple></div>
      </div>
      <button class="button" type="submit">Publish job</button>
    </form>`;
}

async function renderEditJob(jobId) {
  const [{ job }, { categories }] = await Promise.all([
    api(`/api/jobs/${jobId}`),
    api('/api/categories')
  ]);
  const deadline = new Date(new Date(job.ApplicationDeadline).getTime() -
    new Date(job.ApplicationDeadline).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  main.innerHTML = `${heading('Edit job posting', 'Changes can be made while the posting is still open.',
    '<button class="button button-outline button-small" data-view="my-jobs" type="button">← Back</button>')}
    <form class="form-card" data-form="edit-job" data-id="${job.JobID}" enctype="multipart/form-data">
      <div class="field"><label>Job title</label><input name="jobTitle" required maxlength="200" value="${escapeHtml(job.JobTitle)}"></div>
      <div class="field"><label>Description</label><textarea name="jobDescription" required maxlength="12000">${escapeHtml(job.JobDescription)}</textarea></div>
      <div class="form-grid">
        <div class="field"><label>Category</label><select name="categoryId" required>${categories.map(category => `<option value="${category.CategoryID}" ${category.CategoryID === job.CategoryID ? 'selected' : ''}>${escapeHtml(category.CategoryName)}</option>`).join('')}</select></div>
        <div class="field"><label>Purok</label><input name="purok" required maxlength="100" value="${escapeHtml(job.Purok)}"></div>
        <div class="field"><label>Specific location</label><input name="specificLocation" required maxlength="300" value="${escapeHtml(job.SpecificLocation)}"></div>
        <div class="field"><label>Budget (PHP)</label><input name="budget" type="number" min="0" step="0.01" required value="${escapeHtml(job.Budget)}"></div>
        <div class="field"><label>Urgency</label><select name="urgency">${['Urgent', 'Scheduled', 'Flexible'].map(value => `<option ${job.Urgency === value ? 'selected' : ''}>${value}</option>`).join('')}</select></div>
        <div class="field"><label>Work day</label><select name="workDay">
          <option value="">Keep current schedule</option>${workDays.map(day => `<option value="${day}">${day}</option>`).join('')}
        </select></div>
        <div class="field"><label>Start time</label><input name="startTime" type="time"></div>
        <div class="field"><label>End time</label><input name="endTime" type="time"></div>
        <div class="field"><label>Application deadline</label><input name="applicationDeadline" type="datetime-local" required value="${deadline}"></div>
        <div class="field"><label>Add more photos (optional)</label><input name="attachments" type="file" accept="image/jpeg,image/png,image/webp" multiple></div>
      </div>
      ${job.attachments && job.attachments.length ? `<div style="margin-bottom:16px">
        <strong style="font-size:12px;color:var(--ink-soft)">Current attachments (${job.attachments.length})</strong>
        <div class="attachment-grid">${job.attachments.map(f => `<a class="attachment-thumb" href="${escapeHtml(f.url)}" target="_blank" rel="noopener"><img src="${escapeHtml(f.url)}" alt="Attachment"></a>`).join('')}</div>
      </div>` : ''}
      <p class="muted">Current schedule: ${escapeHtml(job.WorkSchedule)}. Choose a day and times above to replace it; leave them blank to keep it.</p>
      <input type="hidden" name="workSchedule" value="${escapeHtml(job.WorkSchedule)}">
      <button class="button" type="submit">Save changes</button>
    </form>`;
}

async function renderApplicants(jobId) {
  currentJobId = jobId;
  const [{ applications }, { job }] = await Promise.all([
    api(`/api/jobs/${jobId}/applications`),
    api(`/api/jobs/${jobId}`)
  ]);
  main.innerHTML = `${heading(`Applicants · ${job.JobTitle}`, `${job.Purok} · ${money(job.Budget)} · ${job.WorkSchedule}`,
    '<button class="button button-outline button-small" data-view="my-jobs" type="button">← Back to postings</button>')}
    <div class="notice">Contact information (phone & email) is revealed automatically once you hire a worker. Only one worker can be accepted per job.</div>
    ${applications.length ? `<div class="grid">${applications.map(applicant => {
      const fullName = `${applicant.FirstName} ${applicant.LastName}`;
      const skillsList = (applicant.Skills || '').split(',').map(s => s.trim()).filter(Boolean);
      return `<article class="card">
        <div class="card-head">
          ${avatar(applicant.ProfilePicture, fullName)}
          <div class="card-head-title">
            <h3>${escapeHtml(fullName)}</h3>
            <div class="card-badges">
              ${verifiedBadge(applicant.IsVerified)}
              ${statusBadge(applicant.ApplicationStatus)}
              ${applicant.AvailabilityStatus ? statusBadge(applicant.AvailabilityStatus) : ''}
            </div>
          </div>
        </div>
        ${skillsList.length ? `<div class="skill-chips">${skillsList.map(s => `<span class="chip">${escapeHtml(s)}</span>`).join('')}</div>` : '<p class="muted">No skills listed</p>'}
        <p>${escapeHtml(applicant.Biography || 'No biography provided.')}</p>
        <div class="card-meta-row">
          <span>${applicant.ExperienceYears || 0} yrs exp</span>
          <span>${Number(applicant.AverageRating || 0) > 0 ? `${Number(applicant.AverageRating).toFixed(1)} ★` : 'New'}</span>
          <span>${applicant.CompletedJobs || 0} jobs done</span>
          ${applicant.ExpectedDailyRate ? `<span>${money(applicant.ExpectedDailyRate)}/day</span>` : ''}
          ${applicant.ExpectedHourlyRate ? `<span>${money(applicant.ExpectedHourlyRate)}/hr</span>` : ''}
        </div>
        <p><strong>Message:</strong> ${escapeHtml(applicant.ApplicationMessage || 'No message attached.')}</p>
        <p class="muted">Applied ${escapeHtml(displayDate(applicant.AppliedAt))}</p>
        <div class="card-actions">
          <button class="button button-outline button-small" data-action="reviews" data-id="${applicant.WorkerID}" data-name="${escapeHtml(fullName)}">Read reviews</button>
          ${applicant.ApplicationStatus === 'Pending' && job.JobStatus === 'Open' ? `
            <button class="button button-small" data-action="hire-modal" data-id="${applicant.ApplicationID}" data-worker="${escapeHtml(fullName)}" data-budget="${escapeHtml(job.Budget)}" data-schedule="${escapeHtml(job.WorkSchedule)}">Hire worker</button>
            <button class="button button-outline button-small" data-action="application-status" data-status="Rejected" data-id="${applicant.ApplicationID}">Decline</button>
          ` : ''}
        </div>
      </article>`;
    }).join('')}</div>` : empty('There are no applications for this job yet.')}`;
}

async function renderWorkers(search = '') {
  const verifyBanner = await renderVerificationBanner();
  if (!currentUser.IsVerified) {
    main.innerHTML = `${verifyBanner}${heading('Find verified workers', 'Browse local workers by service and availability.')}${unverifiedGateCard('browsing verified workers')}`;
    return;
  }
  const [{ workers }, { skills }] = await Promise.all([
    api(`/api/workers${search ? `?${search}` : ''}`),
    api('/api/skills')
  ]);
  const params = new URLSearchParams(search);
  main.innerHTML = `${heading('Find verified workers', 'Browse verified neighborhood workers by skill, status, and schedule.')}
    <form class="filter-row" data-form="worker-search">
      <div class="field"><label>Skill</label><select name="skillId"><option value="">Any skill</option>${skills.map(skill => `<option value="${skill.SkillID}" ${String(skill.SkillID) === params.get('skillId') ? 'selected' : ''}>${escapeHtml(skill.SkillName)}</option>`).join('')}</select></div>
      <div class="field"><label>Availability</label><select name="availability"><option value="">Any</option>${['Available', 'Currently Working', 'Unavailable'].map(value => `<option ${params.get('availability') === value ? 'selected' : ''}>${value}</option>`).join('')}</select></div>
      <div class="field"><label>Available on</label><input name="availableDate" type="date" value="${escapeHtml(params.get('availableDate') || '')}"></div>
      <button class="button" type="submit">Filter</button>
      ${search ? '<button class="button button-outline" type="button" data-action="clear-worker-search">Reset</button>' : ''}
    </form>
    ${workers.length ? `<div class="grid">${workers.map(worker => {
      const fullName = `${worker.FirstName} ${worker.LastName}`;
      const skillsList = (worker.Skills || '').split(',').map(s => s.trim()).filter(Boolean);
      return `<article class="card">
        <div class="card-head">
          ${avatar(worker.ProfilePicture, fullName)}
          <div class="card-head-title">
            <h3>${escapeHtml(fullName)}</h3>
            <div class="card-badges">
              ${verifiedBadge(worker.IsVerified)}
              ${statusBadge(worker.AvailabilityStatus)}
            </div>
          </div>
        </div>
        ${skillsList.length ? `<div class="skill-chips">${skillsList.map(s => `<span class="chip">${escapeHtml(s)}</span>`).join('')}</div>` : '<p class="muted">No skills listed</p>'}
        <p>${escapeHtml(worker.Biography || 'No biography provided.')}</p>
        <div class="card-meta-row">
          <span>${worker.ExperienceYears} yrs exp</span>
          <span>${Number(worker.AverageRating || 0) > 0 ? `${Number(worker.AverageRating).toFixed(1)} ★` : 'New'}</span>
          <span>${worker.CompletedJobs} completed</span>
          <span>${worker.ExpectedDailyRate ? `${money(worker.ExpectedDailyRate)}/day` : 'Daily rate unset'}</span>
          ${worker.ExpectedHourlyRate ? `<span>${money(worker.ExpectedHourlyRate)}/hr</span>` : ''}
        </div>
        <div class="card-actions">
          <button class="button button-outline button-small" data-action="reviews" data-id="${worker.UserID}" data-name="${escapeHtml(fullName)}">Read reviews</button>
        </div>
      </article>`;
    }).join('')}</div>` : empty('No verified workers matched those filters.')}`;
}

/* ==================== SVG CHART HELPERS ==================== */
function buildDonutSvg(segments, total) {
  const size = 172;
  const cx = size / 2;
  const cy = size / 2;
  const r = 62;
  const circumference = 2 * Math.PI * r;
  if (!total) {
    return `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true">
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#e8efea" stroke-width="20" />
    </svg>`;
  }
  let offset = 0;
  const circles = segments.filter(s => s.value > 0).map(seg => {
    const dash = (seg.value / total) * circumference;
    const el = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${seg.color}" stroke-width="20"
      stroke-dasharray="${dash.toFixed(2)} ${(circumference - dash).toFixed(2)}"
      stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 ${cx} ${cy})" />`;
    offset += dash;
    return el;
  }).join('');
  return `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-label="Job status distribution chart">
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#edf3ef" stroke-width="20" />
    ${circles}
  </svg>`;
}

function renderBarChart(items, labelKey, valueKey, colorClass = '', emptyText = 'No data available.') {
  if (!items || !items.length) return empty(emptyText);
  const max = Math.max(...items.map(i => Number(i[valueKey] || 0)), 1);
  return `<div class="bar-chart">${items.map(item => {
    const val = Number(item[valueKey] || 0);
    const pct = Math.max(4, Math.round((val / max) * 100));
    return `<div class="bar-row">
      <div class="bar-row-head"><span>${escapeHtml(item[labelKey])}</span><strong>${val.toLocaleString()}</strong></div>
      <div class="bar-track"><div class="bar-fill ${colorClass}" style="width:${pct}%"></div></div>
    </div>`;
  }).join('')}</div>`;
}

/* ==================== BARANGAY STAFF DASHBOARD & MODERATION ==================== */
async function renderDashboard() {
  const { statistics, mostRequestedSkills, jobDemandByCategory, jobsByPurok } = await api('/api/staff/dashboard');
  const s = statistics || {};
  const totalResidents = Number(s.TotalWorkers || 0) + Number(s.TotalEmployers || 0);
  const verifiedPct = totalResidents ? Math.round((Number(s.VerifiedAccounts || 0) / totalResidents) * 100) : 0;
  const workerPct = totalResidents ? Math.round((Number(s.TotalWorkers || 0) / totalResidents) * 100) : 0;

  const jobSegments = [
    { label: 'Open', value: Number(s.OpenJobs || 0), color: '#176b5b' },
    { label: 'Assigned / In Progress', value: Number(s.InProgressJobs || 0), color: '#2d5f8b' },
    { label: 'Completed', value: Number(s.CompletedJobs || 0), color: '#34a071' },
    { label: 'Expired', value: Number(s.ExpiredJobs || 0), color: '#d0803f' },
    { label: 'Cancelled', value: Number(s.CancelledJobs || 0), color: '#b44c45' }
  ];
  const totalJobs = jobSegments.reduce((sum, seg) => sum + seg.value, 0);

  main.innerHTML = `<section class="welcome-panel">
      <div>
        <p class="welcome-kicker">BARANGAY STAFF COMMAND CENTER</p>
        <h2>Community employment & moderation overview.</h2>
        <p>Monitor resident verification, job outcomes, complaint resolution, and neighborhood skill trends.</p>
      </div>
      <div class="welcome-actions">
        <button class="button button-light" data-view="verifications" type="button">Verifications (${Number(s.PendingVerifications || 0)})</button>
        <button class="button button-ghost" data-view="complaints" type="button">Complaints (${Number(s.OpenComplaints || 0)})</button>
      </div>
    </section>

    <div class="stat-grid">
      <article class="stat-card stat-card-primary">
        <div class="stat-card-top"><p>Registered workers</p><span class="stat-card-icon">♙</span></div>
        <strong>${Number(s.TotalWorkers || 0).toLocaleString()}</strong>
        <span class="stat-sub">${workerPct}% of residents</span>
      </article>
      <article class="stat-card stat-card-primary">
        <div class="stat-card-top"><p>Registered employers</p><span class="stat-card-icon">⌂</span></div>
        <strong>${Number(s.TotalEmployers || 0).toLocaleString()}</strong>
        <span class="stat-sub">${totalResidents ? 100 - workerPct : 0}% of residents</span>
      </article>
      <article class="stat-card">
        <div class="stat-card-top"><p>Verified accounts</p><span class="stat-card-icon">✓</span></div>
        <strong>${Number(s.VerifiedAccounts || 0).toLocaleString()}</strong>
        <span class="stat-sub">${verifiedPct}% verified · ${Number(s.UnverifiedAccounts || 0)} unverified</span>
      </article>
      <article class="stat-card">
        <div class="stat-card-top"><p>Residents employed</p><span class="stat-card-icon">✦</span></div>
        <strong>${Number(s.ResidentsEmployed || 0).toLocaleString()}</strong>
        <span class="stat-sub">Completed platform jobs</span>
      </article>
      <article class="stat-card ${Number(s.PendingVerifications || 0) > 0 ? 'stat-card-amber' : ''}">
        <div class="stat-card-top"><p>Pending verifications</p><span class="stat-card-icon">◷</span></div>
        <strong>${Number(s.PendingVerifications || 0).toLocaleString()}</strong>
        <span class="stat-sub">Awaiting ID review</span>
      </article>
      <article class="stat-card ${Number(s.OpenComplaints || 0) > 0 ? 'stat-card-amber' : ''}">
        <div class="stat-card-top"><p>Open complaints</p><span class="stat-card-icon">!</span></div>
        <strong>${Number(s.OpenComplaints || 0).toLocaleString()}</strong>
        <span class="stat-sub">Pending or under review</span>
      </article>
    </div>

    <div class="dash-grid">
      <section class="dash-panel col-span-6">
        <div class="panel-head">
          <div>
            <h2>Job lifecycle breakdown</h2>
            <p>Available, active, completed, expired, and cancelled postings</p>
          </div>
          <span class="badge badge-neutral">${totalJobs} total jobs</span>
        </div>
        <div class="donut-layout">
          <div class="donut-svg-wrap">
            ${buildDonutSvg(jobSegments, totalJobs)}
            <div class="donut-center">
              <strong>${totalJobs}</strong>
              <span>Total jobs</span>
            </div>
          </div>
          <div class="donut-legend">
            ${jobSegments.map(seg => {
              const pct = totalJobs ? Math.round((seg.value / totalJobs) * 100) : 0;
              return `<div class="legend-row">
                <span class="legend-left"><i class="legend-dot" style="background:${seg.color}"></i>${escapeHtml(seg.label)}</span>
                <span class="legend-val">${seg.value} <span class="muted">(${pct}%)</span></span>
              </div>`;
            }).join('')}
          </div>
        </div>
      </section>

      <section class="dash-panel col-span-6">
        <div class="panel-head">
          <div>
            <h2>Resident verification & role split</h2>
            <p>Coverage across verified and unverified accounts</p>
          </div>
          <button class="button button-outline button-small" data-view="residents" type="button">Manage residents</button>
        </div>
        <div style="display:grid;gap:16px">
          <div>
            <div class="bar-row-head"><span>Verified vs. Unverified residents</span><strong>${verifiedPct}% verified</strong></div>
            <div class="stacked-bar" aria-label="Verification ratio">
              <div class="stacked-seg" style="width:${verifiedPct}%;background:#176b5b" title="Verified: ${s.VerifiedAccounts || 0}"></div>
              <div class="stacked-seg" style="width:${100 - verifiedPct}%;background:#e3b37a" title="Unverified: ${s.UnverifiedAccounts || 0}"></div>
            </div>
            <div style="display:flex;justify-content:space-between;font-size:11.5px;color:var(--muted)">
              <span>● Verified: ${Number(s.VerifiedAccounts || 0).toLocaleString()}</span>
              <span>● Unverified: ${Number(s.UnverifiedAccounts || 0).toLocaleString()}</span>
            </div>
          </div>
          <div>
            <div class="bar-row-head"><span>Workers vs. Employers</span><strong>${totalResidents} accounts</strong></div>
            <div class="stacked-bar" aria-label="Role ratio">
              <div class="stacked-seg" style="width:${workerPct}%;background:#2d5f8b" title="Workers: ${s.TotalWorkers || 0}"></div>
              <div class="stacked-seg" style="width:${100 - workerPct}%;background:#34a071" title="Employers: ${s.TotalEmployers || 0}"></div>
            </div>
            <div style="display:flex;justify-content:space-between;font-size:11.5px;color:var(--muted)">
              <span>● Workers: ${Number(s.TotalWorkers || 0).toLocaleString()}</span>
              <span>● Employers: ${Number(s.TotalEmployers || 0).toLocaleString()}</span>
            </div>
          </div>
          <div class="card-meta-row" style="margin:0;justify-content:space-between">
            <span>Open jobs: <strong>${Number(s.OpenJobs || 0)}</strong></span>
            <span>Completed: <strong>${Number(s.CompletedJobs || 0)}</strong></span>
            <span>Expired: <strong>${Number(s.ExpiredJobs || 0)}</strong></span>
            <span>Cancelled: <strong>${Number(s.CancelledJobs || 0)}</strong></span>
          </div>
        </div>
      </section>

      <section class="dash-panel col-span-4">
        <div class="panel-head">
          <div>
            <h2>Most registered worker skills</h2>
            <p>Verified workers per skill</p>
          </div>
        </div>
        ${renderBarChart(mostRequestedSkills, 'SkillName', 'WorkerCount', '', 'No verified worker skills yet.')}
      </section>

      <section class="dash-panel col-span-4">
        <div class="panel-head">
          <div>
            <h2>Job demand by category</h2>
            <p>Total postings per service category</p>
          </div>
        </div>
        ${renderBarChart(jobDemandByCategory, 'CategoryName', 'JobCount', 'amber', 'No job postings yet.')}
      </section>

      <section class="dash-panel col-span-4">
        <div class="panel-head">
          <div>
            <h2>Activity by purok</h2>
            <p>Neighborhoods with the most postings</p>
          </div>
        </div>
        ${renderBarChart(jobsByPurok, 'Purok', 'JobCount', 'info', 'No purok job data yet.')}
      </section>
    </div>`;
}

async function renderVerifications() {
  const { requests } = await api(`/api/staff/verifications?status=${encodeURIComponent(staffVerifyFilter)}`);
  const tabs = ['Pending', 'Verified', 'Rejected', 'All'];
  main.innerHTML = `${heading('Verification requests', 'Inspect resident identity and proof of residency documents.')}
    <div class="tab-bar">
      ${tabs.map(tab => `<button class="tab-pill ${staffVerifyFilter === tab ? 'active' : ''}" data-action="filter-staff-verify" data-filter="${tab}" type="button">${tab}</button>`).join('')}
    </div>
    ${requests.length ? `<div class="grid">${requests.map(req => `<article class="card">
      <div class="card-head">
        <div class="card-head-title">
          <h3>${escapeHtml(`${req.FirstName} ${req.LastName}`)}</h3>
          <div class="card-badges">
            <span class="badge badge-neutral">${escapeHtml(req.Role)}</span>
            ${statusBadge(req.VerificationStatus)}
          </div>
        </div>
      </div>
      <p><strong>Email:</strong> ${escapeHtml(req.Email)}</p>
      <p><strong>ID type:</strong> ${escapeHtml(req.IDType)}</p>
      <p class="muted">Submitted ${escapeHtml(displayDate(req.SubmittedAt))}</p>
      ${req.ReviewedAt ? `<p class="muted">Reviewed ${escapeHtml(displayDate(req.ReviewedAt))}${req.ReviewerFirstName ? ` by ${escapeHtml(`${req.ReviewerFirstName} ${req.ReviewerLastName}`)}` : ''}</p>` : ''}
      ${req.ReviewRemarks ? `<p><strong>Remarks:</strong> ${escapeHtml(req.ReviewRemarks)}</p>` : ''}
      <div class="card-actions">
        ${req.IDImage ? `<button class="button button-outline button-small" data-action="private-file" data-file="${escapeHtml(req.IDImage)}">View ID</button>` : ''}
        ${req.ProofOfResidency ? `<button class="button button-outline button-small" data-action="private-file" data-file="${escapeHtml(req.ProofOfResidency)}">Residency proof</button>` : ''}
        ${req.VerificationStatus === 'Pending' ? `<button class="button button-small" data-action="verify-modal" data-id="${req.VerificationID}" data-name="${escapeHtml(`${req.FirstName} ${req.LastName}`)}">Review</button>` : ''}
      </div>
    </article>`).join('')}</div>` : empty(`No ${staffVerifyFilter === 'All' ? '' : `${staffVerifyFilter.toLowerCase()} `}verification requests found.`)}`;
}

async function renderComplaints() {
  const { complaints } = await api('/api/staff/complaints');
  const tabs = ['All', 'Pending', 'Under Review', 'Resolved', 'Dismissed'];
  const filtered = staffComplaintFilter === 'All'
    ? complaints
    : complaints.filter(c => c.ComplaintStatus === staffComplaintFilter);

  main.innerHTML = `${heading('Complaint review', 'Investigate resident reports, record resolutions, and suspend abusive accounts if needed.')}
    <div class="tab-bar">
      ${tabs.map(tab => {
        const count = tab === 'All' ? complaints.length : complaints.filter(c => c.ComplaintStatus === tab).length;
        return `<button class="tab-pill ${staffComplaintFilter === tab ? 'active' : ''}" data-action="filter-staff-complaints" data-filter="${tab}" type="button">${tab} (${count})</button>`;
      }).join('')}
    </div>
    ${filtered.length ? `<div class="grid">${filtered.map(item => `<article class="card">
      <div class="card-head">
        <div class="card-head-title">
          <h3>${escapeHtml(item.ComplaintType)}</h3>
          <div class="card-badges">${statusBadge(item.ComplaintStatus)}</div>
        </div>
      </div>
      <p>${escapeHtml(item.Description)}</p>
      <div class="card-meta-row">
        <span><strong>Reporter:</strong> ${escapeHtml(`${item.ReporterFirstName} ${item.ReporterLastName}`)}</span>
        ${item.ReportedUserID ? `<span><strong>Reported:</strong> ${escapeHtml(`${item.ReportedFirstName || ''} ${item.ReportedLastName || ''}`)} (#${item.ReportedUserID})</span>` : ''}
        ${item.JobTitle ? `<span><strong>Job:</strong> ${escapeHtml(item.JobTitle)}</span>` : ''}
      </div>
      <p class="muted">Filed ${escapeHtml(displayDate(item.CreatedAt))}${item.ResolvedAt ? ` · Closed ${escapeHtml(displayDate(item.ResolvedAt))}` : ''}</p>
      ${item.AdminRemarks ? `<p><strong>Staff remarks:</strong> ${escapeHtml(item.AdminRemarks)}</p>` : ''}
      <div class="card-actions">
        <button class="button button-outline button-small" data-action="review-complaint-modal"
          data-id="${item.ComplaintID}"
          data-status="${escapeHtml(item.ComplaintStatus)}"
          data-remarks="${escapeHtml(item.AdminRemarks || '')}"
          data-has-reported="${item.ReportedUserID ? '1' : '0'}">Update complaint</button>
      </div>
    </article>`).join('')}</div>` : empty('No complaints match this filter.')}`;
}

async function renderResidents() {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(staffUserQuery)) {
    if (v !== '' && v != null) params.set(k, v);
  }
  const { users } = await api(`/api/staff/users${params.toString() ? `?${params}` : ''}`);
  main.innerHTML = `${heading('Residents & accounts', 'Monitor Worker and Employer accounts, verification status, and account access.')}
    <form class="filter-row" data-form="resident-search">
      <div class="field"><label>Name or email</label><input name="q" value="${escapeHtml(staffUserQuery.q || '')}" placeholder="Search resident..."></div>
      <div class="field"><label>Role</label><select name="role"><option value="">All roles</option><option ${staffUserQuery.role === 'Worker' ? 'selected' : ''}>Worker</option><option ${staffUserQuery.role === 'Employer' ? 'selected' : ''}>Employer</option></select></div>
      <div class="field"><label>Verification</label><select name="verified"><option value="">All</option><option value="1" ${staffUserQuery.verified === '1' ? 'selected' : ''}>Verified</option><option value="0" ${staffUserQuery.verified === '0' ? 'selected' : ''}>Unverified</option></select></div>
      <div class="field"><label>Account status</label><select name="status"><option value="">All statuses</option>${['Active', 'Suspended', 'Deactivated'].map(st => `<option ${staffUserQuery.status === st ? 'selected' : ''}>${st}</option>`).join('')}</select></div>
      <button class="button" type="submit">Filter</button>
    </form>
    ${users.length ? `<div class="table-wrap"><table>
      <thead><tr><th>Resident</th><th>Role</th><th>Verification</th><th>Activity</th><th>Status</th><th>Action</th></tr></thead>
      <tbody>${users.map(u => {
        const name = `${u.FirstName} ${u.LastName}`;
        const activity = u.Role === 'Worker'
          ? `${u.CompletedJobs || 0} completed · ${Number(u.AverageRating || 0) > 0 ? `${Number(u.AverageRating).toFixed(1)} ★` : 'No rating'}`
          : `${u.PostedJobs || 0} job${u.PostedJobs === 1 ? '' : 's'} posted`;
        return `<tr>
          <td><strong>${escapeHtml(name)}</strong><div class="muted">${escapeHtml(u.Email)}${u.ContactNumber ? ` · ${escapeHtml(u.ContactNumber)}` : ''}</div></td>
          <td>${escapeHtml(u.Role)}</td>
          <td>${verifiedBadge(u.IsVerified, true)}</td>
          <td>${escapeHtml(activity)}</td>
          <td>${statusBadge(u.AccountStatus)}</td>
          <td><button class="button button-outline button-small" data-action="resident-status-modal" data-id="${u.UserID}" data-name="${escapeHtml(name)}" data-status="${escapeHtml(u.AccountStatus)}">Manage</button></td>
        </tr>`;
      }).join('')}</tbody>
    </table></div>` : empty('No residents matched these filters.')}`;
}

async function renderStaffTeam() {
  const { staff } = await api('/api/staff/team');
  main.innerHTML = `${heading('Staff accounts', 'Create staff accounts for this barangay. New staff can sign in immediately.')}
    <form class="form-card" data-form="create-staff">
      <div class="form-grid">
        <div class="field"><label>First name</label><input name="firstName" maxlength="100" required></div>
        <div class="field"><label>Last name</label><input name="lastName" maxlength="100" required></div>
        <div class="field"><label>Email</label><input name="email" type="email" maxlength="255" required></div>
        <div class="field"><label>Temporary password</label><input name="password" type="password" minlength="10" maxlength="200" autocomplete="new-password" required></div>
      </div>
      <p class="muted">Use at least 10 characters and share the password securely with the new staff member.</p>
      <button class="button" type="submit">Create staff account</button>
    </form>
    <section class="dash-panel" style="margin-top:20px">
      <div class="panel-head"><div><h2>Staff in this barangay</h2><p>${staff.length} account${staff.length === 1 ? '' : 's'}</p></div></div>
      ${staff.length ? `<div class="table-wrap"><table>
        <thead><tr><th>Name</th><th>Email</th><th>Added</th></tr></thead>
        <tbody>${staff.map(member => `<tr>
          <td><strong>${escapeHtml(`${member.FirstName} ${member.LastName}`)}</strong></td>
          <td>${escapeHtml(member.Email)}</td>
          <td>${escapeHtml(displayShortDate(member.CreatedAt))}</td>
        </tr>`).join('')}</tbody>
      </table></div>` : empty('No staff accounts found.') }
    </section>`;
}

/* ==================== COMPLAINT SUBMISSION ==================== */
async function renderComplaint() {
  const { users, jobs } = await api('/api/complaint-options');
  const draft = complaintDraft || {};
  complaintDraft = null;
  const types = ['Fake account', 'Suspicious job posting', 'Inappropriate behavior', 'Fraud', 'Incomplete work', 'Other'];
  main.innerHTML = `${heading('Report a concern', 'Reports and job disputes are reviewed by barangay staff. Include clear details to assist investigation.')}
    <form class="form-card" data-form="complaint">
      <div class="field"><label>Concern type</label><select name="complaintType">${types.map(t => `<option ${draft.complaintType === t ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <div class="form-grid">
        <div class="field"><label>Reported person (optional)</label><select name="reportedUserId">
          <option value="">Select a person</option>
          ${users.map(user => `<option value="${user.UserID}">#${user.UserID} · ${escapeHtml(`${user.FirstName} ${user.LastName}`)} (${escapeHtml(user.Role)})</option>`).join('')}
        </select></div>
        <div class="field"><label>Related job (optional)</label><select name="jobId">
          <option value="">Select a job</option>
          ${jobs.map(job => `<option value="${job.JobID}">#${job.JobID} · ${escapeHtml(job.JobTitle)}</option>`).join('')}
        </select></div>
      </div>
      <p class="muted">IDs are shown beside each person and job. Leave either field blank if it does not apply.</p>
      <div class="field"><label>Details</label><textarea name="description" maxlength="3000" required placeholder="Describe what happened, including dates or agreements..."></textarea></div>
      <button class="button" type="submit">Submit report</button>
    </form>`;
}

/* ==================== MODAL WORKFLOWS ==================== */
function showApplyModal(jobId, jobTitle) {
  openModal(`Apply · ${jobTitle}`, `<form data-modal-form="apply" data-id="${jobId}">
    <p>Introduce yourself and explain why you are a good fit for this job.</p>
    <div class="field"><label>Application message (optional)</label><textarea name="message" maxlength="2000" placeholder="Share relevant experience or confirm your schedule availability..."></textarea></div>
    <div class="modal-actions">
      <button class="button button-outline" type="button" data-modal-cancel>Cancel</button>
      <button class="button" type="submit">Submit application</button>
    </div>
  </form>`);
  modalBody.querySelector('[data-modal-cancel]').addEventListener('click', closeModal);
  modalBody.querySelector('form').addEventListener('submit', async event => {
    event.preventDefault();
    try {
      const message = event.target.elements.message.value;
      await api(`/api/jobs/${jobId}/applications`, { method: 'POST', body: JSON.stringify({ message }) });
      closeModal();
      notifyUser('Application submitted.');
      await render(currentView === 'job-detail' ? 'jobs' : currentView);
    } catch (error) {
      notifyUser(error.message);
    }
  });
}

function showHireModal(appId, workerName, currentBudget, currentSchedule) {
  openModal(`Hire ${workerName}`, `<form data-modal-form="hire">
    <p>Confirm the agreed payment and work schedule before hiring. Other pending applicants will be notified automatically, and contact details will be shared with both parties.</p>
    <div class="field"><label>Agreed payment (PHP)</label><input name="agreedBudget" type="number" min="0" step="0.01" required value="${escapeHtml(currentBudget)}"></div>
    <div class="field"><label>Agreed work schedule</label><input name="agreedSchedule" required maxlength="500" value="${escapeHtml(currentSchedule)}"></div>
    <div class="modal-actions">
      <button class="button button-outline" type="button" data-modal-cancel>Cancel</button>
      <button class="button" type="submit">Confirm & hire worker</button>
    </div>
  </form>`);
  modalBody.querySelector('[data-modal-cancel]').addEventListener('click', closeModal);
  modalBody.querySelector('form').addEventListener('submit', async event => {
    event.preventDefault();
    try {
      const agreedBudget = Number(event.target.elements.agreedBudget.value);
      const agreedSchedule = event.target.elements.agreedSchedule.value.trim();
      await api(`/api/applications/${appId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'Accepted', agreedBudget, agreedSchedule })
      });
      closeModal();
      notifyUser(`${workerName} hired! Contact information is now available.`);
      await renderApplicants(currentJobId);
    } catch (error) {
      notifyUser(error.message);
    }
  });
}

async function showContactModal(jobId) {
  const data = await api(`/api/jobs/${jobId}/contact`);
  const person = currentUser.Role === 'Worker' ? data.employer : data.worker;
  const label = currentUser.Role === 'Worker' ? 'Employer' : 'Hired Worker';
  openModal(`${label} Contact Information`, `
    <div class="card-meta-row" style="flex-direction:column;gap:8px;margin-top:0">
      <div><strong>${escapeHtml(person.name)}</strong></div>
      <div>📧 <a href="mailto:${escapeHtml(person.email)}">${escapeHtml(person.email)}</a></div>
      <div>📞 ${person.contactNumber ? `<a href="tel:${escapeHtml(person.contactNumber)}">${escapeHtml(person.contactNumber)}</a>` : 'No phone number provided'}</div>
    </div>
    <div class="modal-actions"><button class="button" type="button" data-modal-ok>Done</button></div>
  `);
  modalBody.querySelector('[data-modal-ok]').addEventListener('click', closeModal);
}

async function showTimelineModal(jobId) {
  const { history } = await api(`/api/jobs/${jobId}/status-history`);
  openModal('Job Status History', history.length
    ? `<div class="timeline">${history.map(item => `<div class="timeline-item">
        <strong>${item.PreviousStatus ? `${escapeHtml(item.PreviousStatus)} → ` : ''}${escapeHtml(item.NewStatus)}</strong>
        <p>${escapeHtml(item.Remarks || 'Status updated')}</p>
        <p class="muted">${escapeHtml(`${item.ChangedByFirstName} ${item.ChangedByLastName}`)} · ${escapeHtml(displayDate(item.ChangedAt))}</p>
      </div>`).join('')}</div>`
    : empty('No status history available for this job.'));
}

function showReviewModal(jobId) {
  let selectedRating = 5;
  openModal('Leave a rating & review', `<form data-modal-form="review">
    <p>Rate your experience from 1 to 5 stars and share optional feedback.</p>
    <div class="field">
      <label>Star rating</label>
      <div class="star-picker" role="radiogroup" aria-label="Star rating">
        ${[1, 2, 3, 4, 5].map(n => `<button type="button" class="star-btn active" data-star="${n}" aria-label="${n} star${n > 1 ? 's' : ''}">★</button>`).join('')}
      </div>
    </div>
    <div class="field"><label>Written feedback (optional)</label><textarea name="comment" maxlength="2000" placeholder="How did the work or collaboration go?"></textarea></div>
    <div class="modal-actions">
      <button class="button button-outline" type="button" data-modal-cancel>Cancel</button>
      <button class="button" type="submit">Submit review</button>
    </div>
  </form>`);

  const starButtons = [...modalBody.querySelectorAll('.star-btn')];
  const paintStars = val => starButtons.forEach(btn => btn.classList.toggle('active', Number(btn.dataset.star) <= val));
  starButtons.forEach(btn => btn.addEventListener('click', () => {
    selectedRating = Number(btn.dataset.star);
    paintStars(selectedRating);
  }));
  modalBody.querySelector('[data-modal-cancel]').addEventListener('click', closeModal);
  modalBody.querySelector('form').addEventListener('submit', async event => {
    event.preventDefault();
    try {
      const comment = event.target.elements.comment.value;
      await api(`/api/jobs/${jobId}/reviews`, {
        method: 'POST',
        body: JSON.stringify({ rating: selectedRating, comment })
      });
      closeModal();
      notifyUser('Review submitted.');
      await render(currentView);
    } catch (error) {
      notifyUser(error.message);
    }
  });
}

async function showUserReviewsModal(userId, displayName = 'User') {
  const { reviews, averageRating, reviewCount } = await api(`/api/users/${userId}/reviews`);
  openModal(`Reviews · ${displayName}`, `
    <p class="muted" style="margin-bottom:14px">${reviewCount ? `Average rating: <strong>${averageRating.toFixed(1)} ★</strong> across ${reviewCount} review${reviewCount > 1 ? 's' : ''}` : 'No reviews yet.'}</p>
    ${reviews.length ? `<div style="display:grid;gap:10px">${reviews.map(r => `<div class="card" style="padding:14px">
      <strong>${'★'.repeat(r.Rating)}${'☆'.repeat(5 - r.Rating)} (${r.Rating}/5)</strong>
      ${r.JobTitle ? `<div class="muted">${escapeHtml(r.JobTitle)}</div>` : ''}
      <p style="margin:6px 0">${escapeHtml(r.Comment || 'No written comment.')}</p>
      <div class="muted">By ${escapeHtml(`${r.ReviewerFirstName} ${r.ReviewerLastName}`)} · ${escapeHtml(displayDate(r.CreatedAt))}</div>
    </div>`).join('')}</div>` : empty('No written reviews yet.')}
  `, true);
}

function showVerifyModal(verificationId, residentName) {
  openModal(`Review verification · ${residentName}`, `<form data-modal-form="verify">
    <p>Approve if the submitted ID and proof of residency match the resident in your barangay, or reject with clear remarks.</p>
    <div class="field"><label>Decision</label><select name="status"><option value="Verified">Approve (Verified)</option><option value="Rejected">Reject</option></select></div>
    <div class="field"><label>Review remarks (optional)</label><textarea name="remarks" maxlength="1000" placeholder="e.g. Valid Barangay ID verified / Blurry proof of residency"></textarea></div>
    <div class="modal-actions">
      <button class="button button-outline" type="button" data-modal-cancel>Cancel</button>
      <button class="button" type="submit">Submit decision</button>
    </div>
  </form>`);
  modalBody.querySelector('[data-modal-cancel]').addEventListener('click', closeModal);
  modalBody.querySelector('form').addEventListener('submit', async event => {
    event.preventDefault();
    try {
      const status = event.target.elements.status.value;
      const remarks = event.target.elements.remarks.value;
      await api(`/api/staff/verifications/${verificationId}/review`, {
        method: 'POST',
        body: JSON.stringify({ status, remarks })
      });
      closeModal();
      notifyUser(`Verification ${status.toLowerCase()}.`);
      await renderVerifications();
    } catch (error) {
      notifyUser(error.message);
    }
  });
}

function showComplaintModal(complaintId, currentStatus, currentRemarks, hasReportedUser) {
  openModal('Update complaint', `<form data-modal-form="complaint-review">
    <div class="field"><label>Complaint status</label><select name="status">
      ${['Under Review', 'Resolved', 'Dismissed'].map(st => `<option ${currentStatus === st ? 'selected' : ''}>${st}</option>`).join('')}
    </select></div>
    <div class="field"><label>Staff remarks</label><textarea name="remarks" maxlength="1000">${escapeHtml(currentRemarks)}</textarea></div>
    ${hasReportedUser ? `<div class="field"><label style="display:flex;align-items:center;gap:8px"><input name="suspendReportedUser" type="checkbox"> Suspend the reported resident's account</label></div>` : ''}
    <div class="modal-actions">
      <button class="button button-outline" type="button" data-modal-cancel>Cancel</button>
      <button class="button" type="submit">Save update</button>
    </div>
  </form>`);
  modalBody.querySelector('[data-modal-cancel]').addEventListener('click', closeModal);
  modalBody.querySelector('form').addEventListener('submit', async event => {
    event.preventDefault();
    try {
      const status = event.target.elements.status.value;
      const remarks = event.target.elements.remarks.value;
      const suspendReportedUser = Boolean(event.target.elements.suspendReportedUser && event.target.elements.suspendReportedUser.checked);
      await api(`/api/staff/complaints/${complaintId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, remarks, suspendReportedUser })
      });
      closeModal();
      notifyUser('Complaint updated.');
      await renderComplaints();
    } catch (error) {
      notifyUser(error.message);
    }
  });
}

function showResidentStatusModal(userId, name, currentStatus) {
  openModal(`Manage account · ${name}`, `<form data-modal-form="resident-status">
    <p>Update account status for this resident. Suspended or deactivated accounts cannot sign in.</p>
    <div class="field"><label>Account status</label><select name="status">
      ${['Active', 'Suspended', 'Deactivated'].map(st => `<option ${currentStatus === st ? 'selected' : ''}>${st}</option>`).join('')}
    </select></div>
    <div class="field"><label>Remarks (sent to resident notification)</label><textarea name="remarks" maxlength="1000" placeholder="Optional explanation..."></textarea></div>
    <div class="modal-actions">
      <button class="button button-outline" type="button" data-modal-cancel>Cancel</button>
      <button class="button" type="submit">Update status</button>
    </div>
  </form>`);
  modalBody.querySelector('[data-modal-cancel]').addEventListener('click', closeModal);
  modalBody.querySelector('form').addEventListener('submit', async event => {
    event.preventDefault();
    try {
      const status = event.target.elements.status.value;
      const remarks = event.target.elements.remarks.value;
      await api(`/api/staff/users/${userId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status, remarks })
      });
      closeModal();
      notifyUser(`Account ${status.toLowerCase()}.`);
      await renderResidents();
    } catch (error) {
      notifyUser(error.message);
    }
  });
}

function showDeactivateSelfModal() {
  openModal('Deactivate my account', `<form data-modal-form="deactivate">
    <p>Deactivating your account will sign you out and prevent logins until barangay staff reactivates your account.</p>
    <div class="field"><label>Enter your current password to confirm</label><input name="password" type="password" required></div>
    <div class="modal-actions">
      <button class="button button-outline" type="button" data-modal-cancel>Cancel</button>
      <button class="button button-danger" type="submit">Deactivate account</button>
    </div>
  </form>`);
  modalBody.querySelector('[data-modal-cancel]').addEventListener('click', closeModal);
  modalBody.querySelector('form').addEventListener('submit', async event => {
    event.preventDefault();
    try {
      await api('/api/account/deactivate', {
        method: 'POST',
        body: JSON.stringify({ password: event.target.elements.password.value })
      });
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      window.location.replace('/');
    } catch (error) {
      notifyUser(error.message);
    }
  });
}

/* ==================== FORM & CLICK DELEGATION ==================== */
function formValues(form) {
  return Object.fromEntries(new FormData(form).entries());
}

function buildWorkSchedule(form, currentSchedule = '') {
  const { workDay, startTime, endTime } = form.elements;
  const day = workDay.value;
  const start = startTime.value;
  const end = endTime.value;
  if (!day && !start && !end && currentSchedule) return currentSchedule;
  if (!day || !start || !end) {
    throw new Error('Choose a work day, start time, and end time.');
  }
  if (end <= start) {
    throw new Error('End time must be later than start time.');
  }

  const formatTime = value => {
    const [hour, minute] = value.split(':').map(Number);
    const period = hour >= 12 ? 'PM' : 'AM';
    return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${period}`;
  };
  return `${day}, ${formatTime(start)}–${formatTime(end)}`;
}

main.addEventListener('submit', async event => {
  const form = event.target.closest('form[data-form]');
  if (!form) return;
  event.preventDefault();
  const kind = form.dataset.form;
  try {
    if (kind === 'job-search') {
      const params = new URLSearchParams(new FormData(form));
      for (const [key, value] of [...params.entries()]) if (!value) params.delete(key);
      return renderJobs(params.toString());
    }
    if (kind === 'worker-search') {
      const params = new URLSearchParams(new FormData(form));
      for (const [key, value] of [...params.entries()]) if (!value) params.delete(key);
      return renderWorkers(params.toString());
    }
    if (kind === 'resident-search') {
      staffUserQuery = formValues(form);
      return renderResidents();
    }
    if (kind === 'create-staff') {
      const values = formValues(form);
      await api('/api/staff/team', { method: 'POST', body: JSON.stringify(values) });
      notifyUser('Staff account created.');
      return renderStaffTeam();
    }
    if (kind === 'post-job') {
      const values = formValues(form);
      const files = form.querySelector('[name="attachments"]').files;
      delete values.attachments;
      values.workSchedule = buildWorkSchedule(form, values.workSchedule);
      delete values.workDay;
      delete values.startTime;
      delete values.endTime;
      values.budget = Number(values.budget);
      values.applicationDeadline = new Date(values.applicationDeadline).toISOString();
      const { jobId } = await api('/api/jobs', { method: 'POST', body: JSON.stringify(values) });
      if (files.length) {
        const body = new FormData();
        [...files].forEach(file => body.append('attachments', file));
        await api(`/api/jobs/${jobId}/attachments`, { method: 'POST', body });
      }
      notifyUser('Job posted successfully.');
      return render('my-jobs');
    }
    if (kind === 'edit-job') {
      const values = formValues(form);
      const files = form.querySelector('[name="attachments"]').files;
      delete values.attachments;
      values.workSchedule = buildWorkSchedule(form, values.workSchedule);
      delete values.workDay;
      delete values.startTime;
      delete values.endTime;
      values.categoryId = Number(values.categoryId);
      values.budget = Number(values.budget);
      values.applicationDeadline = new Date(values.applicationDeadline).toISOString();
      await api(`/api/jobs/${form.dataset.id}`, { method: 'PATCH', body: JSON.stringify(values) });
      if (files && files.length) {
        const body = new FormData();
        [...files].forEach(file => body.append('attachments', file));
        await api(`/api/jobs/${form.dataset.id}/attachments`, { method: 'POST', body });
      }
      notifyUser('Job updated.');
      return render('my-jobs');
    }
    if (kind === 'skills') {
      const skillIds = [...form.querySelectorAll('input[name="skillIds"]:checked')].map(input => Number(input.value));
      await api('/api/worker/skills', { method: 'PUT', body: JSON.stringify({ skillIds }) });
      notifyUser('Skills saved.');
      return render('skills');
    }
    if (kind === 'availability') {
      const values = formValues(form);
      values.isAvailable = form.elements.isAvailable.checked;
      await api('/api/worker/availability', { method: 'POST', body: JSON.stringify(values) });
      notifyUser('Availability slot added.');
      return render('availability');
    }
    if (kind === 'profile') {
      const values = formValues(form);
      const photo = form.elements.photo.files[0];
      delete values.photo;
      if (values.experienceYears !== undefined && values.experienceYears !== '') values.experienceYears = Number(values.experienceYears);
      else delete values.experienceYears;
      for (const key of ['expectedDailyRate', 'expectedHourlyRate']) {
        if (values[key] !== undefined) {
          values[key] = values[key] === '' ? null : Number(values[key]);
        }
      }
      await api('/api/profile', { method: 'PATCH', body: JSON.stringify(values) });
      if (photo) {
        const body = new FormData();
        body.append('profilePicture', photo);
        await api('/api/profile/photo', { method: 'POST', body });
      }
      await refreshUserAndCounts();
      notifyUser('Profile saved.');
      return render('profile');
    }
    if (kind === 'verification') {
      if (!form.elements.idImage.files.length && !form.elements.proofOfResidency.files.length) {
        throw new Error('Upload either an ID image or proof of residency.');
      }
      await api('/api/verification', { method: 'POST', body: new FormData(form) });
      await refreshUserAndCounts();
      notifyUser('Verification request submitted.');
      return render('verification');
    }
    if (kind === 'complaint') {
      const values = formValues(form);
      for (const key of ['reportedUserId', 'jobId']) {
        if (values[key]) values[key] = Number(values[key]);
        else delete values[key];
      }
      await api('/api/complaints', { method: 'POST', body: JSON.stringify(values) });
      notifyUser('Report submitted for barangay staff review.');
      return render('complaint');
    }
  } catch (error) {
    notifyUser(error.message);
  }
});

navigation.addEventListener('click', event => {
  const button = event.target.closest('[data-view]');
  if (button) render(button.dataset.view);
});

document.getElementById('bellButton').addEventListener('click', () => render('notifications'));

main.addEventListener('click', async event => {
  const button = event.target.closest('[data-action], [data-view]');
  if (!button) return;
  if (button.dataset.view) return render(button.dataset.view);
  const { action, id } = button.dataset;
  try {
    if (action === 'clear-job-search') return renderJobs('');
    if (action === 'clear-worker-search') return renderWorkers('');
    if (action === 'job-detail') return renderJobDetail(id);
    if (action === 'apply') return showApplyModal(id, button.dataset.title || 'Local job');
    if (action === 'applications') return renderApplicants(id);
    if (action === 'edit-job') return renderEditJob(id);
    if (action === 'hire-modal') {
      return showHireModal(id, button.dataset.worker, button.dataset.budget, button.dataset.schedule);
    }
    if (action === 'application-status') {
      await api(`/api/applications/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status: button.dataset.status }) });
      notifyUser(`Application ${button.dataset.status.toLowerCase()}.`);
      return renderApplicants(currentJobId);
    }
    if (action === 'start-job') {
      await api(`/api/jobs/${id}/start`, { method: 'POST', body: '{}' });
      notifyUser('Job marked in progress.');
      return render(currentView);
    }
    if (action === 'complete-job' || action === 'confirm-complete') {
      await api(`/api/jobs/${id}/complete`, { method: 'POST', body: '{}' });
      notifyUser(action === 'complete-job' ? 'Completion request sent to employer.' : 'Job completion confirmed.');
      return render(currentView);
    }
    if (action === 'cancel-job') {
      const ok = await confirmModal({
        title: 'Cancel job posting',
        message: 'Are you sure you want to cancel this job? Any pending or accepted applicants will be notified.',
        confirmLabel: 'Yes, cancel job',
        danger: true
      });
      if (!ok) return;
      await api(`/api/jobs/${id}`, { method: 'DELETE' });
      notifyUser('Job cancelled.');
      return render('my-jobs');
    }
    if (action === 'withdraw') {
      const ok = await confirmModal({
        title: 'Withdraw application',
        message: 'Withdraw your pending application for this job?',
        confirmLabel: 'Withdraw'
      });
      if (!ok) return;
      await api(`/api/applications/${id}/withdraw`, { method: 'POST', body: '{}' });
      notifyUser('Application withdrawn.');
      return render('applications');
    }
    if (action === 'contact') return showContactModal(id);
    if (action === 'timeline') return showTimelineModal(id);
    if (action === 'review') return showReviewModal(id);
    if (action === 'reviews') return showUserReviewsModal(id, button.dataset.name);
    if (action === 'delete-availability') {
      await api(`/api/worker/availability/${id}`, { method: 'DELETE' });
      notifyUser('Availability slot removed.');
      return render('availability');
    }
    if (action === 'quick-availability') {
      await api('/api/profile', { method: 'PATCH', body: JSON.stringify({ availabilityStatus: button.dataset.status }) });
      await refreshUserAndCounts();
      notifyUser(`Availability set to ${button.dataset.status}.`);
      return render(currentView);
    }
    if (action === 'read-notification') {
      await api(`/api/notifications/${id}/read`, { method: 'PATCH', body: '{}' });
      return render('notifications');
    }
    if (action === 'read-all-notifications') {
      await api('/api/notifications/read-all', { method: 'PATCH', body: '{}' });
      notifyUser('All notifications marked as read.');
      return render('notifications');
    }
    if (action === 'private-file') {
      const response = await fetch(`/api/private-files/${encodeURIComponent(button.dataset.file)}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!response.ok) throw new Error('Unable to access this file.');
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener');
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
      return;
    }
    if (action === 'verify-modal') return showVerifyModal(id, button.dataset.name);
    if (action === 'review-complaint-modal') {
      return showComplaintModal(id, button.dataset.status, button.dataset.remarks, button.dataset.hasReported === '1');
    }
    if (action === 'resident-status-modal') {
      return showResidentStatusModal(id, button.dataset.name, button.dataset.status);
    }
    if (action === 'filter-employer-jobs') {
      employerJobFilter = button.dataset.filter;
      return renderEmployerJobs();
    }
    if (action === 'filter-worker-apps') {
      workerAppFilter = button.dataset.filter;
      return renderApplications();
    }
    if (action === 'filter-staff-verify') {
      staffVerifyFilter = button.dataset.filter;
      return renderVerifications();
    }
    if (action === 'filter-staff-complaints') {
      staffComplaintFilter = button.dataset.filter;
      return renderComplaints();
    }
    if (action === 'prefill-complaint') {
      complaintDraft = {
        jobId: button.dataset.jobId || '',
        reportedUserId: button.dataset.userId || '',
        complaintType: button.dataset.type || 'Other'
      };
      return render('complaint');
    }
    if (action === 'deactivate-self') return showDeactivateSelfModal();
  } catch (error) {
    notifyUser(error.message);
  }
});

document.getElementById('logoutButton').addEventListener('click', async () => {
  try { await api('/api/logout', { method: 'POST', body: '{}' }); } catch (_) {}
  localStorage.removeItem('token');
  localStorage.removeItem('user');
  window.location.replace('/');
});

async function startApp() {
  try {
    const [{ user }, notifData] = await Promise.all([
      api('/api/me'),
      api('/api/notifications').catch(() => ({ notifications: [] }))
    ]);
    currentUser = user;
    unreadNotificationsCount = (notifData.notifications || []).filter(n => !n.IsRead).length;
    syncChrome();
    const queryJobId = new URLSearchParams(location.search).get('jobId');
    const firstView = queryJobId
      ? 'job-detail'
      : user.Role === 'Worker' ? 'overview' : user.Role === 'Employer' ? 'my-jobs' : 'dashboard';
    await render(firstView);
  } catch (error) {
    localStorage.removeItem('token');
    window.location.replace('/');
  }
}

startApp();
